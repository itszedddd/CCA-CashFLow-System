import json
import csv
import io
import re
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Response
from sqlalchemy.orm import Session
from sqlalchemy import func, or_
from typing import List, Optional
from datetime import datetime, timedelta

from ..database import get_db
from ..models.models import (
    Student, StudentFeeSchedule, Income, IncomeCategory, AuditLog, User, PaymentNotification
)
from ..schemas import (
    StudentCreate, StudentUpdate, StudentResponse, StudentDetailResponse,
    RecordStudentPaymentRequest, IncomeResponse, ParentAiChatRequest
)
from ..core.anomaly_engine import (
    evaluate_single_transaction, generate_student_ai_payment_plan, answer_parent_ai_chat
)
from ..core.timezone import (
    ph_now, ph_now_iso, ph_now_display, format_ph_timestamp,
    resolve_section, generate_lrn_password, get_grade_fee_benchmarks
)
from ..auth import get_current_user, get_optional_current_user, get_password_hash


router = APIRouter(prefix="/api/students", tags=["Students & Collections"])

DEFAULT_FEES = [
    {"category_name": "Tuition Fee", "sub_description": "Annual Tuition (10 Months @ ₱1,906/mo)", "total_due": 19060.0},
    {"category_name": "Registration Fee", "sub_description": "Annual Registration & Matriculation", "total_due": 5700.0},
    {"category_name": "Books", "sub_description": "Textbooks & Instructional Modules", "total_due": 6900.0},
    {"category_name": "Energy Fee", "sub_description": "Air-Conditioning & Utility Subsidy", "total_due": 3000.0},
    {"category_name": "Other Fees", "sub_description": "Educational Tour, Swimming & Activities", "total_due": 1500.0},
]


def _reject_admin_csv_upload(current_user: User):
    role = (current_user.role or "").strip().lower()
    if role != "registrar":
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only Registrar accounts can import student CSV rosters."
        )


def _cashier_name(db: Session) -> str:
    cashier = next((u for u in db.query(User).all() if (u.role or "").lower() == "cashier"), None)
    return cashier.full_name if cashier and cashier.full_name else "School Cashier"


def generate_next_or_number(db: Session) -> str:
    year = ph_now().year
    prefix = f"CSV-{year}-"

    incomes_with_or = db.query(Income.or_number).filter(Income.or_number.like(f"{prefix}%")).all()
    highest_num = 0
    for (or_str,) in incomes_with_or:
        if or_str:
            try:
                part = int(or_str.split("-")[-1])
                if part > highest_num:
                    highest_num = part
            except Exception:
                pass

    next_num = max(highest_num + 1, 1)
    while True:
        candidate_or = f"{prefix}{next_num:05d}"
        if not db.query(Income).filter(Income.or_number == candidate_or).first():
            return candidate_or
        next_num += 1


def calculate_student_balance(student: Student, school_year: Optional[str] = None):
    target_sy = school_year or getattr(student, "school_year", None)
    all_schedules = getattr(student, "fee_schedules", []) or []
    if target_sy:
        active_schedules = [fs for fs in all_schedules if not fs.school_year or fs.school_year == target_sy]
        if not active_schedules:
            active_schedules = all_schedules
    else:
        active_schedules = all_schedules

    total_due = sum(fs.total_due for fs in active_schedules)
    total_paid = sum(fs.total_paid for fs in active_schedules)
    outstanding = max(0.0, total_due - total_paid)

    if total_due > 0 and outstanding == 0:
        status = "Fully Paid"
    elif total_paid > 0:
        status = "Partial"
    else:
        status = "Unpaid"

    return total_due, total_paid, outstanding, status


def _is_archived(student: Student) -> int:
    return int(getattr(student, "is_archived", 0) or 0)


def _require_student_manager(current_user: User) -> None:
    role = (current_user.role or "").strip().lower()
    if role not in {"cashier", "registrar"}:
        raise HTTPException(status_code=403, detail="Unauthorized: Registrar or Cashier access required.")


def find_student_by_id_or_lrn(
    identifier: str | int,
    db: Session,
    current_user: Optional[User] = None
) -> Optional[Student]:
    raw = str(identifier or "").strip()
    if not raw:
        return None

    if raw.lower() == "me" and current_user and (current_user.role or "").lower() == "parent":
        p_id = getattr(current_user, "student_id", current_user.id)
        if p_id:
            st = db.query(Student).filter(Student.id == p_id).first()
            if st:
                return st
        if getattr(current_user, "username", None):
            st = db.query(Student).filter(
                (func.lower(func.trim(Student.student_id)) == current_user.username.lower()) |
                (func.lower(func.trim(Student.parent_username)) == current_user.username.lower())
            ).first()
            if st:
                return st

    student = db.query(Student).filter(
        (func.lower(func.trim(Student.student_id)) == raw.lower()) |
        (func.lower(func.trim(Student.parent_username)) == raw.lower())
    ).first()
    if student:
        return student

    if raw.isdigit():
        try:
            int_id = int(raw)
            student = db.query(Student).filter(Student.id == int_id).first()
            if student:
                return student
        except Exception:
            pass

    return None


@router.get("/next-receipt-number")
def get_next_or(db: Session = Depends(get_db)):
    return {"next_or_number": generate_next_or_number(db)}


def _parse_csv_amount(val) -> float:
    if not val:
        return 0.0
    try:
        cleaned = str(val).replace("₱", "").replace("$", "").replace(",", "").strip()
        return max(0.0, float(cleaned)) if cleaned else 0.0
    except Exception:
        return 0.0


def _lrn_digits(value: str) -> str:
    raw = str(value or "").strip()
    compact = raw.replace(" ", "")
    if compact.upper().startswith("LRN-"):
        compact = compact[4:]
    elif compact.upper().startswith("LRN"):
        compact = compact[3:]
    return compact


_SCIENTIFIC_NUMBER = re.compile(r"^\d+(?:\.\d+)?[eE]\+?\d+$")


def _find_existing_student(
    db: Session,
    sid: str,
    sid_digits: str,
    name: str,
    grade: str
) -> Optional[Student]:
    existing = None
    if sid:
        candidates = [sid]
        if sid_digits and sid_digits != sid:
            candidates.extend([sid_digits, f"LRN-{sid_digits}"])
        for candidate in candidates:
            existing = db.query(Student).filter(
                func.lower(func.trim(Student.student_id)) == candidate.lower().strip()
            ).first()
            if existing:
                break
    if not existing and name and grade:
        same_grade = db.query(Student).filter(
            func.lower(func.trim(Student.grade_level)) == grade.lower().strip()
        ).all()
        existing = next(
            (st for st in same_grade if _normalize_full_name(st.full_name).lower() == name.lower()),
            None,
        )
    return existing


