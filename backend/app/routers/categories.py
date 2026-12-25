from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import User
from app.schemas.schemas import CategoryCreateRequest, CategoryUpdateRequest
from app.security.auth import get_current_user
from app.services.category_customer_service import (
    CategoryCustomerService,
    DuplicateCategoryError,
)

router = APIRouter(prefix="/categories", tags=["Customer Categories"])


@router.get("")
def list_categories(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return CategoryCustomerService.list_categories(db)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_category(
    req: CategoryCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return CategoryCustomerService.create_category(
            db=db,
            name=req.name,
            description=req.description,
            color=req.color,
            user=current_user,
        )
    except DuplicateCategoryError as dup_err:
        raise HTTPException(status_code=409, detail=str(dup_err))
    except ValueError as val_err:
        raise HTTPException(status_code=400, detail=str(val_err))


@router.put("/{category_id}")
def update_category(
    category_id: int,
    req: CategoryUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return CategoryCustomerService.update_category(
            db=db,
            category_id=category_id,
            name=req.name,
            description=req.description,
            color=req.color,
            user=current_user,
        )
    except DuplicateCategoryError as dup_err:
        raise HTTPException(status_code=409, detail=str(dup_err))
    except ValueError as val_err:
        status_code = 404 if "not found" in str(val_err).lower() else 400
        raise HTTPException(status_code=status_code, detail=str(val_err))


@router.delete("/{category_id}")
def delete_category(
    category_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return CategoryCustomerService.delete_category(
            db=db,
            category_id=category_id,
            user=current_user,
        )
    except ValueError as val_err:
        raise HTTPException(status_code=404, detail=str(val_err))
