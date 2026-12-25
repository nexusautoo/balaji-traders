import csv
import io
import os
import re
import datetime
from zoneinfo import ZoneInfo
from typing import Dict, Any, List, Optional
import pandas as pd
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models.models import (
    Customer, Campaign, WhatsAppMessage, AuditLog, User,
    BATCH_DAYS, BATCH_SIZE
)
from app.integrations.whatsapp_provider import (
    extract_first_phone, normalize_phone_number, is_valid_phone
)
from app.init_db import reconcile_customer_batches


def get_current_week_key(reference: Optional[datetime.datetime] = None) -> str:
    ist_now = reference or datetime.datetime.now(ZoneInfo(settings.TIMEZONE)).replace(tzinfo=None)
    iso_year, iso_week, _ = ist_now.isocalendar()
    return f"{iso_year}-W{iso_week:02d}"


def compute_customer_validations(customers: List[Customer]) -> Dict[int, Dict[str, Any]]:
    """
    Validate all customers deterministically across ALL batches:
    - Processes active batches MONDAY..SATURDAY in order BEFORE UNASSIGNED overflow rows,
      so active weekday customers remain the primary record and duplicates later in the same
      batch or in subsequent batches/overflow are cleanly flagged 'DUPLICATE'.
    - Precedence: OPTED_OUT > INVALID_PHONE > DUPLICATE > VALID.
    """
    day_rank = {d: i for i, d in enumerate(BATCH_DAYS)}

    def _sort_key(c: Customer):
        r = day_rank.get(c.batch_day or "", len(BATCH_DAYS))
        pos = c.batch_position if c.batch_position is not None else c.id
        return (r, pos, c.id)

    ordered = sorted(customers, key=_sort_key)
    seen_phones: Dict[str, Customer] = {}
    results: Dict[int, Dict[str, Any]] = {}

    for cust in ordered:
        norm_phone = normalize_phone_number(cust.mobile or cust.normalized_phone)
        phone_valid = is_valid_phone(norm_phone)
        opted_out = bool(cust.opt_out or not cust.whatsapp_opt_in or cust.marketing_opt_in is False)

        if cust.batch_day in day_rank:
            global_pos = day_rank[cust.batch_day] * BATCH_SIZE + (cust.batch_position or 1)
        else:
            global_pos = cust.batch_position or cust.id

        dup_of = None
        dup_reason = None
        if opted_out:
            v_status = "OPTED_OUT"
        elif not phone_valid:
            v_status = "INVALID_PHONE"
        elif norm_phone in seen_phones:
            dup_of = seen_phones[norm_phone]
            v_status = "DUPLICATE"
            dup_batch_pos = (
                day_rank[dup_of.batch_day] * BATCH_SIZE + (dup_of.batch_position or 1)
                if dup_of.batch_day in day_rank else (dup_of.batch_position or dup_of.id)
            )
            scope = "same batch" if dup_of.batch_day == cust.batch_day else (dup_of.batch_day or "UNASSIGNED").title()
            dup_reason = f"Duplicate phone of #{dup_batch_pos} {dup_of.customer_name} ({scope})"
        else:
            seen_phones[norm_phone] = cust
            v_status = "VALID"

        results[cust.id] = {
            "normalized_phone": norm_phone,
            "is_phone_valid": phone_valid,
            "is_eligible": v_status == "VALID",
            "validation_status": v_status,
            "global_position": global_pos,
            "duplicate_of_id": dup_of.id if dup_of else None,
            "duplicate_reason": dup_reason,
        }

    return results


def get_customer_validation(cust: Customer) -> Dict[str, Any]:
    return compute_customer_validations([cust])[cust.id]