def _find_csv_duplicates(db: Session, text: str) -> dict:
    reader = csv.DictReader(io.StringIO(text))
    seen_lrn = {}
    seen_name_grade = {}
    duplicates = []

    for row_idx, row in enumerate(reader, start=2):
        raw_sid = (row.get("student_id") or row.get("lrn") or row.get("Student ID") or "").strip()
        sid = raw_sid
        sid_digits = _lrn_digits(raw_sid)
        name = _normalize_full_name(row.get("full_name") or row.get("name") or row.get("Student Name"))
        grade = (row.get("grade_level") or row.get("grade") or "Grade 7").strip()

        reasons = []
        existing = _find_existing_student(db, sid, sid_digits, name, grade)
        if existing:
            reasons.append(
                f"Already in system as {existing.full_name} (LRN: {existing.student_id})"
            )

        lrn_key = sid_digits.lower()
        if lrn_key and lrn_key.isdigit():
            if lrn_key in seen_lrn:
                reasons.append(f"Repeated LRN in this CSV (first on row {seen_lrn[lrn_key]})")
            else:
                seen_lrn[lrn_key] = row_idx

        name_key = f"{name.lower()}|{grade.lower()}" if name and grade else ""
        if name_key:
            if name_key in seen_name_grade:
                reasons.append(
                    f"Repeated name + grade in this CSV (first on row {seen_name_grade[name_key]})"
                )
            else:
                seen_name_grade[name_key] = row_idx

        if reasons:
            duplicates.append({
                "row": row_idx,
                "student_id": sid,
                "full_name": name,
                "grade_level": grade,
                "type": "existing_system" if existing else "in_csv",
                "reason": " • ".join(reasons),
            })

    return {
        "has_duplicates": bool(duplicates),
        "duplicate_count": len(duplicates),
        "duplicates": duplicates,
    }


def _normalize_full_name(value) -> str:
    raw = " ".join(str(value or "").split())
    if not raw or "," not in raw:
        return raw

    parts = [part.strip() for part in raw.split(",") if part.strip()]
    last = parts[0] if parts else ""
    given_words = parts[1].split() if len(parts) > 1 else []
    first = given_words[0] if given_words else ""
    middle = " ".join([*given_words[1:], *parts[2:]]).strip()
    return ", ".join(part for part in (last, first, middle) if part)


@router.get("/csv-template")
def download_student_csv_template():
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "student_id", "full_name", "grade_level", "section", "gender",
        "parent_name", "parent_contact", "parent_email", "address", "school_year",
        "tuition_paid", "registration_paid", "books_paid", "energy_paid", "other_paid", "total_paid"
    ])
    writer.writerow([
        "LRN-109283746501", "Dela Cruz, Juan", "Grade 7", "Goodness", "Male",
        "Dela Cruz, Pedro", "09171234567", "pedro.delacruz@email.com", "San Jose del Monte, Bulacan", "2026-2027",
        "5718.00", "5700.00", "6900.00", "0.00", "0.00", ""
    ])
    writer.writerow([
        "LRN-109283746502", "Santos, Maria, Clara", "Grade 8", "Faithfulness", "Female",
        "Santos, Jose", "09187654321", "jose.santos@email.com", "San Jose del Monte, Bulacan", "2026-2027",
        "19060.00", "5700.00", "6900.00", "3000.00", "1500.00", ""
    ])
    writer.writerow([
        "LRN-109283746503", "Ramos, Joshua", "Kindergarten", "Joy", "Male",
        "Ramos, Carlos", "09201122334", "carlos.ramos@email.com", "San Jose del Monte, Bulacan", "2026-2027",
        "", "", "", "", "", "12600.00"
    ])
    writer.writerow([
        "LRN-109283746504", "Reyes, Ana, Marie", "Grade 1", "Faith", "Female",
        "Reyes, Elena", "09192233445", "elena.reyes@email.com", "San Jose del Monte, Bulacan", "2026-2027",
        "0.00", "0.00", "0.00", "0.00", "0.00", "0.00"
    ])
    csv_bytes = output.getvalue().encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=CCA_Students_Import_Template.csv"}
    )


