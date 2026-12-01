import os
import re
import datetime
from decimal import Decimal, InvalidOperation
from typing import Dict, Any, List, Tuple
import pandas as pd
from sqlalchemy.orm import Session

from app.models.models import Customer, Invoice, TallyImport, AuditLog, SystemNotification
from app.integrations.whatsapp_provider import normalize_phone_number

def clean_decimal(value: Any) -> Decimal:
    if value is None or pd.isna(value):
        return Decimal("0.00")
    if isinstance(value, (int, float)):
        return Decimal(str(round(value, 2)))
    # String cleanup: remove ₹, commas, spaces, Dr, Cr
    cleaned = str(value).replace("₹", "").replace(",", "").replace(" ", "").strip()
    if cleaned.endswith("Dr") or cleaned.endswith("dr"):
        cleaned = cleaned[:-2].strip()
    elif cleaned.endswith("Cr") or cleaned.endswith("cr"):
        cleaned = "-" + cleaned[:-2].strip()
    try:
        return Decimal(cleaned)
    except (InvalidOperation, ValueError):
        return Decimal("0.00")

def clean_date(value: Any) -> datetime.datetime:
    if value is None or pd.isna(value):
        return datetime.datetime.utcnow()
    if isinstance(value, (datetime.datetime, pd.Timestamp)):
        return value.to_pydatetime()
    if isinstance(value, datetime.date):
        return datetime.datetime.combine(value, datetime.time.min)
    
    # Try multiple standard Indian and International formats
    date_str = str(value).strip()
    formats = [
        "%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d", "%d-%b-%Y", "%d-%B-%Y",
        "%d-%m-%y", "%d/%m/%y", "%Y/%m/%d", "%m/%d/%Y"
    ]
    for fmt in formats:
        try:
            return datetime.datetime.strptime(date_str, fmt)
        except ValueError:
            continue
    return datetime.datetime.utcnow()


