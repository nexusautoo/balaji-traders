import datetime
import io
import time
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.models.models import (
    Campaign,
    Conversation,
    Customer,
    CustomerCategory,
    CustomerCategoryLink,
    InboxMessage,
    MessageTemplate,
    WhatsAppMessage,
)
from app.services.inbox_service import WINDOW_24H_SAFETY_SECONDS

IST_TZ = ZoneInfo(settings.TIMEZONE)
UTC_TZ = datetime.timezone.utc

# Mutually exclusive status groups
STATUS_TAB_FILTERS = {
    "SENT": ("SUBMITTED", "SENT"),
    "DELIVERED": ("DELIVERED",),
    "READ": ("READ",),
    "FAILED": ("FAILED",),
    "ALL": None,
}

EXPORT_FILENAME_LABEL = {
    "SENT": "Sent",
    "DELIVERED": "Delivered",
    "READ": "Read",
    "FAILED": "Failed",
    "ALL": "All",
}


def format_ist_datetime(dt: Optional[datetime.datetime]) -> str:
    if not dt:
        return ""
    if dt.tzinfo is None:
        dt_utc = dt.replace(tzinfo=UTC_TZ)
    else:
        dt_utc = dt.astimezone(UTC_TZ)
    dt_ist = dt_utc.astimezone(IST_TZ)
    return dt_ist.strftime("%Y-%m-%d %H:%M:%S IST")


def _parse_ist_date_range(date_from: Optional[str], date_to: Optional[str]) -> Tuple[Optional[datetime.datetime], Optional[datetime.datetime]]:
    start_utc = None
    end_utc = None
    if date_from and date_from.strip():
        d_start = datetime.datetime.strptime(date_from.strip(), "%Y-%m-%d")
        ist_start = d_start.replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=IST_TZ)
        start_utc = ist_start.astimezone(UTC_TZ).replace(tzinfo=None)
    if date_to and date_to.strip():
        d_end = datetime.datetime.strptime(date_to.strip(), "%Y-%m-%d")
        ist_end = d_end.replace(hour=23, minute=59, second=59, microsecond=999999, tzinfo=IST_TZ)
        end_utc = ist_end.astimezone(UTC_TZ).replace(tzinfo=None)
    return start_utc, end_utc


def _normalize_display_status(raw_status: str) -> str:
    st = (raw_status or "").upper()
    if st == "SUBMITTED":
        return "SENT"
    return st


