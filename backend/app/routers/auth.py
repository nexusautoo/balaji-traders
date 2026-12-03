from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from datetime import datetime

from app.database import get_db
from app.models.models import User, UserRole, AuditLog, SystemNotification
from app.schemas.schemas import (
    LoginRequest, TokenResponse, UserResponse, PasswordChangeRequest, AdminResetOwnerPasswordRequest
)
from app.security.auth import (
    verify_password, get_password_hash, create_access_token, get_current_user, require_super_admin
)
from app.security.rate_limit import rate_limiter, get_client_ip

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=TokenResponse)
def login(req: LoginRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = get_client_ip(request)
    username_key = f"login_fail_user:{req.username.strip().lower()}"
    rate_limiter.check(
        key=f"login:{client_ip}",
        max_attempts=10,
        window_seconds=900,
        detail="Too many login attempts from this IP. Please try again in 15 minutes.",
    )
    rate_limiter.ensure_below_limit(
        key=username_key,
        max_attempts=12,
        window_seconds=900,
        detail="Too many failed login attempts for this account. Please try again in 15 minutes.",
    )

    user = db.query(User).filter(User.username == req.username).first()
    if not user or not verify_password(req.password, user.hashed_password):
        rate_limiter.record(key=username_key, window_seconds=900)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password"
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated"
        )

    user.last_login_at = datetime.utcnow()
    # Log audit
    db.add(AuditLog(
        user_id=user.id,
        user_name=user.full_name,
        action="LOGIN",
        entity_type="User",
        entity_id=str(user.id),
        ip_address=client_ip,
        details={"username": user.username, "role": user.role}
    ))
    db.commit()
    db.refresh(user)

    token = create_access_token(
        data={
            "sub": user.username,
            "role": user.role,
            "user_id": user.id,
            "tv": user.token_version or 1,
        }
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user
    }


@router.post("/logout")
def logout(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.token_version = (current_user.token_version or 1) + 1
    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="LOGOUT",
        entity_type="User",
        entity_id=str(current_user.id),
    ))
    db.commit()
    return {"message": "Logged out successfully"}


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.post("/change-password")
def change_password(
    req: PasswordChangeRequest,
    current_user: User = Depends(require_super_admin),
    db: Session = Depends(get_db)
):
    if not verify_password(req.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    if len(req.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters long")

    current_user.hashed_password = get_password_hash(req.new_password)
    current_user.token_version = (current_user.token_version or 1) + 1
    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="PASSWORD_CHANGE",
        entity_type="User",
        entity_id=str(current_user.id)
    ))
    db.commit()
    return {"message": "Password updated successfully"}


@router.post("/admin/reset-owner-password")
def admin_reset_owner_password(
    req: AdminResetOwnerPasswordRequest,
    current_user: User = Depends(require_super_admin),
    db: Session = Depends(get_db)
):
    owner = db.query(User).filter(User.role == UserRole.BUSINESS_OWNER).first()
    if not owner:
        raise HTTPException(status_code=404, detail="Business owner account not found")

    owner.hashed_password = get_password_hash(req.new_password)
    owner.token_version = (owner.token_version or 1) + 1
    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="ADMIN_RESET_OWNER_PASSWORD",
        entity_type="User",
        entity_id=str(owner.id),
        details={"target_username": owner.username}
    ))
    db.add(SystemNotification(
        recipient_role="SUPER_ADMIN",
        title="Client Portal Password Reset",
        message=f"Password reset for {owner.username} by {current_user.full_name}.",
        category="SYSTEM",
        is_read=False
    ))
    db.commit()
    return {"message": f"Password reset successfully for {owner.username}."}
