from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List

from app.database import get_db
from app.models.models import SystemNotification, User, UserRole
from app.schemas.schemas import NotificationResponse
from app.security.auth import get_current_user

router = APIRouter(prefix="/notifications", tags=["Notifications"])

@router.get("", response_model=List[NotificationResponse])
def get_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(SystemNotification)
    if current_user.role == UserRole.BUSINESS_OWNER:
        query = query.filter(SystemNotification.recipient_role.in_(["ALL", "BUSINESS_OWNER"]))
    
    return query.order_by(SystemNotification.created_at.desc()).limit(30).all()

@router.put("/{notification_id}/read")
def mark_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    notif = db.query(SystemNotification).filter(SystemNotification.id == notification_id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    if current_user.role == UserRole.BUSINESS_OWNER and notif.recipient_role not in ["ALL", "BUSINESS_OWNER"]:
        raise HTTPException(status_code=403, detail="Access forbidden")
    notif.is_read = True
    db.commit()
    return {"message": "Notification marked as read"}
