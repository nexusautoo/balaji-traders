from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_
from typing import List, Optional
from decimal import Decimal

from app.database import get_db
from app.models.models import Invoice, Customer, User, AuditLog
from app.schemas.schemas import InvoiceResponse, InvoiceCreate, InvoiceUpdate
from app.security.auth import get_current_user

router = APIRouter(prefix="/invoices", tags=["Invoices"])

@router.get("", response_model=List[InvoiceResponse])
def get_invoices(
    search: Optional[str] = None,
    status: Optional[str] = None,
    customer_id: Optional[int] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(Invoice).options(joinedload(Invoice.customer)).join(Customer)
    if customer_id:
        query = query.filter(Invoice.customer_id == customer_id)
    if status:
        query = query.filter(Invoice.status == status)
    if search:
        search_fmt = f"%{search}%"
        query = query.filter(
            or_(
                Invoice.invoice_number.ilike(search_fmt),
                Customer.customer_name.ilike(search_fmt),
                Customer.mobile.ilike(search_fmt)
            )
        )

    invoices = query.order_by(Invoice.invoice_date.desc()).offset(skip).limit(limit).all()
    
    return [
        InvoiceResponse(
            id=i.id,
            invoice_number=i.invoice_number,
            customer_id=i.customer_id,
            customer_name=i.customer.customer_name if i.customer else None,
            customer_mobile=i.customer.mobile if i.customer else None,
            invoice_date=i.invoice_date,
            due_date=i.due_date,
            invoice_amount=i.invoice_amount,
            received_amount=i.received_amount,
            outstanding_amount=i.outstanding_amount,
            status=i.status,
            tally_guid=i.tally_guid,
            notes=i.notes,
            created_at=i.created_at
        ) for i in invoices
    ]

@router.post("", response_model=InvoiceResponse)
def create_invoice(
    req: InvoiceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    customer = db.query(Customer).filter(Customer.id == req.customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    existing = db.query(Invoice).filter(Invoice.invoice_number == req.invoice_number).first()
    if existing:
        raise HTTPException(status_code=400, detail="Invoice number already exists")

    out_amt = req.invoice_amount - req.received_amount
    inv_status = "PAID" if out_amt <= Decimal("0.00") else ("PARTIALLY_PAID" if req.received_amount > Decimal("0.00") else "PENDING")

    invoice = Invoice(
        invoice_number=req.invoice_number,
        customer_id=req.customer_id,
        invoice_date=req.invoice_date,
        due_date=req.due_date,
        invoice_amount=req.invoice_amount,
        received_amount=req.received_amount,
        outstanding_amount=out_amt,
        status=inv_status,
        notes=req.notes
    )
    db.add(invoice)
    db.commit()
    db.refresh(invoice)

    return InvoiceResponse(
        id=invoice.id,
        invoice_number=invoice.invoice_number,
        customer_id=invoice.customer_id,
        customer_name=customer.customer_name,
        customer_mobile=customer.mobile,
        invoice_date=invoice.invoice_date,
        due_date=invoice.due_date,
        invoice_amount=invoice.invoice_amount,
        received_amount=invoice.received_amount,
        outstanding_amount=invoice.outstanding_amount,
        status=invoice.status,
        notes=invoice.notes,
        created_at=invoice.created_at
    )