class BatchService:
    @staticmethod
    def get_batches_overview(db: Session) -> Dict[str, Any]:
        current_week = get_current_week_key()
        customers = (
            db.query(Customer)
            .filter(Customer.status != "DELETED")
            .order_by(Customer.batch_position.asc(), Customer.id.asc())
            .all()
        )
        validations = compute_customer_validations(customers)

        grouped: Dict[str, List[Customer]] = {day: [] for day in BATCH_DAYS}
        unassigned_count = 0
        total_duplicates = 0
        total_invalid = 0
        for c in customers:
            st = validations[c.id]["validation_status"]
            if st == "DUPLICATE":
                total_duplicates += 1
            elif st == "INVALID_PHONE":
                total_invalid += 1
            if c.batch_day in grouped:
                grouped[c.batch_day].append(c)
            else:
                unassigned_count += 1

        # Fetch latest campaign per batch_day
        all_campaigns = db.query(Campaign).filter(
            Campaign.batch_day.in_(BATCH_DAYS)
        ).order_by(Campaign.created_at.desc()).all()

        latest_by_day: Dict[str, Campaign] = {}
        sent_this_week_days = set()
        for camp in all_campaigns:
            if camp.batch_day not in latest_by_day:
                latest_by_day[camp.batch_day] = camp
            if camp.week_key == current_week and camp.status not in ("CANCELLED",):
                sent_this_week_days.add(camp.batch_day)

        cards = []
        for idx, day in enumerate(BATCH_DAYS):
            batch_list = grouped[day]
            valid_count = 0
            duplicate_count = 0
            invalid_count = 0
            opted_out_count = 0
            for c in batch_list:
                v = validations[c.id]
                if v["validation_status"] == "VALID":
                    valid_count += 1
                elif v["validation_status"] == "DUPLICATE":
                    duplicate_count += 1
                elif v["validation_status"] == "OPTED_OUT":
                    opted_out_count += 1
                else:
                    invalid_count += 1

            start_num = idx * BATCH_SIZE + 1
            end_num = (idx + 1) * BATCH_SIZE
            latest = latest_by_day.get(day)
            latest_summary = None
            if latest:
                msgs = db.query(WhatsAppMessage.status).filter(
                    WhatsAppMessage.campaign_id == latest.id
                ).all()
                counts = {
                    "submitted": 0,
                    "sent": 0,
                    "delivered": 0,
                    "read": 0,
                    "failed": 0,
                    "pending": 0,
                }
                for (st,) in msgs:
                    if st == "SKIPPED":
                        continue
                    if st in ("SUBMITTED", "SENT", "DELIVERED", "READ"):
                        counts["submitted"] += 1
                    if st in ("SENT", "DELIVERED", "READ"):
                        counts["sent"] += 1
                    if st in ("DELIVERED", "READ"):
                        counts["delivered"] += 1
                    if st == "READ":
                        counts["read"] += 1
                    if st == "FAILED":
                        counts["failed"] += 1
                    if st in ("QUEUED", "SENDING"):
                        counts["pending"] += 1

                latest_summary = {
                    "id": latest.id,
                    "name": latest.name,
                    "status": latest.status,
                    "message_text": latest.message_text or "",
                    "has_image": bool(latest.media_id),
                    "total_recipients": latest.target_count,
                    "submitted_count": counts["submitted"],
                    "sent_count": counts["sent"],
                    "delivered_count": counts["delivered"],
                    "read_count": counts["read"],
                    "failed_count": counts["failed"],
                    "pending_count": counts["pending"],
                    "week_key": latest.week_key,
                    "created_at": latest.created_at,
                }

            sample_recipients = []
            for pos, c in enumerate(batch_list[:3], start=1):
                v = validations[c.id]
                sample_recipients.append({
                    "batch_position": c.batch_position or pos,
                    "global_position": v["global_position"],
                    "customer_name": c.customer_name,
                    "normalized_phone": v["normalized_phone"],
                    "validation_status": v["validation_status"],
                })

            cards.append({
                "batch_day": day,
                "batch_number": idx + 1,
                "customer_range": f"Customers {start_num} to {end_num}",
                "global_start": start_num,
                "global_end": start_num + len(batch_list) - 1 if batch_list else end_num,
                "total_customers": len(batch_list),
                "valid_customers": valid_count,
                "duplicate_customers": duplicate_count,
                "invalid_customers": invalid_count,
                "opted_out_customers": opted_out_count,
                "first_customer_name": batch_list[0].customer_name if batch_list else None,
                "last_customer_name": batch_list[-1].customer_name if batch_list else None,
                "sample_recipients": sample_recipients,
                "sent_this_week": day in sent_this_week_days,
                "latest_campaign": latest_summary,
            })

        tz = ZoneInfo(settings.TIMEZONE)
        ist_now = datetime.datetime.now(tz)
        month_start_ist = ist_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        month_start_utc = month_start_ist.astimezone(datetime.timezone.utc).replace(tzinfo=None)
        monthly_sent_count = (
            db.query(func.count(WhatsAppMessage.id))
            .filter(
                WhatsAppMessage.status.in_(["SUBMITTED", "SENT", "DELIVERED", "READ"]),
                func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at) >= month_start_utc,
            )
            .scalar()
            or 0
        )

        return {
            "current_week_key": current_week,
            "monthly_sent_count": int(monthly_sent_count),
            "monthly_quota_limit": 3900,
            "monthly_billing_month": ist_now.strftime("%b %Y"),
            "total_customers_in_db": len(customers),
            "unassigned_customers": unassigned_count,
            "total_duplicate_customers": total_duplicates,
            "total_invalid_customers": total_invalid,
            "batches": cards,
        }

    @staticmethod
    def get_batch_recipients(db: Session, batch_day: str) -> Dict[str, Any]:
        day = batch_day.strip().upper()
        if day not in BATCH_DAYS and day not in ("UNASSIGNED", "ISSUES"):
            raise ValueError(f"Invalid batch day '{batch_day}'. Must be one of {BATCH_DAYS}, UNASSIGNED, or ISSUES.")

        all_customers = (
            db.query(Customer)
            .filter(Customer.status != "DELETED")
            .order_by(Customer.batch_position.asc(), Customer.id.asc())
            .all()
        )
        validations = compute_customer_validations(all_customers)

        if day == "UNASSIGNED":
            customers = [c for c in all_customers if (c.batch_day or "UNASSIGNED") not in BATCH_DAYS]
        elif day == "ISSUES":
            day_rank = {d: i for i, d in enumerate(BATCH_DAYS)}
            customers = sorted(
                [
                    c for c in all_customers
                    if c.batch_day in BATCH_DAYS
                    and validations[c.id]["validation_status"] != "VALID"
                ],
                key=lambda c: (day_rank.get(c.batch_day or "", len(BATCH_DAYS)), c.batch_position or c.id, c.id),
            )
        else:
            customers = [c for c in all_customers if c.batch_day == day]

        current_week = get_current_week_key()
        this_week_campaigns = db.query(Campaign).filter(
            Campaign.batch_day == day,
            Campaign.week_key == current_week,
            Campaign.status != "CANCELLED"
        ).order_by(Campaign.created_at.desc()).all() if day in BATCH_DAYS else []

        valid_count = 0
        duplicate_count = 0
        invalid_count = 0
        opted_out_count = 0
        recipients = []

        for pos, cust in enumerate(customers, start=1):
            v = validations[cust.id]
            if v["validation_status"] == "VALID":
                valid_count += 1
            elif v["validation_status"] == "DUPLICATE":
                duplicate_count += 1
            elif v["validation_status"] == "OPTED_OUT":
                opted_out_count += 1
            else:
                invalid_count += 1

            recipients.append({
                "id": cust.id,
                "batch_day": cust.batch_day or "UNASSIGNED",
                "batch_position": cust.batch_position or pos,
                "global_position": v["global_position"],
                "customer_code": cust.customer_code,
                "customer_name": cust.customer_name,
                "original_mobile": extract_first_phone(cust.mobile) or str(cust.mobile or ""),
                "normalized_phone": v["normalized_phone"],
                "is_phone_valid": v["is_phone_valid"],
                "whatsapp_opt_in": bool(cust.whatsapp_opt_in),
                "opt_out": bool(cust.opt_out),
                "is_eligible": v["is_eligible"],
                "validation_status": v["validation_status"],
                "duplicate_reason": v["duplicate_reason"],
            })

        return {
            "batch_day": day,
            "total_customers": len(customers),
            "valid_customers": valid_count,
            "duplicate_customers": duplicate_count,
            "invalid_customers": invalid_count,
            "opted_out_customers": opted_out_count,
            "sent_this_week": len(this_week_campaigns) > 0,
            "this_week_campaign_names": [c.name for c in this_week_campaigns],
            "recipients": recipients,
        }

    @staticmethod
    def swap_overflow_customer(
        db: Session,
        target_customer_id: int,
        overflow_customer_id: int,
        actor: Optional[User] = None,
    ) -> Dict[str, Any]:
        target = db.query(Customer).filter(Customer.id == target_customer_id).first()
        overflow = db.query(Customer).filter(Customer.id == overflow_customer_id).first()
        if not target or not overflow:
            raise ValueError("Customer record not found.")
        if target.batch_day not in BATCH_DAYS:
            raise ValueError("Target slot must belong to an active Monday–Saturday batch.")
        if (overflow.batch_day or "UNASSIGNED") in BATCH_DAYS:
            raise ValueError("Selected replacement customer must be in the Overflow / Unassigned list.")

        old_day = target.batch_day
        old_pos = target.batch_position
        target.batch_day = "UNASSIGNED"
        target.batch_position = target.id
        overflow.batch_day = old_day
        overflow.batch_position = old_pos

        if actor:
            db.add(AuditLog(
                user_id=actor.id,
                user_name=actor.full_name,
                action="SWAP_OVERFLOW_CUSTOMER",
                entity_type="Customer",
                entity_id=str(overflow.id),
                details={
                    "batch_day": old_day,
                    "batch_position": old_pos,
                    "activated_id": overflow.id,
                    "moved_to_overflow_id": target.id,
                },
            ))
        db.commit()
        return {
            "success": True,
            "message": f"Moved '{overflow.customer_name}' into {old_day.title()} #{old_pos} and preserved '{target.customer_name}' in Overflow.",
        }

    @staticmethod
    def update_customer_contact(
        db: Session,
        customer_id: int,
        mobile: Optional[str] = None,
        opt_out: Optional[bool] = None,
        actor: Optional[User] = None,
    ) -> Dict[str, Any]:
        cust = db.query(Customer).filter(Customer.id == customer_id).first()
        if not cust:
            raise ValueError("Customer not found.")
        if mobile is not None:
            first_raw = extract_first_phone(mobile) or mobile.strip()
            if not first_raw:
                raise ValueError("Mobile number cannot be empty.")
            norm = normalize_phone_number(first_raw)
            cust.mobile = first_raw
            cust.normalized_phone = norm
        if opt_out is not None:
            cust.opt_out = bool(opt_out)
            cust.whatsapp_opt_in = not bool(opt_out)
            cust.marketing_opt_in = not bool(opt_out)
        if actor:
            db.add(AuditLog(
                user_id=actor.id,
                user_name=actor.full_name,
                action="UPDATE_CUSTOMER_CONTACT",
                entity_type="Customer",
                entity_id=str(cust.id),
                details={"updated_mobile": mobile is not None, "opt_out": opt_out},
            ))
        db.commit()
        return {"success": True, "message": f"Updated contact details for '{cust.customer_name}'."}

    @staticmethod
    def import_customers_file(
        db: Session,
        file_bytes: bytes,
        filename: str,
        imported_by: Optional[User] = None
    ) -> Dict[str, Any]:
        """
        Parse customer Excel (.xlsx/.xls) or CSV cleanly:
        - Supports both standard column-headered files (Name, Phone) AND raw Tally Sundry Debtors exports.
        - If a customer has 2+ numbers (multiple columns or comma/slash separated), takes ONLY the FIRST number.
        - Preserves original names and phones; never creates duplicate customer records.
        - Automatically assigns into 6 weekday batches of 150 each.
        """
        ext = os.path.splitext(filename)[1].lower()
        buf = io.BytesIO(file_bytes)
        if ext in (".xlsx", ".xls"):
            xl = pd.ExcelFile(buf)
            target_sheet = "Sundry Debtors" if "Sundry Debtors" in xl.sheet_names else xl.sheet_names[0]
            raw_df = pd.read_excel(xl, sheet_name=target_sheet, header=None)
            rows_list = raw_df.values.tolist()
        elif ext == ".csv":
            text_stream = io.StringIO(file_bytes.decode("utf-8-sig", errors="replace"))
            rows_list = list(csv.reader(text_stream))
        else:
            raise ValueError("Unsupported file format. Upload .xlsx, .xls, or .csv.")

        existing_customers = db.query(Customer).all()
        existing_codes = {c.customer_code for c in existing_customers}
        existing_name_phone = {
            (c.customer_name.strip().lower(), c.normalized_phone) for c in existing_customers
        }
        existing_names = {c.customer_name.strip().lower() for c in existing_customers}

        imported = 0
        skipped_duplicates = 0
        skipped_empty = 0

        # Detect whether this is a headered CSV/Excel vs raw Sundry Debtors layout
        name_col_idx = None
        phone_col_idx = None
        start_row = 0

        if len(rows_list) > 0:
            first_row_vals = [str(v).strip().lower() if (v is not None and not pd.isna(v)) else "" for v in rows_list[0]]
            for i, val in enumerate(first_row_vals):
                if val in {"customer name", "party name", "name", "ledger name", "customer", "party"} and name_col_idx is None:
                    name_col_idx = i
                elif val in {"phone", "mobile", "phone number", "mobile number", "contact", "whatsapp"} and phone_col_idx is None:
                    phone_col_idx = i
            if name_col_idx is not None and phone_col_idx is not None:
                start_row = 1

        for idx in range(start_row, len(rows_list)):
            row_vals = rows_list[idx]
            if name_col_idx is not None and phone_col_idx is not None:
                raw_name = row_vals[name_col_idx] if name_col_idx < len(row_vals) else None
                raw_phone = row_vals[phone_col_idx] if phone_col_idx < len(row_vals) else None
            else:
                # Raw Tally Sundry Debtors layout: find first text cell (name) and first phone cell after it
                non_null = [
                    (ci, v) for ci, v in enumerate(row_vals)
                    if v is not None and not pd.isna(v) and str(v).strip() != ""
                ]
                if len(non_null) < 2:
                    skipped_empty += 1
                    continue
                raw_name = non_null[0][1]
                raw_phone = non_null[1][1]

            if pd.isna(raw_name) or pd.isna(raw_phone):
                skipped_empty += 1
                continue

            name_str = str(raw_name).strip()
            # Skip Tally metadata rows like "OM" or dates
            if not name_str or name_str.upper() == "OM" or re.match(r"^\d{4}-\d{2}-\d{2}", name_str):
                skipped_empty += 1
                continue

            first_phone = extract_first_phone(raw_phone)
            if not first_phone or not re.search(r"\d+", first_phone):
                skipped_empty += 1
                continue

            norm_phone = normalize_phone_number(first_phone)

            # Prevent duplicates
            if (name_str.lower(), norm_phone) in existing_name_phone or name_str.lower() in existing_names:
                skipped_duplicates += 1
                continue

            base_code = re.sub(r"[^A-Za-z0-9]", "_", name_str).strip("_").upper()[:45] or f"CUST_{idx}"
            code = base_code
            suffix = 1
            while code in existing_codes:
                code = f"{base_code[:40]}_{suffix}"
                suffix += 1

            cust = Customer(
                customer_code=code,
                customer_name=name_str,
                ledger_name=name_str,
                mobile=first_phone,
                normalized_phone=norm_phone,
                whatsapp_opt_in=True,
                opt_out=False,
                status="ACTIVE",
            )
            db.add(cust)
            existing_codes.add(code)
            existing_names.add(name_str.lower())
            existing_name_phone.add((name_str.lower(), norm_phone))
            imported += 1

        db.commit()
        batch_stats = reconcile_customer_batches(db)

        if imported_by:
            db.add(AuditLog(
                user_id=imported_by.id,
                user_name=imported_by.full_name,
                action="IMPORT_CUSTOMERS",
                entity_type="Customer",
                details={
                    "filename": filename,
                    "imported": imported,
                    "skipped_duplicates": skipped_duplicates,
                    "total_in_db": batch_stats["total"],
                },
            ))
            db.commit()

        return {
            "success": True,
            "filename": filename,
            "imported_count": imported,
            "skipped_duplicates": skipped_duplicates,
            "skipped_empty": skipped_empty,
            "total_customers_in_db": batch_stats["total"],
        }