@router.post("/check-csv-duplicates")
async def check_csv_duplicates(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _reject_admin_csv_upload(current_user)
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files (.csv) are supported")

    content = await file.read()
    try:
        text = content.decode("utf-8-sig")
    except Exception:
        text = content.decode("latin-1")

    result = _find_csv_duplicates(db, text)
    result["total_rows"] = max(0, len(list(csv.DictReader(io.StringIO(text)))))
    result["unique_count"] = max(0, result["total_rows"] - result["duplicate_count"])
    return result


@router.post("/import-csv")
async def import_students_csv(
    file: UploadFile = File(...),
    skip_duplicates: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _reject_admin_csv_upload(current_user)
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files (.csv) are supported")

    content = await file.read()
    try:
        text = content.decode("utf-8-sig")
    except Exception:
        text = content.decode("latin-1")

    reader = csv.DictReader(io.StringIO(text))
    duplicate_info = _find_csv_duplicates(db, text)
    duplicate_by_row = {d["row"]: d for d in duplicate_info["duplicates"]}
    duplicate_rows = set(duplicate_by_row) if skip_duplicates else set()
    duplicates_skipped = []
    imported = []
    skipped = []
    errors = []
    seen_sids = set()

    for row_idx, row in enumerate(reader, start=2):
        raw_sid = (row.get("student_id") or row.get("lrn") or row.get("Student ID") or "").strip()
        sid = raw_sid
        sid_digits = _lrn_digits(raw_sid)
        name = _normalize_full_name(row.get("full_name") or row.get("name") or row.get("Student Name"))
        grade = (row.get("grade_level") or row.get("grade") or "Grade 7").strip()

        if row_idx in duplicate_rows:
            dup = duplicate_by_row[row_idx]
            duplicates_skipped.append({
                "row": row_idx,
                "student_id": raw_sid,
                "full_name": name,
                "reason": dup["reason"],
            })
            continue

        raw_section = (row.get("section") or "Faith").strip()
        section = resolve_section(grade, raw_section)
        gender = (row.get("gender") or "Male").strip()
        parent_name = _normalize_full_name(row.get("parent_name") or row.get("parent"))
        parent_contact_raw = (row.get("parent_contact") or row.get("contact") or "").strip()
        clean_c = re.sub(r"\D", "", parent_contact_raw)
        if clean_c.startswith("63") and len(clean_c) == 12:
            clean_c = "0" + clean_c[2:]
        elif clean_c.startswith("9") and len(clean_c) == 10:
            clean_c = "0" + clean_c
        parent_contact = clean_c if len(clean_c) == 11 else parent_contact_raw
        parent_email = (row.get("parent_email") or row.get("email") or "").strip()
        address = (row.get("address") or "").strip()
        school_year = (row.get("school_year") or "2026-2027").strip()
        csv_or = (row.get("or_number") or row.get("OR Number") or "").strip()

        tuition_paid = _parse_csv_amount(row.get("tuition_paid") or row.get("Tuition Paid") or row.get("tuition"))
        reg_paid = _parse_csv_amount(row.get("registration_paid") or row.get("Registration Paid") or row.get("registration"))
        books_paid = _parse_csv_amount(row.get("books_paid") or row.get("Books Paid") or row.get("books"))
        energy_paid = _parse_csv_amount(row.get("energy_paid") or row.get("Energy Paid") or row.get("energy"))
        other_paid = _parse_csv_amount(row.get("other_paid") or row.get("Other Paid") or row.get("other"))
        total_paid_generic = _parse_csv_amount(row.get("total_paid") or row.get("Total Paid") or row.get("balance_paid") or row.get("paid_amount") or row.get("already_paid"))

        grade_benchmarks = get_grade_fee_benchmarks(grade)
        benchmark_due_map = {b["category_name"]: b["total_due"] for b in grade_benchmarks}

        if total_paid_generic > 0 and (tuition_paid + reg_paid + books_paid + energy_paid + other_paid) == 0:
            rem = total_paid_generic
            reg_paid = min(benchmark_due_map.get("Registration Fee", 5700.0), rem); rem -= reg_paid
            books_paid = min(benchmark_due_map.get("Books", 6900.0), rem); rem -= books_paid
            tuition_paid = min(benchmark_due_map.get("Tuition Fee", 19060.0), rem); rem -= tuition_paid
            energy_paid = min(benchmark_due_map.get("Energy Fee", 3000.0), rem); rem -= energy_paid
            other_paid = min(benchmark_due_map.get("Other Fees", 1500.0), rem)

        cat_paid_map = {
            "Tuition Fee": tuition_paid,
            "Registration Fee": reg_paid,
            "Books": books_paid,
            "Energy Fee": energy_paid,
            "Other Fees": other_paid,
        }

        if raw_sid and _SCIENTIFIC_NUMBER.match(raw_sid):
            errors.append(
                f"Row {row_idx}: LRN '{raw_sid}' was saved as scientific notation by Excel. "
                "Format the student_id column as Text and re-enter the full LRN."
            )
            continue

        if not name:
            errors.append(f"Row {row_idx}: Missing student name")
            continue

        existing = None
        if sid:
            candidates = [sid]
            if sid_digits and sid_digits != sid:
                candidates.extend([sid_digits, f"LRN-{sid_digits}"])
            for candidate in candidates:
                existing = db.query(Student).filter(
                    func.lower(func.trim(Student.student_id)) == candidate.lower().strip()
                ).first()
                if existing:
                    break
        if not existing and name and grade:
            same_grade = db.query(Student).filter(
                func.lower(func.trim(Student.grade_level)) == grade.lower().strip()
            ).all()
            existing = next(
                (st for st in same_grade if _normalize_full_name(st.full_name).lower() == name.lower()),
                None,
            )

        sid_key = (sid_digits or sid).lower()
        if sid_key and sid_key in seen_sids:
            errors.append(f"Row {row_idx}: Duplicate LRN / Student ID '{sid}' in this CSV")
            continue

        if existing:
            seen_sids.add(sid_key)
            existing.full_name = name
            existing.grade_level = grade
            existing.section = section
            if parent_name:
                existing.parent_name = parent_name
            if parent_contact:
                existing.parent_contact = parent_contact
            if parent_email:
                existing.parent_email = parent_email

            if not existing.fee_schedules:
                for f in grade_benchmarks:
                    db.add(StudentFeeSchedule(
                        student_id=existing.id,
                        category_name=f["category_name"],
                        sub_description=f["sub_description"],
                        total_due=f["total_due"],
                        total_paid=0.0,
                        remaining_balance=f["total_due"],
                        school_year=existing.school_year or school_year,
                    ))
                db.flush()
            else:
                for fs in existing.fee_schedules:
                    if (fs.total_due or 0.0) == 0.0 and (fs.total_paid or 0.0) == 0.0:
                        due_amt = benchmark_due_map.get(fs.category_name, 0.0)
                        if due_amt > 0:
                            fs.total_due = due_amt
                            fs.remaining_balance = due_amt

            has_payments = any(v > 0 for v in cat_paid_map.values())
            if has_payments:
                for fs in existing.fee_schedules:
                    target_paid = min(fs.total_due, cat_paid_map.get(fs.category_name, 0.0))
                    if target_paid > fs.total_paid:
                        incremental_pay = target_paid - fs.total_paid
                        fs.total_paid = target_paid
                        fs.remaining_balance = max(0.0, fs.total_due - target_paid)

                        cat_match = db.query(IncomeCategory).filter(
                            IncomeCategory.name.ilike(f"%{fs.category_name[:5]}%")
                        ).first()
                        or_num = csv_or or generate_next_or_number(db)
                        income = Income(
                            category_id=cat_match.id if cat_match else 1,
                            student_id_ref=existing.id,
                            amount=incremental_pay,
                            expected_amount=fs.total_due,
                            is_partial=1 if fs.remaining_balance > 0 else 0,
                            remaining_balance=fs.remaining_balance,
                            student_id=existing.student_id,
                            grade_level=existing.grade_level,
                            fee_type=fs.category_name,
                            envelope_verified=1,
                            description=f"Prior balance payment credited via CSV update for {fs.category_name}",
                            or_number=or_num,
                            payer_name=existing.full_name,
                            payer_type="Student",
                            payment_method="Cash",
                            school_year=existing.school_year,
                            date_recorded=ph_now_iso(),
                            remarks="Credited payment update from student CSV",
                            anomaly_score=0.0,
                            anomaly_level="Low",
                            anomaly_status="Normal",
                            is_voided=0
                        )
                        db.add(income)

            if not getattr(existing, "initial_password", None) and not getattr(existing, "password_changed", 0):
                gen_pw = generate_lrn_password(existing.student_id, existing.full_name)
                existing.initial_password = gen_pw
                existing.parent_password_hash = get_password_hash(gen_pw)
                existing.parent_username = existing.student_id
                existing.password_changed = 0

            skipped.append(existing.student_id)
            continue

        if not sid:
            errors.append(f"Row {row_idx}: Missing required LRN / Student ID for '{name}'. LRN cannot be auto-generated.")
            continue
        if not sid_digits.isdigit():
            errors.append(
                f"Row {row_idx}: Student ID / LRN '{sid}' must contain numbers only "
                "(an optional 'LRN-' prefix is allowed)."
            )
            continue

        seen_sids.add(sid_key)
        gen_pw = generate_lrn_password(sid_digits, name)
        student = Student(
            student_id=sid,
            full_name=name,
            grade_level=grade,
            section=section,
            gender=gender,
            parent_name=parent_name,
            parent_contact=parent_contact,
            parent_email=parent_email,
            address=address,
            school_year=school_year,
            parent_username=sid,
            parent_password_hash=get_password_hash(gen_pw),
            initial_password=gen_pw,
            password_changed=0,
            enrollment_status="Enrolled",
            created_at=ph_now_iso()
        )
        db.add(student)
        db.flush()

        for f in grade_benchmarks:
            cat_name = f["category_name"]
            total_due_val = f["total_due"]
            paid_for_cat = min(total_due_val, max(0.0, cat_paid_map.get(cat_name, 0.0)))
            rem_bal = max(0.0, total_due_val - paid_for_cat)

            fs = StudentFeeSchedule(
                student_id=student.id,
                category_name=cat_name,
                sub_description=f["sub_description"],
                total_due=total_due_val,
                total_paid=paid_for_cat,
                remaining_balance=rem_bal,
                school_year=school_year
            )
            db.add(fs)

            if paid_for_cat > 0:
                cat_match = db.query(IncomeCategory).filter(
                    IncomeCategory.name.ilike(f"%{cat_name[:5]}%")
                ).first()
                or_num = csv_or or generate_next_or_number(db)
                income = Income(
                    category_id=cat_match.id if cat_match else 1,
                    student_id_ref=student.id,
                    amount=paid_for_cat,
                    expected_amount=f["total_due"],
                    is_partial=1 if rem_bal > 0 else 0,
                    remaining_balance=rem_bal,
                    student_id=student.student_id,
                    grade_level=student.grade_level,
                    fee_type=cat_name,
                    envelope_verified=1,
                    description=f"Prior balance payment credited via student CSV import for {cat_name}",
                    or_number=or_num,
                    payer_name=student.full_name,
                    payer_type="Student",
                    payment_method="Cash",
                    school_year=student.school_year,
                    date_recorded=ph_now_iso(),
                    remarks="Initial credited payment from legacy school records",
                    anomaly_score=0.0,
                    anomaly_level="Low",
                    anomaly_status="Normal",
                    is_voided=0
                )
                db.add(income)

        is_superadmin = bool(current_user and (current_user.role or "").strip().lower() == "superadmin")
        imported.append({
            "student_id": sid,
            "full_name": name,
            "grade_level": grade,
            "section": section,
            "initial_password": gen_pw if is_superadmin else None,
        })

    db.commit()

    log = AuditLog(
        user_id=current_user.id if current_user else None,
        action="Bulk Student CSV Import",
        entity_type="Student",
        details=(
            f"Imported {len(imported)} students, updated/skipped {len(skipped)} existing. "
            f"Duplicate rows ignored: {len(duplicates_skipped)}. Errors: {len(errors)}."
        ),
        timestamp=ph_now_iso()
    )
    db.add(log)
    db.commit()

    return {
        "status": "success",
        "imported_count": len(imported),
        "updated_existing_count": len(skipped),
        "error_count": len(errors),
        "imported_students": imported,
        "errors": errors[:10],
        "duplicate_count": len(duplicates_skipped),
        "duplicates_skipped": duplicates_skipped[:10],
    }


@router.get("/grade-summary")
def get_grade_summary(db: Session = Depends(get_db)):
    grades = [
        "Kindergarten", "Grade 1", "Grade 2", "Grade 3", "Grade 4",
        "Grade 5", "Grade 6", "Grade 7", "Grade 8", "Grade 9", "Grade 10"
    ]
    summary = []
    for g in grades:
        students = db.query(Student).filter(Student.grade_level == g).all()
        student_count = len(students)
        total_due = 0.0
        total_paid = 0.0
        for s in students:
            for fs in s.fee_schedules:
                total_due += fs.total_due
                total_paid += fs.total_paid
        summary.append({
            "grade_level": g,
            "student_count": student_count,
            "total_due": total_due,
            "total_paid": total_paid,
            "outstanding_balance": max(0.0, total_due - total_paid),
            "collection_rate": round((total_paid / total_due * 100), 1) if total_due > 0 else 0.0
        })
    return summary


@router.get("/", response_model=List[StudentResponse])
def get_students(
    grade_level: Optional[str] = None,
    q: Optional[str] = None,
    status: Optional[str] = None,
    archived: bool = False,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user)
):
    is_password_viewer = bool(current_user and (current_user.role or "").lower() == "superadmin")
    query = db.query(Student).filter(func.coalesce(Student.is_archived, 0) == (1 if archived else 0))

    if grade_level and grade_level != "All":
        query = query.filter(Student.grade_level == grade_level)

    if q:
        search = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Student.full_name.ilike(search),
                Student.student_id.ilike(search),
                Student.parent_name.ilike(search)
            )
        )

    students = query.order_by(Student.grade_level, Student.full_name).all()

    result = []
    for s in students:
        total_due, total_paid, outstanding, payment_status = calculate_student_balance(s)
        if status and status != "All" and payment_status != status:
            continue

        pw_changed = getattr(s, "password_changed", 0) or 0
        init_pw = getattr(s, "initial_password", None) if (is_password_viewer and not pw_changed) else None

        resp = StudentResponse(
            id=s.id,
            student_id=s.student_id,
            full_name=s.full_name,
            grade_level=s.grade_level,
            section=resolve_section(s.grade_level, s.section),
            gender=s.gender,
            birthdate=s.birthdate,
            parent_name=s.parent_name,
            parent_contact=s.parent_contact,
            parent_email=s.parent_email,
            address=s.address,
            school_year=s.school_year,
            enrollment_status=s.enrollment_status,
            created_at=s.created_at,
            total_due=total_due,
            total_paid=total_paid,
            outstanding_balance=outstanding,
            payment_status=payment_status,
            initial_password=init_pw,
            password_changed=pw_changed,
            is_archived=_is_archived(s),
            archived_at=getattr(s, "archived_at", None),
            archived_by=getattr(s, "archived_by", None),
        )
        result.append(resp)

    return result


