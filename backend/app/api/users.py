from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import List, Optional

from ..database import get_db
from ..models.models import User, Income, Expense, Budget, AuditLog
from ..auth import get_password_hash, require_role
from ..schemas import UserResponse, UserCreate, UserUpdate, AdminResetPasswordRequest
from ..core.timezone import ph_now_iso

router = APIRouter(prefix="/api/users", tags=["User Accounts"])

ALLOWED_STAFF_ROLES = {"SuperAdmin", "Admin", "Cashier", "Registrar"}


def _normalize_role(role: str) -> str:
    cleaned = (role or "").strip().lower()
    for allowed in ALLOWED_STAFF_ROLES:
        if allowed.lower() == cleaned:
            return allowed
    raise HTTPException(
        status_code=400,
        detail=f"Invalid role '{role}'. Must be one of: SuperAdmin, Admin, Cashier, Registrar."
    )


def _active_superadmin_count(db: Session, exclude_user_id: Optional[int] = None) -> int:
    q = db.query(User).filter(func.lower(User.role) == "superadmin", User.is_active == 1)
    if exclude_user_id is not None:
        q = q.filter(User.id != exclude_user_id)
    return q.count()


def _serialize_user(u: User) -> UserResponse:
    pw_changed = getattr(u, "password_changed", 0) or 0
    return UserResponse(
        id=u.id,
        username=u.username,
        full_name=u.full_name,
        role=u.role,
        is_active=u.is_active,
        initial_password=getattr(u, "initial_password", None) if not pw_changed else None,
        password_changed=pw_changed,
        profile_picture=u.profile_picture,
        created_at=u.created_at,
    )


@router.get("/", response_model=List[UserResponse])
def list_users(
    role: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("SuperAdmin"))
):
    query = db.query(User)
    if role and role.lower() != "all":
        query = query.filter(func.lower(User.role) == role.strip().lower())
    if q and q.strip():
        like_str = f"%{q.strip()}%"
        query = query.filter(
            (User.username.ilike(like_str)) |
            (User.full_name.ilike(like_str))
        )
    return [_serialize_user(u) for u in query.order_by(User.id.asc()).all()]


@router.post("/", response_model=UserResponse)
def create_user(
    data: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("SuperAdmin"))
):
    username = (data.username or "").strip().lower()
    full_name = (data.full_name or "").strip()
    password = (data.password or "").strip()

    if not username or len(username) < 3:
        raise HTTPException(status_code=400, detail="Username or email must be at least 3 characters.")
    if " " in username:
        raise HTTPException(status_code=400, detail="Username cannot contain spaces.")
    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required.")
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")

    canonical_role = _normalize_role(data.role)

    existing = db.query(User).filter(func.lower(func.trim(User.username)) == username).first()
    if existing:
        raise HTTPException(status_code=400, detail=f"Username '{username}' is already registered.")

    now_iso = ph_now_iso()
    new_user = User(
        username=username,
        full_name=full_name,
        hashed_password=get_password_hash(password),
        initial_password=password,
        password_changed=0,
        role=canonical_role,
        is_active=1 if (data.is_active is None or data.is_active) else 0,
        created_at=now_iso,
    )
    db.add(new_user)
    db.flush()

    db.add(AuditLog(
        user_id=current_user.id,
        action="Created User Account",
        entity_type="User",
        entity_id=new_user.id,
        details=f"Created {canonical_role} account '{username}' ({full_name})",
        timestamp=now_iso,
    ))
    db.commit()
    db.refresh(new_user)
    return _serialize_user(new_user)


@router.put("/{user_id}", response_model=UserResponse)
def update_user(
    user_id: int,
    data: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("SuperAdmin"))
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    if data.username is not None:
        new_username = data.username.strip().lower()
        if not new_username or len(new_username) < 3 or " " in new_username:
            raise HTTPException(status_code=400, detail="Username must be at least 3 characters with no spaces.")
        dup = db.query(User).filter(
            func.lower(func.trim(User.username)) == new_username,
            User.id != user_id
        ).first()
        if dup:
            raise HTTPException(status_code=400, detail=f"Username '{new_username}' is already in use.")
        user.username = new_username

    if data.full_name is not None:
        clean_name = data.full_name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Full name cannot be empty.")
        user.full_name = clean_name

    target_role = _normalize_role(data.role) if data.role is not None else user.role
    target_active = (1 if data.is_active else 0) if data.is_active is not None else user.is_active

    if user.id == current_user.id:
        if target_active == 0:
            raise HTTPException(status_code=400, detail="You cannot deactivate your own active SuperAdmin account.")
        if target_role.lower() != "superadmin":
            raise HTTPException(status_code=400, detail="You cannot remove the SuperAdmin role from your own account.")

    was_active_superadmin = (user.role or "").lower() == "superadmin" and user.is_active == 1
    will_stay_active_superadmin = target_role.lower() == "superadmin" and target_active == 1
    if was_active_superadmin and not will_stay_active_superadmin:
        if _active_superadmin_count(db, exclude_user_id=user.id) == 0:
            raise HTTPException(status_code=400, detail="Cannot deactivate or demote the last active SuperAdmin account.")

    user.role = target_role
    user.is_active = target_active

    now_iso = ph_now_iso()
    db.add(AuditLog(
        user_id=current_user.id,
        action="Updated User Account",
        entity_type="User",
        entity_id=user.id,
        details=f"Updated account '{user.username}' (Role: {user.role}, Active: {bool(user.is_active)})",
        timestamp=now_iso,
    ))
    db.commit()
    db.refresh(user)
    return _serialize_user(user)


@router.post("/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: int,
    data: AdminResetPasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("SuperAdmin"))
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    new_pw = (data.new_password or "").strip()
    if len(new_pw) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters long.")

    user.hashed_password = get_password_hash(new_pw)
    user.initial_password = new_pw
    user.password_changed = 0
    now_iso = ph_now_iso()
    db.add(AuditLog(
        user_id=current_user.id,
        action="Reset User Password",
        entity_type="User",
        entity_id=user.id,
        details=f"SuperAdmin reset password for '{user.username}' ({user.role})",
        timestamp=now_iso,
    ))
    db.commit()
    return {"status": "success", "message": f"Password updated for {user.username}", "initial_password": new_pw}


@router.delete("/{user_id}")
def delete_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("SuperAdmin"))
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    if (user.role or "").lower() == "superadmin" and user.is_active == 1:
        if _active_superadmin_count(db, exclude_user_id=user.id) == 0:
            raise HTTPException(status_code=400, detail="Cannot delete the last active SuperAdmin account.")

    has_records = (
        db.query(Income).filter(Income.recorded_by == user_id).first() is not None
        or db.query(Expense).filter((Expense.recorded_by == user_id) | (Expense.approved_by == user_id)).first() is not None
        or db.query(Budget).filter(Budget.created_by == user_id).first() is not None
    )
    if has_records:
        raise HTTPException(
            status_code=400,
            detail="Account has recorded financial transactions. Deactivate the account instead to preserve audit history."
        )

    username = user.username
    db.query(AuditLog).filter(AuditLog.user_id == user_id).update({AuditLog.user_id: None})
    db.delete(user)
    db.add(AuditLog(
        user_id=current_user.id,
        action="Deleted User Account",
        entity_type="User",
        entity_id=user_id,
        details=f"Deleted user account '{username}'",
        timestamp=ph_now_iso(),
    ))
    db.commit()
    return {"status": "success", "message": f"User account '{username}' deleted."}
