from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List, Optional

from ..database import get_db
from ..models.models import PaymentNotification, NotificationRead, Student, AuditLog, User
from ..schemas import PaymentNotificationCreate, PaymentNotificationResponse
from ..auth import get_current_user, get_optional_current_user
from ..core.timezone import ph_now_iso

router = APIRouter(prefix="/api/notifications", tags=["Payment Announcements"])


def _parent_student_context(current_user: User, db: Session):
    parent_student_id = getattr(current_user, "student_id", current_user.id)
    parent_grade = getattr(current_user, "student_grade", None)
    if not parent_grade and parent_student_id:
        st = db.query(Student).filter(Student.id == parent_student_id).first()
        parent_grade = st.grade_level if st else None
    return parent_student_id, parent_grade


def _is_targeted_to_parent(notif: PaymentNotification, parent_student_id: int, parent_grade: Optional[str]) -> bool:
    if notif.student_id is not None:
        return int(notif.student_id) == int(parent_student_id)
    if not notif.grade_level or notif.grade_level == "All Grades":
        return True
    return bool(parent_grade and notif.grade_level == parent_grade)


@router.get("/", response_model=List[PaymentNotificationResponse])
def get_notifications(
    student_id: Optional[int] = None,
    grade_level: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user)
):
    role = (current_user.role or "").strip().lower() if current_user else ""
    if role in {"admin", "superadmin", "registrar"}:
        return []

    query = db.query(PaymentNotification).filter(
        ~PaymentNotification.title.like("Official Overdue Balance Notice%")
    )

    if current_user and role == "parent":
        parent_student_id, parent_grade = _parent_student_context(current_user, db)
        query = query.filter(
            (PaymentNotification.student_id == parent_student_id) |
            (
                (PaymentNotification.student_id.is_(None)) &
                (
                    (PaymentNotification.grade_level == parent_grade) |
                    (PaymentNotification.grade_level.is_(None)) |
                    (PaymentNotification.grade_level == "All Grades")
                )
            )
        )
        rows = query.order_by(PaymentNotification.id.desc()).all()
        read_ids = {
            r.notification_id
            for r in db.query(NotificationRead).filter(NotificationRead.student_id == parent_student_id).all()
        }
        return [
            PaymentNotificationResponse(
                id=n.id,
                student_id=n.student_id,
                grade_level=n.grade_level,
                title=n.title,
                fee_type=n.fee_type,
                description=n.description,
                amount=n.amount,
                due_date=n.due_date,
                is_read=1 if (n.id in read_ids or (n.student_id == parent_student_id and n.is_read == 1)) else 0,
                created_at=n.created_at,
            )
            for n in rows
        ]
    elif student_id:
        student = db.query(Student).filter(Student.id == student_id).first()
        student_grade = student.grade_level if student else None
        query = query.filter(
            (PaymentNotification.student_id == student_id) |
            (
                (PaymentNotification.student_id.is_(None)) &
                (
                    (PaymentNotification.grade_level == student_grade) |
                    (PaymentNotification.grade_level.is_(None)) |
                    (PaymentNotification.grade_level == "All Grades")
                )
            )
        )
    elif grade_level and grade_level != "All Grades":
        query = query.filter(
            (PaymentNotification.grade_level == grade_level) |
            (PaymentNotification.grade_level.is_(None)) |
            (PaymentNotification.grade_level == "All Grades")
        )

    return query.order_by(PaymentNotification.id.desc()).all()


@router.post("/", response_model=PaymentNotificationResponse)
def create_notification(
    data: PaymentNotificationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    user_role = (current_user.role or "").strip().lower()
    if user_role != "cashier":
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only the Cashier can publish fee announcements."
        )

    now_iso = ph_now_iso()
    notif = PaymentNotification(
        student_id=data.student_id,
        grade_level=data.grade_level,
        title=data.title,
        fee_type=data.fee_type,
        description=data.description,
        amount=data.amount,
        due_date=data.due_date,
        is_read=0,
        created_at=now_iso
    )
    db.add(notif)

    target_desc = (
        f"Student ID #{data.student_id}"
        if data.student_id
        else (f"Grade {data.grade_level}" if data.grade_level else "All Students")
    )
    audit = AuditLog(
        user_id=current_user.id,
        action=f"Published Payment Announcement: {data.title}",
        entity_type="Notification",
        entity_id=None,
        details=f"Target: {target_desc}, Category: {data.fee_type}, Amount: ₱{data.amount:,.2f}",
        timestamp=now_iso
    )
    db.add(audit)

    db.commit()
    db.refresh(notif)
    return notif


@router.delete("/{notification_id}")
def delete_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if (current_user.role or "").lower() == "parent":
        raise HTTPException(status_code=403, detail="Unauthorized")
    notif = db.query(PaymentNotification).filter(PaymentNotification.id == notification_id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Announcement not found")
    db.delete(notif)
    db.commit()
    return {"status": "success", "message": "Announcement removed"}


@router.put("/{notification_id}/read")
def mark_as_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    notif = db.query(PaymentNotification).filter(PaymentNotification.id == notification_id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")

    role = (current_user.role or "").strip().lower()
    if role == "parent":
        parent_student_id, parent_grade = _parent_student_context(current_user, db)
        if not _is_targeted_to_parent(notif, parent_student_id, parent_grade):
            raise HTTPException(status_code=403, detail="This announcement does not belong to your account.")
        already = db.query(NotificationRead).filter(
            NotificationRead.notification_id == notification_id,
            NotificationRead.student_id == parent_student_id,
        ).first()
        if not already:
            db.add(NotificationRead(
                notification_id=notification_id,
                student_id=parent_student_id,
                read_at=ph_now_iso(),
            ))
        if notif.student_id and int(notif.student_id) == int(parent_student_id):
            notif.is_read = 1
        db.commit()
        return {"status": "success", "message": "Notification marked as read"}

    notif.is_read = 1
    db.commit()
    return {"status": "success", "message": "Notification marked as read"}