class TallyService:
    @staticmethod
    def get_preview(file_path: str, filename: str) -> Dict[str, Any]:
        ext = os.path.splitext(filename)[1].lower()
        sheets = []
        selected_sheet = ""
        df = None

        if ext in [".xlsx", ".xls"]:
            excel_file = pd.ExcelFile(file_path)
            sheets = excel_file.sheet_names
            selected_sheet = sheets[0] if sheets else ""
            df = pd.read_excel(file_path, sheet_name=selected_sheet, nrows=10)
        elif ext == ".csv":
            sheets = ["Default"]
            selected_sheet = "Default"
            df = pd.read_csv(file_path, nrows=10)
        else:
            raise ValueError(f"Unsupported file format: {ext}")

        # Fill NaNs with empty string for JSON serialization
        df = df.fillna("")
        columns = [str(col).strip() for col in df.columns]
        preview_data = df.to_dict(orient="records")

        # Auto-match suggested columns
        suggested = {}
        col_lower_map = {col.lower(): col for col in columns}

        def find_match(patterns: List[str]) -> str:
            for p in patterns:
                for col_low, orig_col in col_lower_map.items():
                    if re.search(r'\b' + re.escape(p) + r'\b', col_low) or p in col_low:
                        return orig_col
            return ""

        suggested["customer_code"] = find_match(["ledger id", "party code", "customer code", "account code", "code", "ledger_id"]) or find_match(["ledger", "party", "customer", "particulars"])
        suggested["customer_name"] = find_match(["customer name", "party name", "ledger name", "party", "particulars", "name"])
        suggested["mobile"] = find_match(["mobile", "phone", "contact", "whatsapp", "cell"])
        suggested["invoice_number"] = find_match(["invoice no", "voucher no", "bill no", "ref no", "inv no", "invoice_number"])
        suggested["invoice_date"] = find_match(["invoice date", "voucher date", "bill date", "date"])
        suggested["due_date"] = find_match(["due date", "payment due", "expiry"])
        suggested["invoice_amount"] = find_match(["invoice amount", "billed amount", "debit", "total amount", "amount", "gross"])
        suggested["received_amount"] = find_match(["received amount", "paid amount", "credit", "receipt", "received"])
        suggested["outstanding_amount"] = find_match(["outstanding amount", "balance", "pending amount", "due amount", "outstanding"])
        suggested["address"] = find_match(["address", "city", "location", "street"])
        suggested["email"] = find_match(["email", "mail"])

        return {
            "filename": filename,
            "file_type": "EXCEL" if ext in [".xlsx", ".xls"] else "CSV",
            "sheets": sheets,
            "selected_sheet": selected_sheet,
            "total_preview_rows": len(preview_data),
            "columns": columns,
            "preview_data": preview_data,
            "suggested_mapping": suggested
        }

    @staticmethod
    def process_import(
        db: Session,
        file_path: str,
        filename: str,
        worksheet_name: str,
        column_mapping: Dict[str, str],
        imported_by_id: int,
        is_full_snapshot: bool = True
    ) -> TallyImport:
        ext = os.path.splitext(filename)[1].lower()
        if ext in [".xlsx", ".xls"]:
            df = pd.read_excel(file_path, sheet_name=worksheet_name or 0)
        else:
            df = pd.read_csv(file_path)

        total_rows = len(df)
        imported_rows = 0
        updated_rows = 0
        skipped_rows = 0
        errors = []

        code_col = column_mapping.get("customer_code")
        name_col = column_mapping.get("customer_name")
        mobile_col = column_mapping.get("mobile")
        inv_no_col = column_mapping.get("invoice_number")
        inv_date_col = column_mapping.get("invoice_date")
        inv_amt_col = column_mapping.get("invoice_amount")
        rec_amt_col = column_mapping.get("received_amount")
        out_amt_col = column_mapping.get("outstanding_amount")
        due_date_col = column_mapping.get("due_date")
        addr_col = column_mapping.get("address")
        email_col = column_mapping.get("email")

        file_size = os.path.getsize(file_path) if os.path.exists(file_path) else 0
        tally_import = TallyImport(
            filename=filename,
            file_type="EXCEL" if ext in [".xlsx", ".xls"] else "CSV",
            file_size=file_size,
            worksheet_name=worksheet_name,
            total_rows=total_rows,
            imported_by_id=imported_by_id,
            status="PROCESSING"
        )
        db.add(tally_import)
        db.flush()

        # Cache existing customers and invoices
        existing_customers = {c.customer_code: c for c in db.query(Customer).all()}
        existing_invoices = {inv.invoice_number: inv for inv in db.query(Invoice).all()}
        seen_invoice_numbers = set()

        for idx, row in df.iterrows():
            row_num = idx + 2  # 1-indexed header + 1
            try:
                raw_code = str(row.get(code_col, "")).strip() if code_col and pd.notna(row.get(code_col)) else ""
                raw_name = str(row.get(name_col, "")).strip() if name_col and pd.notna(row.get(name_col)) else ""
                raw_mobile = str(row.get(mobile_col, "")).strip() if mobile_col and pd.notna(row.get(mobile_col)) else ""
                raw_inv_no = str(row.get(inv_no_col, "")).strip() if inv_no_col and pd.notna(row.get(inv_no_col)) else ""

                if not raw_code:
                    if raw_name:
                        raw_code = re.sub(r'[^A-Za-z0-9]', '_', raw_name).upper()[:50]
                    else:
                        errors.append({"row": row_num, "error": "Missing Customer Code / Ledger ID and Name"})
                        skipped_rows += 1
                        continue

                if not raw_name:
                    raw_name = f"Customer {raw_code}"

                if not raw_mobile:
                    errors.append({"row": row_num, "error": "Missing Mobile Number"})
                    skipped_rows += 1
                    continue

                norm_phone = normalize_phone_number(raw_mobile)

                # Upsert Customer
                customer = existing_customers.get(raw_code)
                if not customer:
                    customer = Customer(
                        customer_code=raw_code,
                        customer_name=raw_name,
                        ledger_name=raw_name,
                        mobile=raw_mobile,
                        normalized_phone=norm_phone,
                        address=str(row.get(addr_col, "")) if addr_col and pd.notna(row.get(addr_col)) else None,
                        email=str(row.get(email_col, "")) if email_col and pd.notna(row.get(email_col)) else None,
                        whatsapp_opt_in=True,
                        opt_out=False,
                        status="ACTIVE"
                    )
                    db.add(customer)
                    db.flush()
                    existing_customers[raw_code] = customer
                else:
                    customer.customer_name = raw_name
                    customer.mobile = raw_mobile
                    customer.normalized_phone = norm_phone
                    if addr_col and pd.notna(row.get(addr_col)):
                        customer.address = str(row.get(addr_col))
                    if email_col and pd.notna(row.get(email_col)):
                        customer.email = str(row.get(email_col))

                # Determine invoice number (explicit voucher no, or synthetic ledger balance entry if amounts are present)
                has_amounts = bool((out_amt_col and pd.notna(row.get(out_amt_col))) or (inv_amt_col and pd.notna(row.get(inv_amt_col))))
                if (not raw_inv_no or raw_inv_no.lower() == "nan") and has_amounts:
                    raw_inv_no = f"LEDGER-{raw_code}"[:100]

                if raw_inv_no and raw_inv_no.lower() != "nan":
                    seen_invoice_numbers.add(raw_inv_no)
                    inv_date = clean_date(row.get(inv_date_col)) if inv_date_col else datetime.datetime.utcnow()
                    due_date = clean_date(row.get(due_date_col)) if due_date_col and pd.notna(row.get(due_date_col)) else None
                    inv_amt = clean_decimal(row.get(inv_amt_col)) if inv_amt_col else Decimal("0.00")
                    rec_amt = clean_decimal(row.get(rec_amt_col)) if rec_amt_col else Decimal("0.00")

                    if out_amt_col and pd.notna(row.get(out_amt_col)):
                        out_amt = clean_decimal(row.get(out_amt_col))
                        if inv_amt == Decimal("0.00") and out_amt > Decimal("0.00"):
                            inv_amt = out_amt
                    else:
                        out_amt = inv_amt - rec_amt

                    # Status classification
                    if out_amt <= Decimal("0.00") and inv_amt > Decimal("0.00"):
                        inv_status = "PAID"
                    elif rec_amt > Decimal("0.00") and out_amt > Decimal("0.00"):
                        inv_status = "PARTIALLY_PAID"
                    elif out_amt > Decimal("0.00"):
                        inv_status = "PENDING"
                    else:
                        inv_status = "PAID"

                    inv = existing_invoices.get(raw_inv_no)
                    if not inv:
                        inv = Invoice(
                            invoice_number=raw_inv_no,
                            customer_id=customer.id,
                            invoice_date=inv_date,
                            due_date=due_date,
                            invoice_amount=inv_amt,
                            received_amount=rec_amt,
                            outstanding_amount=out_amt,
                            status=inv_status
                        )
                        db.add(inv)
                        existing_invoices[raw_inv_no] = inv
                        imported_rows += 1
                    else:
                        inv.customer_id = customer.id
                        inv.invoice_date = inv_date
                        inv.due_date = due_date
                        inv.invoice_amount = inv_amt
                        inv.received_amount = rec_amt
                        inv.outstanding_amount = out_amt
                        inv.status = inv_status
                        updated_rows += 1
                else:
                    imported_rows += 1

            except Exception as e:
                errors.append({"row": row_num, "error": str(e)})
                skipped_rows += 1

        # Reconcile stale pending invoices when performing a full weekly snapshot sync
        # so Monday automation ONLY targets pending balances in the newly uploaded Excel.
        reconciled_old_count = 0
        if is_full_snapshot and (imported_rows + updated_rows) > 0:
            sync_date = datetime.datetime.utcnow().strftime("%Y-%m-%d")
            for inv_no, old_inv in existing_invoices.items():
                if inv_no not in seen_invoice_numbers and old_inv.status in ["PENDING", "PARTIALLY_PAID"]:
                    old_inv.received_amount = old_inv.invoice_amount
                    old_inv.outstanding_amount = Decimal("0.00")
                    old_inv.status = "PAID"
                    old_inv.notes = f"Cleared automatically on snapshot sync ({filename} on {sync_date})"
                    reconciled_old_count += 1

        # Finalize import status
        tally_import.imported_rows = imported_rows
        tally_import.updated_rows = updated_rows
        tally_import.skipped_rows = skipped_rows
        tally_import.error_count = len(errors)
        tally_import.error_report = errors
        tally_import.status = "SUCCESS" if len(errors) == 0 else ("PARTIAL" if (imported_rows + updated_rows) > 0 else "FAILED")

        # Create audit log
        audit = AuditLog(
            user_id=imported_by_id,
            user_name="User" if not imported_by_id else f"User {imported_by_id}",
            action="IMPORT_TALLY",
            entity_type="TallyImport",
            entity_id=str(tally_import.id),
            details={
                "filename": filename,
                "total": total_rows,
                "imported": imported_rows,
                "updated": updated_rows,
                "reconciled_old_pending": reconciled_old_count,
                "errors": len(errors)
            }
        )
        db.add(audit)

        # Create notification
        notif = SystemNotification(
            recipient_role="ALL",
            title=f"Tally Import {tally_import.status}",
            message=(
                f"File {filename} synchronized. {imported_rows} imported, {updated_rows} updated, "
                f"{reconciled_old_count} previous pending cleared, {len(errors)} issues."
            ),
            category="TALLY",
            is_read=False
        )
        db.add(notif)

        db.commit()
        db.refresh(tally_import)
        return tally_import
