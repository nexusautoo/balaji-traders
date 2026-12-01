from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, func
from typing import List, Optional
from decimal import Decimal

from app.database import get_db
from app.models.models import Customer, Invoice, WhatsAppMessage, AuditLog, User
from app.schemas.schemas import (
    CustomerResponse, CustomerDetailResponse, CustomerCreate, CustomerUpdate,
    InvoiceResponse, WhatsAppMessageResponse
)
from app.security.auth import get_current_user
from app.integrations.whatsapp_provider import normalize_phone_number

router = APIRouter(prefix="/customers", tags=["Customers"])

@router.get("", response_model=List[CustomerResponse])
def get_customers(
    search: Optional[str] = None,
    status: Optional[str] = None,
    has_outstanding: Optional[bool] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(1000, ge=1, le=2000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(Customer).options(joinedload(Customer.invoices))
    if search:
        search_fmt = f"%{search}%"
        query = query.filter(
            or_(
                Customer.customer_name.ilike(search_fmt),
                Customer.customer_code.ilike(search_fmt),
                Customer.mobile.ilike(search_fmt)
            )
        )
    if status:
        query = query.filter(Customer.status == status)

    customers = query.offset(skip).limit(limit).all()
    
    # Calculate outstanding balance and total invoices for each customer
    result = []
    for c in customers:
        invoices = c.invoices
        total_inv = len(invoices)
        total_out = sum(
            [inv.outstanding_amount for inv in invoices if inv.status in ["PENDING", "PARTIALLY_PAID"]],
            Decimal("0.00")
        )
        
        if has_outstanding is True and total_out <= Decimal("0.00"):
            continue
        if has_outstanding is False and total_out > Decimal("0.00"):
            continue

        c_dict = {
            "id": c.id,
            "customer_code": c.customer_code,
            "customer_name": c.customer_name,
            "ledger_name": c.ledger_name,
            "mobile": c.mobile,
            "normalized_phone": c.normalized_phone,
            "address": c.address,
            "email": c.email,
            "whatsapp_opt_in": c.whatsapp_opt_in,
            "opt_out": c.opt_out,
            "status": c.status,
            "created_at": c.created_at,
            "updated_at": c.updated_at,
            "total_invoices": total_inv,
            "total_outstanding": total_out
        }
        result.append(CustomerResponse(**c_dict))
    return result

@router.get("/{customer_id}", response_model=CustomerDetailResponse)
def get_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    customer = db.query(Customer).filter(Customer.id == customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    invoices = db.query(Invoice).filter(Invoice.customer_id == customer_id).order_by(Invoice.invoice_date.desc()).all()
    messages = db.query(WhatsAppMessage).filter(WhatsAppMessage.customer_id == customer_id).order_by(WhatsAppMessage.created_at.desc()).all()

    total_out = sum(
        [inv.outstanding_amount for inv in invoices if inv.status in ["PENDING", "PARTIALLY_PAID"]],
        Decimal("0.00")
    )

    inv_responses = [
        InvoiceResponse(
            id=i.id,
            invoice_number=i.invoice_number,
            customer_id=i.customer_id,
            customer_name=customer.customer_name,
            customer_mobile=customer.mobile,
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

    msg_responses = [
        WhatsAppMessageResponse(
            id=m.id,
            customer_id=m.customer_id,
            customer_name=customer.customer_name,
            phone_number=m.phone_number,
            message_type=m.message_type,
            template_id=m.template_id,
            campaign_id=m.campaign_id,
            festival_id=m.festival_id,
            content_preview=m.content_preview,
            whatsapp_message_id=m.whatsapp_message_id,
            status=m.status,
            failure_reason=m.failure_reason,
            retry_count=m.retry_count,
            scheduled_at=m.scheduled_at,
            sent_at=m.sent_at,
            delivered_at=m.delivered_at,
            created_at=m.created_at
        ) for m in messages
    ]

    return CustomerDetailResponse(
        id=customer.id,
        customer_code=customer.customer_code,
        customer_name=customer.customer_name,
        ledger_name=customer.ledger_name,
        mobile=customer.mobile,
        normalized_phone=customer.normalized_phone,
        address=customer.address,
        email=customer.email,
        whatsapp_opt_in=customer.whatsapp_opt_in,
        opt_out=customer.opt_out,
        status=customer.status,
        created_at=customer.created_at,
        updated_at=customer.updated_at,
        total_invoices=len(invoices),
        total_outstanding=total_out,
        invoices=inv_responses,
        messages=msg_responses
    )

@router.post("", response_model=CustomerResponse)
def create_customer(
    req: CustomerCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    existing = db.query(Customer).filter(Customer.customer_code == req.customer_code).first()
    if existing:
        raise HTTPException(status_code=400, detail="Customer code already exists")

    norm_phone = normalize_phone_number(req.mobile)
    customer = Customer(
        customer_code=req.customer_code,
        customer_name=req.customer_name,
        ledger_name=req.ledger_name or req.customer_name,
        mobile=req.mobile,
        normalized_phone=norm_phone,
        address=req.address,
        email=req.email,
        whatsapp_opt_in=req.whatsapp_opt_in,
        opt_out=req.opt_out,
        status=req.status
    )
    db.add(customer)
    db.flush()

    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="CREATE_CUSTOMER",
        entity_type="Customer",
        entity_id=str(customer.id),
        details={"name": customer.customer_name, "code": customer.customer_code}
    ))
    db.commit()
    db.refresh(customer)

    return CustomerResponse(
        id=customer.id,
        customer_code=customer.customer_code,
        customer_name=customer.customer_name,
        ledger_name=customer.ledger_name,
        mobile=customer.mobile,
        normalized_phone=customer.normalized_phone,
        address=customer.address,
        email=customer.email,
        whatsapp_opt_in=customer.whatsapp_opt_in,
        opt_out=customer.opt_out,
        status=customer.status,
        created_at=customer.created_at,
        updated_at=customer.updated_at,
        total_invoices=0,
        total_outstanding=Decimal("0.00")
    )

@router.put("/{customer_id}", response_model=CustomerResponse)
def update_customer(
    customer_id: int,
    req: CustomerUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    customer = db.query(Customer).filter(Customer.id == customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    if req.customer_name is not None:
        customer.customer_name = req.customer_name
    if req.ledger_name is not None:
        customer.ledger_name = req.ledger_name
    if req.mobile is not None:
        customer.mobile = req.mobile
        customer.normalized_phone = normalize_phone_number(req.mobile)
    if req.address is not None:
        customer.address = req.address
    if req.email is not None:
        customer.email = req.email
    if req.whatsapp_opt_in is not None:
        customer.whatsapp_opt_in = req.whatsapp_opt_in
    if req.opt_out is not None:
        customer.opt_out = req.opt_out
    if req.status is not None:
        customer.status = req.status

    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="UPDATE_CUSTOMER",
        entity_type="Customer",
        entity_id=str(customer.id)
    ))
    db.commit()
    db.refresh(customer)

    total_out = sum(
        [inv.outstanding_amount for inv in customer.invoices if inv.status in ["PENDING", "PARTIALLY_PAID"]],
        Decimal("0.00")
    )

    return CustomerResponse(
        id=customer.id,
        customer_code=customer.customer_code,
        customer_name=customer.customer_name,
        ledger_name=customer.ledger_name,
        mobile=customer.mobile,
        normalized_phone=customer.normalized_phone,
        address=customer.address,
        email=customer.email,
        whatsapp_opt_in=customer.whatsapp_opt_in,
        opt_out=customer.opt_out,
        status=customer.status,
        created_at=customer.created_at,
        updated_at=customer.updated_at,
        total_invoices=len(customer.invoices),
        total_outstanding=total_out
    )