@router.get("/{student_id}", response_model=StudentDetailResponse)
def get_student_detail(
    student_id: str,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user)
):
    is_password_viewer = bool(current_user and (current_user.role or "").lower() == "superadmin")
    student = find_student_by_id_or_lrn(student_id, db, current_user)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    total_due, total_paid, outstanding, payment_status = calculate_student_balance(student)

    payments_resp = []
    for p in student.payments:
        if not p.is_voided:
            cat_name = p.category.name if p.category else p.fee_type
            payments_resp.append(
                IncomeResponse(
                    id=p.id,
                    category_id=p.category_id or 1,
                    category_name=cat_name,
                    amount=p.amount,
                    expected_amount=p.expected_amount,
                    is_partial=p.is_partial,
                    remaining_balance=p.remaining_balance,
                    student_id=p.student_id,
                    grade_level=p.grade_level,
                    envelope_verified=p.envelope_verified,
                    description=p.description or "",
                    or_number=p.or_number,
                    payer_name=p.payer_name,
                    payer_type=p.payer_type,
                    payment_method=p.payment_method,
                    reference_number=p.reference_number,
                    school_year=p.school_year,
                    date_recorded=p.date_recorded or "",
                    remarks=p.remarks,
                    recorded_by=p.recorded_by,
                    recorder_name=p.recorder.full_name if p.recorder else None,
                    is_voided=p.is_voided,
                    anomaly_score=p.anomaly_score,
                    anomaly_level=p.anomaly_level,
                    anomaly_status=p.anomaly_status,
                    cashier_notes=p.cashier_notes
                )
            )

    payments_resp.sort(key=lambda x: x.date_recorded or "", reverse=True)
    pw_changed = getattr(student, "password_changed", 0) or 0
    init_pw = getattr(student, "initial_password", None) if (is_password_viewer and not pw_changed) else None

    ai_plan = generate_student_ai_payment_plan(student, db)

    return StudentDetailResponse(
        id=student.id,
        student_id=student.student_id,
        full_name=student.full_name,
        grade_level=student.grade_level,
        section=resolve_section(student.grade_level, student.section),
        gender=student.gender,
        birthdate=student.birthdate,
        parent_name=student.parent_name,
        parent_contact=student.parent_contact,
        parent_email=student.parent_email,
        address=student.address,
        school_year=student.school_year,
        enrollment_status=student.enrollment_status,
        created_at=student.created_at,
        total_due=total_due,
        total_paid=total_paid,
        outstanding_balance=outstanding,
        payment_status=payment_status,
        initial_password=init_pw,
        password_changed=pw_changed,
        is_archived=_is_archived(student),
        archived_at=getattr(student, "archived_at", None),
        archived_by=getattr(student, "archived_by", None),
        fee_schedules=student.fee_schedules,
        payments=payments_resp,
        ai_payment_plan=ai_plan
    )