class ReportService:
    @staticmethod
    def get_dashboard_summary(db: Session) -> Dict[str, Any]:
        total_customers = (
            db.query(func.count(Customer.id))
            .filter(Customer.status != "DELETED")
            .scalar()
            or 0
        )
        total_incoming = db.query(func.count(InboxMessage.id)).scalar() or 0
        unread_messages = (
            db.query(func.coalesce(func.sum(Conversation.unread_count), 0)).scalar() or 0
        )

        cutoff_unix = int(time.time()) - WINDOW_24H_SAFETY_SECONDS
        active_windows = (
            db.query(func.count(Conversation.id))
            .filter(
                Conversation.last_incoming_meta_ts.isnot(None),
                Conversation.last_incoming_meta_ts > cutoff_unix,
            )
            .scalar()
            or 0
        )
        expired_windows = (
            db.query(func.count(Conversation.id))
            .filter(
                (Conversation.last_incoming_meta_ts.is_(None))
                | (Conversation.last_incoming_meta_ts <= cutoff_unix)
            )
            .scalar()
            or 0
        )

        status_rows = db.query(WhatsAppMessage.status, func.count(WhatsAppMessage.id)).group_by(WhatsAppMessage.status).all()
        counts_by_status = {str(st or "").upper(): int(cnt or 0) for st, cnt in status_rows}

        awaiting_delivery_count = counts_by_status.get("SUBMITTED", 0) + counts_by_status.get("SENT", 0)
        delivered_only_count = counts_by_status.get("DELIVERED", 0)
        read_count = counts_by_status.get("READ", 0)
        failed_count = counts_by_status.get("FAILED", 0)

        # Total Messages Sent = all messages accepted/sent to Meta (Sent + Delivered + Read)
        total_sent = awaiting_delivery_count + delivered_only_count + read_count
        # Delivered KPI = delivered (either currently delivered or progressed to read) or strict current?
        # Wait: keep Delivered KPI matching Message Reports Delivered or clearly include counts:
        # Let's expose both strict current-status counts (matching the 5 tabs) AND cumulative counts cleanly!
        balaji_added_count = (
            db.query(func.count(Customer.id))
            .filter(Customer.status != "DELETED", Customer.created_by_role == "balaji_owner")
            .scalar()
            or 0
        )

        return {
            "total_customers": int(total_customers),
            "total_incoming_messages": int(total_incoming),
            "unread_messages": int(unread_messages),
            "active_24h_windows": int(active_windows),
            "expired_24h_windows": int(expired_windows),
            "total_messages_sent": int(total_sent),
            "sent_only_count": int(awaiting_delivery_count),
            "delivered_messages": int(delivered_only_count),
            "delivered_cumulative": int(delivered_only_count + read_count),
            "read_messages": int(read_count),
            "failed_messages": int(failed_count),
            "balaji_added_customers": int(balaji_added_count),
        }

    @staticmethod
    def _build_filtered_rows(
        db: Session,
        status_tab: str = "ALL",
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        campaign_id: Optional[int] = None,
        category_id: Optional[int] = None,
        search: Optional[str] = None,
    ) -> Tuple[List[Dict[str, Any]], Dict[str, int]]:
        tab_key = (status_tab or "ALL").strip().upper()
        if tab_key not in STATUS_TAB_FILTERS:
            raise ValueError(f"Invalid status tab '{status_tab}'. Must be SENT, DELIVERED, READ, FAILED, or ALL.")

        start_utc, end_utc = _parse_ist_date_range(date_from, date_to)

        query = (
            db.query(WhatsAppMessage)
            .options(
                joinedload(WhatsAppMessage.customer),
                joinedload(WhatsAppMessage.campaign),
                joinedload(WhatsAppMessage.template),
            )
            .order_by(func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at).desc(), WhatsAppMessage.id.desc())
        )

        if campaign_id is not None:
            query = query.filter(WhatsAppMessage.campaign_id == campaign_id)

        if start_utc is not None:
            query = query.filter(func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at) >= start_utc)
        if end_utc is not None:
            query = query.filter(func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at) <= end_utc)

        all_rows = query.all()

        # Optional category filter (matches either message's campaign category_name/category_ids OR customer's assigned category)
        allowed_customer_ids_for_cat = None
        target_cat_name = None
        if category_id is not None:
            cat_obj = db.query(CustomerCategory).filter(CustomerCategory.id == category_id).first()
            target_cat_name = cat_obj.name if cat_obj else None
            allowed_customer_ids_for_cat = {
                r[0]
                for r in db.query(CustomerCategoryLink.customer_id)
                .filter(CustomerCategoryLink.category_id == category_id)
                .all()
            }

        pre_status_rows: List[WhatsAppMessage] = []
        q_lower = (search or "").strip().lower()

        for m in all_rows:
            if category_id is not None:
                camp_cat_ids = (m.campaign.category_ids if m.campaign else None) or []
                matches_camp_cat = (
                    (category_id in camp_cat_ids)
                    or (target_cat_name and target_cat_name.lower() in (m.category_name or (m.campaign.category_name if m.campaign else "") or "").lower())
                )
                matches_cust_cat = m.customer_id in (allowed_customer_ids_for_cat or set())
                if not matches_camp_cat and not matches_cust_cat:
                    continue

            cust_name = (
                (m.customer.customer_name if m.customer else None)
                or m.customer_name_snapshot
                or "Customer"
            )
            camp_name = (
                m.campaign.name
                if m.campaign
                else ("1-on-1 Inbox Template" if m.message_type == "INBOX_TEMPLATE" else "1-on-1 Inbox Reply" if m.message_type == "INBOX_REPLY" else "Test Send")
            )
            if q_lower:
                if (
                    q_lower not in cust_name.lower()
                    and q_lower not in (m.phone_number or "").lower()
                    and q_lower not in (m.whatsapp_message_id or "").lower()
                    and q_lower not in camp_name.lower()
                    and q_lower not in (m.content_preview or "").lower()
                ):
                    continue

            pre_status_rows.append(m)

        # Compute mutually exclusive tab counts over the filtered dataset
        tab_counts = {"SENT": 0, "DELIVERED": 0, "READ": 0, "FAILED": 0, "ALL": len(pre_status_rows)}
        for m in pre_status_rows:
            st = (m.status or "").upper()
            if st in ("SUBMITTED", "SENT"):
                tab_counts["SENT"] += 1
            elif st == "DELIVERED":
                tab_counts["DELIVERED"] += 1
            elif st == "READ":
                tab_counts["READ"] += 1
            elif st == "FAILED":
                tab_counts["FAILED"] += 1

        allowed_statuses = STATUS_TAB_FILTERS[tab_key]
        final_rows = (
            [m for m in pre_status_rows if (m.status or "").upper() in allowed_statuses]
            if allowed_statuses is not None
            else pre_status_rows
        )

        serialized: List[Dict[str, Any]] = []
        for m in final_rows:
            cust_name = (
                (m.customer.customer_name if m.customer else None)
                or m.customer_name_snapshot
                or "Customer"
            )
            camp_name = (
                m.campaign.name
                if m.campaign
                else ("1-on-1 Inbox Template" if m.message_type == "INBOX_TEMPLATE" else "1-on-1 Inbox Reply" if m.message_type == "INBOX_REPLY" else "Single Test")
            )
            cat_name = m.category_name or (m.campaign.category_name if m.campaign else None)
            serialized.append({
                "id": m.id,
                "customer_id": m.customer_id,
                "customer_name": cust_name,
                "phone_number": str(m.phone_number or ""),
                "message_content": m.content_preview,
                "template_name": m.template.template_name if m.template else (m.campaign.template_name if m.campaign else None),
                "campaign_id": m.campaign_id,
                "campaign_name": camp_name,
                "category_name": cat_name,
                "message_type": m.message_type,
                "wamid": m.whatsapp_message_id or "",
                "raw_status": (m.status or "").upper(),
                "status": _normalize_display_status(m.status),
                "failure_code": m.error_code,
                "failure_reason": m.failure_reason or "",
                "sent_at": m.sent_at,
                "delivered_at": m.delivered_at,
                "read_at": m.read_at,
                "failed_at": m.failed_at,
                "timestamp": m.sent_at or m.created_at,
            })

        return serialized, tab_counts

    @staticmethod
    def get_message_reports(
        db: Session,
        status_tab: str = "ALL",
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        campaign_id: Optional[int] = None,
        category_id: Optional[int] = None,
        search: Optional[str] = None,
        page: int = 1,
        page_size: int = 50,
    ) -> Dict[str, Any]:
        rows, tab_counts = ReportService._build_filtered_rows(
            db=db,
            status_tab=status_tab,
            date_from=date_from,
            date_to=date_to,
            campaign_id=campaign_id,
            category_id=category_id,
            search=search,
        )
        total = len(rows)
        safe_page_size = max(1, min(page_size, 250))
        total_pages = max(1, (total + safe_page_size - 1) // safe_page_size)
        safe_page = max(1, min(page, total_pages))
        start = (safe_page - 1) * safe_page_size
        return {
            "items": rows[start:start + safe_page_size],
            "total": total,
            "page": safe_page,
            "page_size": safe_page_size,
            "total_pages": total_pages,
            "tab_counts": tab_counts,
            "status_tab": (status_tab or "ALL").strip().upper(),
        }

    @staticmethod
    def export_message_reports_xlsx(
        db: Session,
        status_tab: str = "ALL",
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        campaign_id: Optional[int] = None,
        category_id: Optional[int] = None,
        search: Optional[str] = None,
    ) -> Tuple[bytes, str]:
        tab_key = (status_tab or "ALL").strip().upper()
        rows, _ = ReportService._build_filtered_rows(
            db=db,
            status_tab=tab_key,
            date_from=date_from,
            date_to=date_to,
            campaign_id=campaign_id,
            category_id=category_id,
            search=search,
        )

        wb = openpyxl.Workbook()
        ws = wb.active
        label = EXPORT_FILENAME_LABEL.get(tab_key, "All")
        ws.title = f"{label} Messages"[:31]

        headers = [
            "Customer Name",
            "Phone Number",
            "Message Content",
            "Campaign Name",
            "Message ID",
            "Message Status",
            "Sent Date",
            "Delivered Date",
            "Read Date",
            "Failure Reason",
        ]

        header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
        header_font = Font(bold=True, color="FFFFFF", size=11)
        thin_side = Side(style="thin", color="CBD5E1")
        cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

        ws.append(headers)
        ws.row_dimensions[1].height = 24
        for col_idx in range(1, len(headers) + 1):
            c = ws.cell(row=1, column=col_idx)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="left", vertical="center")
            c.border = cell_border

        for row_idx, item in enumerate(rows, start=2):
            phone_str = str(item["phone_number"] or "").strip()
            vals = [
                item["customer_name"],
                phone_str,
                item["message_content"] or "",
                item["campaign_name"] or "",
                item["wamid"] or "",
                item["status"],
                format_ist_datetime(item["sent_at"]),
                format_ist_datetime(item["delivered_at"]),
                format_ist_datetime(item["read_at"]),
                item["failure_reason"] or "",
            ]
            for col_idx, val in enumerate(vals, start=1):
                cell = ws.cell(row=row_idx, column=col_idx)
                if col_idx == 2:
                    # Strictly format Phone Number as text string so Excel never renders scientific notation
                    cell.value = phone_str
                    cell.number_format = "@"
                    cell.data_type = "s"
                else:
                    cell.value = val
                cell.border = cell_border
                cell.alignment = Alignment(
                    horizontal="left",
                    vertical="top",
                    wrap_text=(col_idx in (3, 10)),
                )

        # Freeze header row and enable auto-filter
        ws.freeze_panes = "A2"
        last_row = max(1, len(rows) + 1)
        ws.auto_filter.ref = f"A1:J{last_row}"

        # Auto-adjust column widths cleanly
        min_widths = {1: 22, 2: 18, 3: 42, 4: 26, 5: 30, 6: 16, 7: 23, 8: 23, 9: 23, 10: 32}
        max_widths = {1: 35, 2: 20, 3: 60, 4: 38, 5: 44, 6: 18, 7: 26, 8: 26, 9: 26, 10: 50}
        for col_idx in range(1, len(headers) + 1):
            col_letter = get_column_letter(col_idx)
            longest = len(headers[col_idx - 1])
            for r_i in range(2, last_row + 1):
                v = str(ws.cell(row=r_i, column=col_idx).value or "")
                first_line = v.split("\n")[0]
                if len(first_line) > longest:
                    longest = len(first_line)
            width = max(min_widths[col_idx], min(max_widths[col_idx], longest + 4))
            ws.column_dimensions[col_letter].width = width

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)

        today_ist = datetime.datetime.now(IST_TZ).strftime("%Y-%m-%d")
        filename = f"Balaji_{label}_Messages_{today_ist}.xlsx"
        return buf.getvalue(), filename
