from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from jose import jwt
from sqlalchemy import text, func, inspect
from .database import engine, Base, SessionLocal
from .models.models import User, Student, PaymentNotification
from .api import auth, income, dashboard, anomaly, students, notifications, users
from .seed_data import seed_database
from .auth import get_password_hash, verify_password, SECRET_KEY, ALGORITHM
from .core.timezone import ph_now_iso, resolve_section, generate_lrn_password
import os
try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="CCA FlowSys — Calvary Christian Academy CashFlow Management System",
    description="Calvary Christian Academy Student Fee Collections & ML Anomaly Detection System",
    version="2.0.0"
)

@app.middleware("http")
async def role_write_guard_middleware(request: Request, call_next):
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.url.path.startswith("/api/"):
        if request.url.path not in ("/api/auth/login", "/api/auth/change-password"):
            auth_header = request.headers.get("Authorization", "")
            if auth_header.lower().startswith("bearer "):
                token = auth_header.split(" ", 1)[1].strip()
                try:
                    payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
                    role = (payload.get("role") or "").strip().lower()
                    path = request.url.path
                    if role == "admin":
                        return JSONResponse(
                            status_code=403,
                            content={
                                "detail": "Admin (School Owner) accounts have view-only access and cannot add, modify, or delete records."
                            },
                        )
                    if role == "registrar":
                        is_allowed_student_write = (
                            path.startswith("/api/students")
                            and "/payments" not in path
                            and "/archive" not in path
                            and "/unarchive" not in path
                            and "/reset-password" not in path
                            and "/ai-chat" not in path
                        )
                        if not is_allowed_student_write:
                            return JSONResponse(
                                status_code=403,
                                content={
                                    "detail": "Registrar accounts can only add or edit student accounts and import student CSV rosters."
                                },
                            )
                    if role == "superadmin":
                        is_blocked_student_create_or_edit = (
                            path in ("/api/students/", "/api/students", "/api/students/check-csv-duplicates", "/api/students/import-csv")
                            or (path.startswith("/api/students/") and request.method == "PUT")
                        )
                        if is_blocked_student_create_or_edit:
                            return JSONResponse(
                                status_code=403,
                                content={
                                    "detail": "SuperAdmin accounts manage credentials and forgotten passwords only. Student enrollment and edits belong to the Registrar."
                                },
                            )
                    if role == "cashier":
                        is_blocked_student_admin_write = (
                            path in ("/api/students/", "/api/students", "/api/students/check-csv-duplicates", "/api/students/import-csv")
                            or (path.startswith("/api/students/") and (request.method == "PUT" or path.endswith("/reset-password")))
                        )
                        if is_blocked_student_admin_write:
                            return JSONResponse(
                                status_code=403,
                                content={
                                    "detail": "Cashier accounts cannot add, edit, or reset passwords for student accounts. Adding/editing students is handled by the Registrar."
                                },
                            )
                except Exception:
                    pass
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(income.router)
app.include_router(dashboard.router)
app.include_router(anomaly.router)
app.include_router(students.router)
app.include_router(notifications.router)
app.include_router(users.router)


def _ensure_sqlite_migrations(db):
    try:
        existing_cols = {c["name"] for c in inspect(db.bind).get_columns("students")}
        column_ddl = {
            "initial_password": "TEXT",
            "password_changed": "INTEGER DEFAULT 0",
            "is_archived": "INTEGER DEFAULT 0",
            "archived_at": "TEXT",
            "archived_by": "TEXT",
        }
        for column_name, definition in column_ddl.items():
            if column_name not in existing_cols:
                db.execute(text(f"ALTER TABLE students ADD COLUMN {column_name} {definition}"))
        db.commit()
    except Exception as e:
        print(f"Schema migration note: {e}")

    try:
        user_cols = {c["name"] for c in inspect(db.bind).get_columns("users")}
        user_ddl = {
            "initial_password": "TEXT",
            "password_changed": "INTEGER DEFAULT 0",
        }
        for column_name, definition in user_ddl.items():
            if column_name not in user_cols:
                db.execute(text(f"ALTER TABLE users ADD COLUMN {column_name} {definition}"))
        db.commit()
    except Exception as e:
        print(f"User schema migration note: {e}")

    now_iso = ph_now_iso()
    required_staff = [
        ("superadmin@cca.edu.ph", "System SuperAdmin", "SuperAdmin"),
        ("admin@cca.edu.ph", "Michelle Jean Gormley", "Admin"),
        ("cashier@cca.edu.ph", "Maria Santos", "Cashier"),
        ("registrar@cca.edu.ph", "School Registrar", "Registrar"),
    ]
    for uname, fname, role in required_staff:
        u = db.query(User).filter(User.username == uname).first()
        if not u:
            db.add(User(
                username=uname,
                full_name=fname,
                hashed_password=get_password_hash("password123"),
                initial_password="password123",
                password_changed=0,
                role=role,
                is_active=1,
                created_at=now_iso
            ))
    db.query(User).filter(
        (User.username == "principal@cca.edu.ph") | (func.lower(User.role) == "principal")
    ).delete(synchronize_session=False)
    db.commit()

    for staff_user in db.query(User).all():
        if not getattr(staff_user, "password_changed", 0) and not getattr(staff_user, "initial_password", None):
            if staff_user.hashed_password and verify_password("password123", staff_user.hashed_password):
                staff_user.initial_password = "password123"
                staff_user.password_changed = 0
    db.commit()

    all_students = db.query(Student).all()
    for st in all_students:
        canonical_sec = resolve_section(st.grade_level, st.section or "Faith")
        if st.section != canonical_sec:
            st.section = canonical_sec
        if not st.parent_username:
            st.parent_username = st.student_id
        if not getattr(st, "password_changed", 0) and not getattr(st, "initial_password", None):
            gen_pw = generate_lrn_password(st.student_id, st.full_name)
            st.initial_password = gen_pw
            st.parent_password_hash = get_password_hash(gen_pw)
            st.password_changed = 0
    db.commit()

    try:
        db.query(PaymentNotification).filter(
            PaymentNotification.title.like("Official Overdue Balance Notice%")
        ).delete(synchronize_session=False)
        db.commit()
    except Exception:
        pass


def init_db():
    try:
        db = SessionLocal()
        _ensure_sqlite_migrations(db)
        seed_database(db)
        _ensure_sqlite_migrations(db)
        db.close()
    except Exception as e:
        print(f"Database initialization note: {e}")


init_db()


@app.on_event("startup")
def startup_event():
    init_db()


from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

dist_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "dist"))
assets_dir = os.path.join(dist_dir, "assets")

if os.path.exists(assets_dir):
    app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")


@app.get("/")
def root():
    index_file = os.path.join(dist_dir, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file)
    return {
        "system": "CCA FlowSys v2.0",
        "school": "Calvary Christian Academy",
        "version": "2.0.0",
        "status": "running"
    }


@app.get("/api")
@app.get("/api/")
@app.get("/api/index")
def api_root():
    return {
        "system": "CCA FlowSys v2.0",
        "school": "Calvary Christian Academy",
        "version": "2.0.0",
        "status": "running"
    }


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.api_route("/{full_path:path}", methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"])
def serve_frontend_or_spa(full_path: str):
    if full_path.startswith("api"):
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="API endpoint not found")

    file_path = os.path.join(dist_dir, full_path)
    if os.path.isfile(file_path):
        return FileResponse(file_path)

    index_file = os.path.join(dist_dir, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file)

    return {"system": "CCA FlowSys v2.0", "status": "running"}