@router.get("/{student_id}/ai-plan")
def get_student_ai_payment_plan_endpoint(
    student_id: str,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user)
):
    student = find_student_by_id_or_lrn(student_id, db, current_user)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    return generate_student_ai_payment_plan(student, db)


@router.post("/", response_model=StudentResponse)
def create_student(
    data: StudentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if (current_user.role or "").strip().lower() != "registrar":
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only Registrar accounts can add student accounts."
        )
    clean_sid = (data.student_id or "").strip()
    clean_name = _normalize_full_name(data.full_name)
    clean_grade = (data.grade_level or "").strip()
    clean_contact = re.sub(r"\D", "", data.parent_contact or "")

    if not clean_contact or len(clean_contact) != 11:
        raise HTTPException(
            status_code=400,
            detail="Parent contact number is required and must be exactly 11 digits (e.g. 09171234567). Bawal kulang, bawal sobra."
        )

    if not clean_sid:
        raise HTTPException(
            status_code=400,
            detail="Learner Reference Number (LRN) / Student ID is required. LRN cannot be auto-generated."
        )

    if not clean_sid.isdigit():
        raise HTTPException(
            status_code=400,
            detail="Student ID / LRN must contain numbers only."
        )

    if not clean_name:
        raise HTTPException(status_code=400, detail="Student full name is required.")

    existing_sid = db.query(Student).filter(
        func.lower(func.trim(Student.student_id)) == clean_sid.lower()
    ).first()
    if existing_sid:
        raise HTTPException(
            status_code=400,
            detail=f"Student ID / LRN '{clean_sid}' is already registered for {existing_sid.full_name}."
        )

    same_grade = db.query(Student).filter(
        func.lower(func.trim(Student.grade_level)) == clean_grade.lower()
    ).all()
    existing_name = next(
        (st for st in same_grade if _normalize_full_name(st.full_name).lower() == clean_name.lower()),
        None,
    )
    if existing_name:
        raise HTTPException(
            status_code=400,
            detail=f"A student record for '{clean_name}' in {clean_grade} already exists (LRN: {existing_name.student_id}). Duplicate student profiles are not permitted."
        )

    canonical_sec = resolve_section(clean_grade, (data.section or "Faith").strip())
    gen_pw = generate_lrn_password(clean_sid, clean_name)
    now_iso = ph_now_iso()

    student = Student(
        student_id=clean_sid,
        full_name=clean_name,
        grade_level=clean_grade,
        section=canonical_sec,
        gender=data.gender or "Male",
        birthdate=data.birthdate,
        parent_name=_normalize_full_name(data.parent_name),
        parent_contact=clean_contact if clean_contact else (data.parent_contact or "").strip(),
        parent_email=(data.parent_email or "").strip(),
        address=data.address,
        school_year=data.school_year or "2026-2027",
        parent_username=clean_sid,
        parent_password_hash=get_password_hash(gen_pw),
        initial_password=gen_pw,
        password_changed=0,
        enrollment_status=data.enrollment_status or "Enrolled",
        created_at=now_iso
    )
    db.add(student)
    db.flush()

    grade_fees = get_grade_fee_benchmarks(clean_grade)
    for f in grade_fees:
        existing_fs = db.query(StudentFeeSchedule).filter(
            StudentFeeSchedule.student_id == student.id,
            StudentFeeSchedule.category_name == f["category_name"]
        ).first()
        if not existing_fs:
            fs = StudentFeeSchedule(
                student_id=student.id,
                category_name=f["category_name"],
                sub_description=f["sub_description"],
                total_due=f["total_due"],
                total_paid=0.0,
                remaining_balance=f["total_due"],
                school_year=student.school_year
            )
            db.add(fs)

    db.add(AuditLog(
        user_id=current_user.id if current_user else None,
        action="Created Student Account",
        entity_type="Student",
        entity_id=student.id,
        details=f"LRN: {clean_sid}, Name: {clean_name}, Grade: {clean_grade} - {canonical_sec}",
        timestamp=now_iso
    ))

    db.commit()
    db.refresh(student)

    total_due, total_paid, outstanding, payment_status = calculate_student_balance(student)
    return StudentResponse(
        id=student.id,
        student_id=student.student_id,
        full_name=student.full_name,
        grade_level=student.grade_level,
        section=student.section,
        gender=student.gender,
        birthdate=student.birthdate,
        parent_name=student.parent_name,
        parent_contact=student.parent_contact,
        parent_email=student.parent_email,
        address=student.address,
        school_year=student.school_year,
        enrollment_status=student.enrollment_status,
        created_at=student.created_at,
        total_due=total_due,
        total_paid=total_paid,
        outstanding_balance=outstanding,
        payment_status=payment_status,
        initial_password=None,
        password_changed=0,
        is_archived=_is_archived(student),
        archived_at=getattr(student, "archived_at", None),
        archived_by=getattr(student, "archived_by", None),
    )


@router.put("/{student_id}", response_model=StudentResponse)
def update_student(
    student_id: str,
    data: StudentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if (current_user.role or "").strip().lower() != "registrar":
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only Registrar accounts can edit student records."
        )
    student = find_student_by_id_or_lrn(student_id, db)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    if data.student_id:
        clean_sid = data.student_id.strip()
        if not clean_sid:
            raise HTTPException(status_code=400, detail="LRN cannot be empty.")
        if not clean_sid.isdigit():
            raise HTTPException(status_code=400, detail="Student ID / LRN must contain numbers only.")
        if clean_sid.lower() != student.student_id.lower():
            dup_sid = db.query(Student).filter(
                func.lower(func.trim(Student.student_id)) == clean_sid.lower(),
                Student.id != student.id
            ).first()
            if dup_sid:
                raise HTTPException(
                    status_code=400,
                    detail=f"Student ID / LRN '{clean_sid}' is already assigned to {dup_sid.full_name}."
                )
            student.student_id = clean_sid
            student.parent_username = clean_sid

    target_name = _normalize_full_name(data.full_name if data.full_name else student.full_name)
    target_grade = (data.grade_level.strip() if data.grade_level else student.grade_level).strip()
    if (target_name.lower() != _normalize_full_name(student.full_name).lower()
            or target_grade.lower() != student.grade_level.lower()):
        same_grade = db.query(Student).filter(
            func.lower(func.trim(Student.grade_level)) == target_grade.lower(),
            Student.id != student.id
        ).all()
        dup_name = next(
            (st for st in same_grade if _normalize_full_name(st.full_name).lower() == target_name.lower()),
            None,
        )
        if dup_name:
            raise HTTPException(
                status_code=400,
                detail=f"A student record for '{target_name}' in {target_grade} already exists (LRN: {dup_name.student_id})."
            )

    for field, val in data.dict(exclude_unset=True).items():
        if field == "parent_contact":
            clean_c = re.sub(r"\D", "", str(val or ""))
            if not clean_c or len(clean_c) != 11:
                raise HTTPException(
                    status_code=400,
                    detail="Parent contact number must be exactly 11 digits (e.g. 09171234567). Bawal kulang, bawal sobra."
                )
            setattr(student, field, clean_c)
        elif field not in ("student_id", "section"):
            setattr(student, field, val)

    student.full_name = _normalize_full_name(student.full_name)
    student.parent_name = _normalize_full_name(student.parent_name)

    student.section = resolve_section(student.grade_level, student.section)

    db.commit()
    db.refresh(student)

    total_due, total_paid, outstanding, payment_status = calculate_student_balance(student)
    pw_changed = getattr(student, "password_changed", 0) or 0
    return StudentResponse(
        id=student.id,
        student_id=student.student_id,
        full_name=student.full_name,
        grade_level=student.grade_level,
        section=student.section,
        gender=student.gender,
        birthdate=student.birthdate,
        parent_name=student.parent_name,
        parent_contact=student.parent_contact,
        parent_email=student.parent_email,
        address=student.address,
        school_year=student.school_year,
        enrollment_status=student.enrollment_status,
        created_at=student.created_at,
        total_due=total_due,
        total_paid=total_paid,
        outstanding_balance=outstanding,
        payment_status=payment_status,
        initial_password=None,
        password_changed=pw_changed,
        is_archived=_is_archived(student),
        archived_at=getattr(student, "archived_at", None),
        archived_by=getattr(student, "archived_by", None),
    )


@router.post("/{student_id}/reset-password")
def reset_student_password(
    student_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if (current_user.role or "").strip().lower() != "superadmin":
        raise HTTPException(status_code=403, detail="Unauthorized: Only SuperAdmin can reset forgotten student passwords.")

    student = find_student_by_id_or_lrn(student_id, db, current_user)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    new_pw = generate_lrn_password(student.student_id, student.full_name)
    student.initial_password = new_pw
    student.parent_password_hash = get_password_hash(new_pw)
    student.parent_username = student.student_id
    student.password_changed = 0

    db.add(AuditLog(
        user_id=current_user.id,
        action="Reset Parent LRN Password",
        entity_type="Student",
        entity_id=student.id,
        details=f"Issued fresh generated password for LRN {student.student_id} ({student.full_name})",
        timestamp=ph_now_iso()
    ))
    db.commit()

    return {
        "status": "success",
        "student_id": student.student_id,
        "full_name": student.full_name,
        "initial_password": new_pw,
    }


def _set_student_archive_state(
    student_id: str,
    archived: bool,
    db: Session,
    current_user: User,
):
    _require_student_manager(current_user)
    student = find_student_by_id_or_lrn(student_id, db, current_user)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    already_archived = bool(_is_archived(student))
    if already_archived == archived:
        return {
            "status": "unchanged",
            "student_id": student.student_id,
            "full_name": student.full_name,
            "is_archived": _is_archived(student),
        }

    actor = current_user.full_name or current_user.username or "Staff"
    student.is_archived = 1 if archived else 0
    student.archived_at = ph_now_iso() if archived else None
    student.archived_by = actor if archived else None

    db.add(AuditLog(
        user_id=current_user.id,
        action="Archived Student Account" if archived else "Restored Student Account",
        entity_type="Student",
        entity_id=student.id,
        details=(
            f"{'Archived' if archived else 'Restored'} {student.full_name} "
            f"(LRN: {student.student_id}). Balances and receipts were preserved."
        ),
        timestamp=ph_now_iso()
    ))
    db.commit()
    db.refresh(student)

    return {
        "status": "success",
        "student_id": student.student_id,
        "full_name": student.full_name,
        "is_archived": _is_archived(student),
        "archived_at": getattr(student, "archived_at", None),
        "archived_by": getattr(student, "archived_by", None),
    }


@router.post("/{student_id}/archive")
def archive_student(
    student_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    return _set_student_archive_state(student_id, True, db, current_user)


@router.post("/{student_id}/unarchive")
def unarchive_student(
    student_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    return _set_student_archive_state(student_id, False, db, current_user)


@router.post("/{student_id}/payments")
def record_student_payment(
    student_id: str,
    data: RecordStudentPaymentRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user)
):
    if current_user and (current_user.role or "").strip().lower() != "cashier":
        raise HTTPException(status_code=403, detail="Only Cashier accounts can record student payments.")

    student = find_student_by_id_or_lrn(student_id, db, current_user)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    if data.amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")

    clean_or = (data.or_number or "").strip()
    if not clean_or:
        raise HTTPException(
            status_code=400,
            detail="Official Receipt (OR) Number from the physical receipt is required."
        )

    existing_or = db.query(Income).filter(
        func.lower(func.trim(Income.or_number)) == clean_or.lower(),
        Income.is_voided == 0
    ).first()
    if existing_or:
        raise HTTPException(
            status_code=400,
            detail=f"Official Receipt Number '{clean_or}' is already recorded (Payer: {existing_or.payer_name}, Amount: ₱{existing_or.amount:,.2f}). Please verify the physical receipt number."
        )

    or_number = clean_or

    fs = db.query(StudentFeeSchedule).filter(
        StudentFeeSchedule.student_id == student.id,
        StudentFeeSchedule.category_name == data.fee_type
    ).first()

    grade_benchmarks = {b["category_name"]: b for b in get_grade_fee_benchmarks(student.grade_level)}
    benchmark_due = grade_benchmarks.get(data.fee_type, {}).get("total_due", data.amount)

    if not fs:
        fs = StudentFeeSchedule(
            student_id=student.id,
            category_name=data.fee_type,
            sub_description=grade_benchmarks.get(data.fee_type, {}).get("sub_description") or data.description or data.fee_type,
            total_due=benchmark_due,
            total_paid=0.0,
            remaining_balance=benchmark_due,
            school_year=data.school_year or "2026-2027"
        )
        db.add(fs)
        db.flush()
    elif (fs.total_due or 0.0) == 0.0 and (fs.total_paid or 0.0) == 0.0:
        fs.total_due = max(benchmark_due, data.amount)
        fs.remaining_balance = fs.total_due

    outstanding_before_pay = float(fs.remaining_balance)

    cutoff_time = (ph_now() - timedelta(minutes=60)).isoformat()
    duplicate_count = db.query(Income).filter(
        Income.student_id_ref == student.id,
        Income.fee_type == data.fee_type,
        Income.amount == data.amount,
        Income.date_recorded > cutoff_time,
        Income.is_voided == 0,
    ).count()

    fs.total_paid += data.amount
    fs.remaining_balance = max(0.0, fs.total_due - fs.total_paid)

    cat = db.query(IncomeCategory).filter(
        IncomeCategory.name.ilike(f"%{data.fee_type[:5]}%")
    ).first()
    category_id = cat.id if cat else 1

    now_iso = ph_now_iso()
    desc = data.description or f"Payment for {data.fee_type} - {student.full_name}"

    income = Income(
        category_id=category_id,
        student_id_ref=student.id,
        amount=data.amount,
        expected_amount=fs.total_due,
        is_partial=1 if fs.remaining_balance > 0 else 0,
        remaining_balance=fs.remaining_balance,
        student_id=student.student_id,
        grade_level=student.grade_level,
        fee_type=data.fee_type,
        envelope_verified=data.envelope_verified or 1,
        description=desc,
        or_number=or_number,
        payer_name=student.full_name,
        payer_type="Student",
        payment_method=data.payment_method,
        reference_number=data.reference_number,
        school_year=data.school_year or "2026-2027",
        date_recorded=now_iso,
        recorded_by=current_user.id if current_user else None,
        remarks=data.remarks,
        is_voided=0
    )

    eval_res = evaluate_single_transaction(
        amount=income.amount,
        category_id=category_id,
        category_name=data.fee_type,
        payer_name=student.full_name,
        grade_level=student.grade_level,
        payment_method=data.payment_method,
        expected_amount=fs.total_due,
        is_partial=income.is_partial,
        current_balance=outstanding_before_pay,
        duplicate_count=duplicate_count,
    )
    income.anomaly_score = eval_res.get("anomaly_score", 0.0)
    income.anomaly_level = eval_res.get("anomaly_level", "Low")
    income.anomaly_reasons = json.dumps({
        "reasons": eval_res.get("reasons", []),
        "recommendations": eval_res.get("recommendations", [])
    })
    income.anomaly_status = "Flagged" if income.anomaly_level in ["High", "Medium"] else "Normal"

    db.add(income)

    anomaly_tag = f" [ML Anomaly: {income.anomaly_level} ({income.anomaly_score}) - {income.anomaly_status}]" if income.anomaly_status == "Flagged" else ""
    audit = AuditLog(
        user_id=current_user.id if current_user else None,
        action=f"Recorded Payment {or_number} for {student.full_name}",
        entity_type="Income",
        entity_id=None,
        details=f"Fee: {data.fee_type}, Amount: ₱{data.amount:,.2f}, Method: {data.payment_method}{anomaly_tag}",
        timestamp=now_iso
    )
    db.add(audit)

    db.commit()
    db.refresh(income)

    cashier_name = current_user.full_name if current_user and current_user.full_name else "School Cashier"
    receipt_date_display = format_ph_timestamp(now_iso)

    receipt = {
        "or_number": or_number,
        "date": receipt_date_display,
        "student_name": student.full_name,
        "student_id": student.student_id,
        "grade_level": student.grade_level,
        "section": resolve_section(student.grade_level, student.section),
        "parent_name": student.parent_name or "Parent / Guardian",
        "fee_type": data.fee_type,
        "description": desc,
        "amount": data.amount,
        "payment_method": data.payment_method,
        "reference_number": data.reference_number or "N/A",
        "remaining_balance": fs.remaining_balance,
        "total_due": fs.total_due,
        "total_paid": fs.total_paid,
        "school_year": student.school_year,
        "cashier_name": cashier_name,
        "school_name": "Calvary Christian Academy"
    }

    return {
        "status": "success",
        "message": f"Payment of ₱{data.amount:,.2f} recorded successfully with OR {or_number}",
        "or_number": or_number,
        "income_id": income.id,
        "receipt": receipt,
        "anomaly": {
            "score": income.anomaly_score,
            "level": income.anomaly_level,
            "status": income.anomaly_status,
            "reasons": eval_res.get("reasons", []),
            "recommendations": eval_res.get("recommendations", [])
        }
    }


@router.get("/{student_id}/notice-letter")
def get_payment_notice_letter(student_id: str, db: Session = Depends(get_db)):
    student = find_student_by_id_or_lrn(student_id, db)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    unpaid_items = []
    total_unpaid = 0.0

    for fs in student.fee_schedules:
        bal = max(0.0, fs.total_due - fs.total_paid)
        if bal > 0:
            unpaid_items.append({
                "fee_type": fs.category_name,
                "description": fs.sub_description or fs.category_name,
                "total_due": fs.total_due,
                "total_paid": fs.total_paid,
                "outstanding_amount": bal,
                "due_date": fs.due_date or "Immediate"
            })
            total_unpaid += bal

    return {
        "school": {
            "name": "Calvary Christian Academy",
            "office": "Office of the Cashier",
            "address": "BLK 1 LOT 9-10, Sarmiento Townville, Poblacion I, CSJDM, Bulacan 3023",
            "contact": "Mobile: 0956 150 4946  Tel: (044) 305 6166",
            "administrator": "Michelle Jean Gormley",
            "administrator_title": "Administrator"
        },
        "letter_date": ph_now().strftime("%B %d, %Y"),
        "student": {
            "full_name": student.full_name,
            "student_id": student.student_id,
            "grade_level": student.grade_level,
            "section": resolve_section(student.grade_level, student.section),
            "school_year": student.school_year
        },
        "parent": {
            "name": student.parent_name or "Parent / Guardian",
            "contact": student.parent_contact or "N/A",
            "email": student.parent_email or "N/A"
        },
        "has_unpaid_balance": total_unpaid > 0,
        "unpaid_fees": unpaid_items,
        "total_outstanding": total_unpaid,
        "signatories": {
            "administrator": "Michelle Jean Gormley",
            "administrator_title": "Authorized School Administrator",
            "cashier": _cashier_name(db),
            "cashier_title": "School Cashier"
        }
    }


@router.get("/{student_id}/yearly-record")
def get_end_of_year_record(student_id: str, db: Session = Depends(get_db)):
    student = find_student_by_id_or_lrn(student_id, db)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    total_due, total_paid, outstanding, status = calculate_student_balance(student)

    fee_summary = []
    for fs in student.fee_schedules:
        fee_summary.append({
            "fee_type": fs.category_name,
            "description": fs.sub_description,
            "total_due": fs.total_due,
            "total_paid": fs.total_paid,
            "balance": max(0.0, fs.total_due - fs.total_paid),
            "status": "Cleared" if fs.total_paid >= fs.total_due else "Pending"
        })

    receipts_list = []
    for p in student.payments:
        if not p.is_voided:
            receipts_list.append({
                "or_number": p.or_number,
                "date": p.date_recorded,
                "date_display": format_ph_timestamp(p.date_recorded),
                "fee_type": p.fee_type or (p.category.name if p.category else "Tuition Fee"),
                "description": p.description,
                "amount": p.amount,
                "payment_method": p.payment_method,
                "cashier": p.recorder.full_name if p.recorder else "School Cashier"
            })

    receipts_list.sort(key=lambda x: x["date"] or "", reverse=True)

    return {
        "school": {
            "name": "CALVARY CHRISTIAN ACADEMY",
            "office": "OFFICE OF THE CASHIER",
            "address": "BLK 1 LOT 9-10, Sarmiento Townville, Poblacion I, CSJDM, Bulacan 3023",
            "contact": "Mobile: 0956 150 4946  Tel: (044) 305 6166",
            "title": "COMPLETE PAYMENT RECORDS",
            "school_year": student.school_year,
            "generated_at": ph_now_display()
        },
        "student": {
            "full_name": student.full_name,
            "student_id": student.student_id,
            "grade_level": student.grade_level,
            "section": resolve_section(student.grade_level, student.section),
            "parent_name": student.parent_name or "Parent / Guardian",
            "contact": student.parent_contact or "N/A"
        },
        "financial_summary": {
            "total_assessment": total_due,
            "total_payments_made": total_paid,
            "remaining_balance": outstanding,
            "final_status": status
        },
        "fee_breakdown": fee_summary,
        "receipts": receipts_list,
        "certified_by": {
            "cashier": _cashier_name(db),
            "administrator": "Michelle Jean Gormley"
        }
    }


@router.post("/{student_id}/ai-chat")
def student_parent_ai_chat(
    student_id: str,
    data: ParentAiChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    role = (current_user.role or "").strip().lower()
    if role not in {"parent", "cashier"}:
        raise HTTPException(status_code=403, detail="Unauthorized: Parent or Cashier access required.")

    student = find_student_by_id_or_lrn(student_id, db, current_user)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    if role == "parent":
        my_sid = getattr(current_user, "student_id", current_user.id)
        if int(student.id) != int(my_sid):
            raise HTTPException(status_code=403, detail="You can only access AI assistance for your own child's account.")

    targeted_notifs = db.query(PaymentNotification).filter(
        ~PaymentNotification.title.like("Official Overdue Balance Notice%"),
        (
            (PaymentNotification.student_id == student.id) |
            (
                (PaymentNotification.student_id.is_(None)) &
                (
                    (PaymentNotification.grade_level == student.grade_level) |
                    (PaymentNotification.grade_level.is_(None)) |
                    (PaymentNotification.grade_level == "All Grades")
                )
            )
        )
    ).order_by(PaymentNotification.id.desc()).all()

    return answer_parent_ai_chat(
        student=student,
        message=data.message,
        history=data.history or [],
        notifications=targeted_notifs,
        db=db,
        model=data.model,
    )
