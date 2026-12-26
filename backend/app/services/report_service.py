import datetime
import io
import json
import math
import time
from typing import Any, Dict, List, Optional, Set, Tuple
from zoneinfo import ZoneInfo

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.models.models import (
    AuditLog,
    Campaign,
    Conversation,
    Customer,
    CustomerCategory,
    CustomerCategoryLink,
    InboxMessage,
    MessageTemplate,
    SystemSetting,
    User,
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


WEEKDAY_BATCH_SET = {"MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"}


def _get_excluded_campaign_ids(db: Session, include_superseded: bool = False) -> Set[int]:
    """
    Identify CANCELLED campaigns and any older/superseded runs so Dashboard KPIs
    (both Balaji Portal & Nexus Admin) and default Message Reports match the exact
    latest active Mon–Sat batch runs (and active category campaigns) with zero inflation.
    """
    if include_superseded:
        return set()

    camps = db.query(
        Campaign.id,
        Campaign.batch_day,
        Campaign.week_key,
        Campaign.category_name,
        Campaign.status,
        Campaign.created_at,
    ).all()
    if not camps:
        return set()

    msg_rows = (
        db.query(WhatsAppMessage.campaign_id, WhatsAppMessage.status, func.count(WhatsAppMessage.id))
        .filter(WhatsAppMessage.campaign_id.isnot(None))
        .group_by(WhatsAppMessage.campaign_id, WhatsAppMessage.status)
        .all()
    )
    stats_by_camp: Dict[int, Dict[str, int]] = {}
    for cid, st_raw, cnt in msg_rows:
        entry = stats_by_camp.setdefault(int(cid), {"submitted": 0, "delivered": 0, "failed": 0})
        st = str(st_raw or "").upper()
        n = int(cnt or 0)
        if st in ("SUBMITTED", "SENT", "DELIVERED", "READ"):
            entry["submitted"] += n
        if st in ("DELIVERED", "READ"):
            entry["delivered"] += n
        if st == "FAILED":
            entry["failed"] += n

    def _sort_key(c):
        return (c.created_at or datetime.datetime.min, c.id)

    def _is_newer(later, earlier) -> bool:
        if later.created_at and earlier.created_at:
            if later.created_at > earlier.created_at:
                return True
            if later.created_at < earlier.created_at:
                return False
        return later.id > earlier.id

    excluded: Set[int] = set()
    active_runs = []
    weekday_candidates: Dict[str, List[Any]] = {d: [] for d in WEEKDAY_BATCH_SET}

    for c in camps:
        st = (c.status or "").upper()
        counts = stats_by_camp.get(c.id, {"submitted": 0, "delivered": 0, "failed": 0})
        c_day = (c.batch_day or "").upper()
        if st == "CANCELLED":
            excluded.add(c.id)
            continue
        if counts["submitted"] > 0 or counts["delivered"] > 0:
            active_runs.append((c, counts))
        if c_day in WEEKDAY_BATCH_SET:
            weekday_candidates[c_day].append(c)

    # 1. For Mon–Sat fixed batches: keep ONLY the single latest non-cancelled campaign per batch_day
    #    (matches BatchService.get_batches_overview 1-to-1 so Sent/Delivered/Read/Failed always match!)
    for day, day_camps in weekday_candidates.items():
        if not day_camps:
            continue
        day_camps_sorted = sorted(day_camps, key=_sort_key, reverse=True)
        latest_camp = day_camps_sorted[0]
        for older_camp in day_camps_sorted[1:]:
            excluded.add(older_camp.id)
        # If the latest run itself was completely dead (0 submitted, 0 delivered, >0 failed)
        # and there is a newer working run elsewhere, exclude it too.
        l_counts = stats_by_camp.get(latest_camp.id, {"submitted": 0, "delivered": 0, "failed": 0})
        if l_counts["submitted"] == 0 and l_counts["delivered"] == 0 and l_counts["failed"] > 0:
            if any(_is_newer(later, latest_camp) for later, _ in active_runs):
                excluded.add(latest_camp.id)

    # 2. For non-weekday (category / manual) campaigns: exclude dead 0-sent runs or superseded failed retries
    for c in camps:
        if c.id in excluded:
            continue
        c_day = (c.batch_day or "").upper()
        if c_day in WEEKDAY_BATCH_SET:
            continue
        counts = stats_by_camp.get(c.id, {"submitted": 0, "delivered": 0, "failed": 0})
        c_sub = counts["submitted"]
        c_del = counts["delivered"]
        c_fail = counts["failed"]
        c_cat = (c.category_name or "").strip().lower()

        if c_fail <= 0:
            continue

        if c_sub == 0 and c_del == 0:
            if any(_is_newer(later, c) for later, _ in active_runs):
                excluded.add(c.id)
                continue

        if c_fail > c_sub:
            for later, _ in active_runs:
                if not _is_newer(later, c):
                    continue
                l_cat = (later.category_name or "").strip().lower()
                if (c_cat and l_cat == c_cat) or (not c_cat):
                    excluded.add(c.id)
                    break

    return excluded


def _get_latest_weekday_campaign_ids(db: Session) -> Set[int]:
    """
    Return the exact single latest non-cancelled campaign ID for each weekday (Mon–Sat),
    matching BatchService.get_batches_overview() 1-to-1 so Dashboard & Message Reports
    show the exact same Sent, Delivered, Read, and Failed (192) totals.
    """
    camps = (
        db.query(Campaign.id, Campaign.batch_day, Campaign.created_at)
        .filter(
            Campaign.batch_day.in_(WEEKDAY_BATCH_SET),
            Campaign.status != "CANCELLED",
        )
        .order_by(Campaign.created_at.desc(), Campaign.id.desc())
        .all()
    )
    latest_by_day: Dict[str, int] = {}
    for cid, bday, _ in camps:
        day = (bday or "").upper()
        if day in WEEKDAY_BATCH_SET and day not in latest_by_day:
            latest_by_day[day] = int(cid)
    return set(latest_by_day.values())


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
        cutoff_dt = datetime.datetime.fromtimestamp(cutoff_unix, tz=datetime.timezone.utc).replace(tzinfo=None)

        active_windows = (
            db.query(func.count(Conversation.id))
            .filter(
                or_(
                    (Conversation.last_incoming_meta_ts.isnot(None)) & (Conversation.last_incoming_meta_ts > cutoff_unix),
                    (Conversation.last_message_at.isnot(None)) & (Conversation.last_message_at > cutoff_dt),
                )
            )
            .scalar()
            or 0
        )
        total_conversations = db.query(func.count(Conversation.id)).scalar() or 0
        expired_windows = max(0, int(total_conversations) - int(active_windows))

        excluded_campaign_ids = _get_excluded_campaign_ids(db, include_superseded=False)
        latest_weekday_ids = _get_latest_weekday_campaign_ids(db)

        msg_status_query = db.query(WhatsAppMessage.status, func.count(WhatsAppMessage.id)).filter(
            WhatsAppMessage.status != "SKIPPED",
        )
        if latest_weekday_ids:
            msg_status_query = msg_status_query.filter(
                WhatsAppMessage.campaign_id.in_(latest_weekday_ids)
            )
        elif excluded_campaign_ids:
            msg_status_query = msg_status_query.filter(
                or_(
                    WhatsAppMessage.campaign_id.is_(None),
                    ~WhatsAppMessage.campaign_id.in_(excluded_campaign_ids),
                )
            )
        status_rows = msg_status_query.group_by(WhatsAppMessage.status).all()
        counts_by_status = {str(st or "").upper(): int(cnt or 0) for st, cnt in status_rows}

        awaiting_delivery_count = counts_by_status.get("SUBMITTED", 0) + counts_by_status.get("SENT", 0)
        delivered_only_count = counts_by_status.get("DELIVERED", 0)
        read_count = counts_by_status.get("READ", 0)
        failed_count = counts_by_status.get("FAILED", 0)

        all_time_failed_count = (
            db.query(func.count(WhatsAppMessage.id))
            .filter(WhatsAppMessage.status == "FAILED")
            .scalar()
            or 0
        )
        superseded_failed_count = max(0, int(all_time_failed_count) - int(failed_count))

        # Total Messages Sent = all messages accepted/sent to Meta (Sent + Delivered + Read)
        total_sent = awaiting_delivery_count + delivered_only_count + read_count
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
            "superseded_failed_messages": int(superseded_failed_count),
            "all_time_failed_messages": int(all_time_failed_count),
            "excluded_campaign_count": int(len(excluded_campaign_ids)),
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
        include_superseded: bool = False,
    ) -> Tuple[List[Dict[str, Any]], Dict[str, int], List[Dict[str, Any]]]:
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
            .filter(WhatsAppMessage.status != "SKIPPED")
            .order_by(func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at).desc(), WhatsAppMessage.id.desc())
        )

        if campaign_id is not None:
            query = query.filter(WhatsAppMessage.campaign_id == campaign_id)
        elif not include_superseded:
            latest_weekday_ids = _get_latest_weekday_campaign_ids(db)
            if latest_weekday_ids:
                query = query.filter(WhatsAppMessage.campaign_id.in_(latest_weekday_ids))
            else:
                excluded_ids = _get_excluded_campaign_ids(db, include_superseded=False)
                if excluded_ids:
                    query = query.filter(
                        or_(
                            WhatsAppMessage.campaign_id.is_(None),
                            ~WhatsAppMessage.campaign_id.in_(excluded_ids),
                        )
                    )

        if start_utc is not None:
            query = query.filter(func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at) >= start_utc)
        if end_utc is not None:
            query = query.filter(func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at) <= end_utc)

        all_rows = query.all()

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

        # Compute mutually exclusive tab counts and failure reason breakdown
        tab_counts = {"SENT": 0, "DELIVERED": 0, "READ": 0, "FAILED": 0, "ALL": len(pre_status_rows)}
        failure_reason_counts: Dict[str, int] = {}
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
                reason_label = (m.failure_reason or m.error_code or "Unknown delivery failure").strip()
                failure_reason_counts[reason_label] = failure_reason_counts.get(reason_label, 0) + 1

        failure_breakdown = [
            {"reason": k, "count": v}
            for k, v in sorted(failure_reason_counts.items(), key=lambda kv: (-kv[1], kv[0]))
        ]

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

        return serialized, tab_counts, failure_breakdown

    @staticmethod
    def get_message_reports(
        db: Session,
        status_tab: str = "ALL",
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        campaign_id: Optional[int] = None,
        category_id: Optional[int] = None,
        search: Optional[str] = None,
        include_superseded: bool = False,
        page: int = 1,
        page_size: int = 50,
    ) -> Dict[str, Any]:
        rows, tab_counts, failure_breakdown = ReportService._build_filtered_rows(
            db=db,
            status_tab=status_tab,
            date_from=date_from,
            date_to=date_to,
            campaign_id=campaign_id,
            category_id=category_id,
            search=search,
            include_superseded=include_superseded,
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
            "failure_breakdown": failure_breakdown,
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
        include_superseded: bool = False,
    ) -> Tuple[bytes, str]:
        tab_key = (status_tab or "ALL").strip().upper()
        rows, _, _ = ReportService._build_filtered_rows(
            db=db,
            status_tab=tab_key,
            date_from=date_from,
            date_to=date_to,
            campaign_id=campaign_id,
            category_id=category_id,
            search=search,
            include_superseded=include_superseded,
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

        ws.freeze_panes = "A2"
        last_row = max(1, len(rows) + 1)
        ws.auto_filter.ref = f"A1:J{last_row}"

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

    # ------------------------------------------------------------------
    # Message Credits & Private Super-Admin Margin Tracker
    # ------------------------------------------------------------------
    WALLET_SETTING_KEY = "wallet_credits_ledger"
    DEFAULT_CLIENT_RATE_INR = 1.50
    DEFAULT_META_COST_INR = 1.03

    @staticmethod
    def _load_wallet_ledger(db: Session) -> Dict[str, Any]:
        setting = db.query(SystemSetting).filter(
            SystemSetting.key == ReportService.WALLET_SETTING_KEY
        ).first()
        if not setting or not setting.value:
            return {
                "client_rate_per_msg": ReportService.DEFAULT_CLIENT_RATE_INR,
                "meta_cost_per_msg": ReportService.DEFAULT_META_COST_INR,
                "topups": [],
            }
        try:
            data = json.loads(setting.value)
            if not isinstance(data, dict):
                raise ValueError("Invalid ledger JSON")
        except Exception:
            data = {}
        return {
            "client_rate_per_msg": float(data.get("client_rate_per_msg") or ReportService.DEFAULT_CLIENT_RATE_INR),
            "meta_cost_per_msg": float(data.get("meta_cost_per_msg") or ReportService.DEFAULT_META_COST_INR),
            "topups": list(data.get("topups") or []),
        }

    @staticmethod
    def _save_wallet_ledger(db: Session, ledger: Dict[str, Any]) -> None:
        raw_val = json.dumps(ledger)
        setting = db.query(SystemSetting).filter(
            SystemSetting.key == ReportService.WALLET_SETTING_KEY
        ).first()
        if setting:
            setting.value = raw_val
            setting.updated_at = datetime.datetime.utcnow()
        else:
            db.add(SystemSetting(
                key=ReportService.WALLET_SETTING_KEY,
                value=raw_val,
                description="Client message credits ledger & pricing rates",
            ))

    @staticmethod
    def get_message_credits(db: Session, is_super_admin: bool = False) -> Dict[str, Any]:
        ledger = ReportService._load_wallet_ledger(db)
        client_rate = round(float(ledger["client_rate_per_msg"]), 4)
        meta_cost = round(float(ledger["meta_cost_per_msg"]), 4)
        topups: List[Dict[str, Any]] = ledger["topups"]

        # Count all lifetime billable delivered messages (DELIVERED + READ)
        messages_delivered_used = int(
            db.query(func.count(WhatsAppMessage.id))
            .filter(WhatsAppMessage.status.in_(["DELIVERED", "READ"]))
            .scalar()
            or 0
        )

        total_amount_paid_inr = round(sum(float(t.get("amount_inr", 0)) for t in topups), 2)
        total_messages_purchased = int(sum(int(t.get("messages_credited", 0)) for t in topups))
        raw_remaining = total_messages_purchased - messages_delivered_used
        remaining_messages = max(0, raw_remaining)
        remaining_value_inr = round(remaining_messages * client_rate, 2)
        used_percent = (
            min(100.0, round((messages_delivered_used / total_messages_purchased) * 100.0, 1))
            if total_messages_purchased > 0
            else 0.0
        )

        client_topups = [
            {
                "id": t.get("id"),
                "amount_inr": round(float(t.get("amount_inr", 0)), 2),
                "client_rate": round(float(t.get("client_rate", client_rate)), 2),
                "messages_credited": int(t.get("messages_credited", 0)),
                "note": t.get("note") or "",
                "created_at": t.get("created_at"),
            }
            for t in reversed(topups)
        ]

        result: Dict[str, Any] = {
            "client_rate_per_msg": client_rate,
            "total_amount_paid_inr": total_amount_paid_inr,
            "total_messages_purchased": total_messages_purchased,
            "messages_delivered_used": messages_delivered_used,
            "remaining_messages": remaining_messages,
            "raw_remaining_messages": raw_remaining,
            "remaining_value_inr": remaining_value_inr,
            "used_percent": used_percent,
            "low_balance": total_messages_purchased > 0 and remaining_messages <= 150,
            "topups": client_topups,
        }

        if is_super_admin:
            total_meta_load_inr = round(sum(float(t.get("meta_topup_inr", 0)) for t in topups), 2)
            total_profit_retained_inr = round(total_amount_paid_inr - total_meta_load_inr, 2)
            used_meta_cost_inr = round(messages_delivered_used * meta_cost, 2)
            remaining_meta_needed_inr = round(remaining_messages * meta_cost, 2)
            margin_per_msg = round(client_rate - meta_cost, 4)

            admin_topups = [
                {
                    "id": t.get("id"),
                    "amount_inr": round(float(t.get("amount_inr", 0)), 2),
                    "client_rate": round(float(t.get("client_rate", client_rate)), 2),
                    "meta_cost_rate": round(float(t.get("meta_cost_rate", meta_cost)), 2),
                    "messages_credited": int(t.get("messages_credited", 0)),
                    "meta_topup_inr": round(float(t.get("meta_topup_inr", 0)), 2),
                    "profit_inr": round(float(t.get("profit_inr", 0)), 2),
                    "note": t.get("note") or "",
                    "created_at": t.get("created_at"),
                    "created_by": t.get("created_by") or "Admin",
                }
                for t in reversed(topups)
            ]

            result.update({
                "meta_cost_per_msg": meta_cost,
                "margin_per_msg": margin_per_msg,
                "total_meta_load_inr": total_meta_load_inr,
                "total_profit_retained_inr": total_profit_retained_inr,
                "used_meta_cost_inr": used_meta_cost_inr,
                "remaining_meta_needed_inr": remaining_meta_needed_inr,
                "topups": admin_topups,
            })

        return result

    @staticmethod
    def add_credit_topup(
        db: Session,
        amount_inr: float,
        note: Optional[str],
        actor: User,
        client_rate_override: Optional[float] = None,
        meta_cost_override: Optional[float] = None,
    ) -> Dict[str, Any]:
        if amount_inr <= 0:
            raise ValueError("Top-up amount must be greater than ₹0.")
        ledger = ReportService._load_wallet_ledger(db)
        c_rate = float(client_rate_override) if (client_rate_override and client_rate_override > 0) else float(ledger["client_rate_per_msg"])
        m_rate = float(meta_cost_override) if (meta_cost_override and meta_cost_override > 0) else float(ledger["meta_cost_per_msg"])

        messages_credited = int(math.floor((amount_inr / c_rate) + 1e-9))
        meta_topup_inr = round(messages_credited * m_rate, 2)
        profit_inr = round(amount_inr - meta_topup_inr, 2)

        entry = {
            "id": f"topup_{int(time.time() * 1000)}",
            "amount_inr": round(float(amount_inr), 2),
            "client_rate": round(c_rate, 4),
            "meta_cost_rate": round(m_rate, 4),
            "messages_credited": messages_credited,
            "meta_topup_inr": meta_topup_inr,
            "profit_inr": profit_inr,
            "note": (note or "").strip()[:200],
            "created_at": datetime.datetime.utcnow().isoformat() + "Z",
            "created_by": actor.full_name or actor.email,
        }
        ledger["client_rate_per_msg"] = round(c_rate, 4)
        ledger["meta_cost_per_msg"] = round(m_rate, 4)
        ledger["topups"].append(entry)

        ReportService._save_wallet_ledger(db, ledger)
        db.add(AuditLog(
            user_id=actor.id,
            user_name=actor.full_name,
            action="ADD_MESSAGE_CREDIT_TOPUP",
            entity_type="SystemSetting",
            entity_id=entry["id"],
            details={
                "amount_inr": entry["amount_inr"],
                "messages_credited": messages_credited,
                "meta_topup_inr": meta_topup_inr,
                "profit_inr": profit_inr,
            },
        ))
        db.commit()
        return ReportService.get_message_credits(db, is_super_admin=True)

    @staticmethod
    def update_credit_rates(
        db: Session,
        client_rate_per_msg: float,
        meta_cost_per_msg: float,
        actor: User,
    ) -> Dict[str, Any]:
        if client_rate_per_msg <= 0 or meta_cost_per_msg <= 0:
            raise ValueError("Rates must be greater than ₹0.")
        ledger = ReportService._load_wallet_ledger(db)
        ledger["client_rate_per_msg"] = round(float(client_rate_per_msg), 4)
        ledger["meta_cost_per_msg"] = round(float(meta_cost_per_msg), 4)
        ReportService._save_wallet_ledger(db, ledger)
        db.add(AuditLog(
            user_id=actor.id,
            user_name=actor.full_name,
            action="UPDATE_MESSAGE_CREDIT_RATES",
            entity_type="SystemSetting",
            entity_id=ReportService.WALLET_SETTING_KEY,
            details={
                "client_rate_per_msg": ledger["client_rate_per_msg"],
                "meta_cost_per_msg": ledger["meta_cost_per_msg"],
            },
        ))
        db.commit()
        return ReportService.get_message_credits(db, is_super_admin=True)

    @staticmethod
    def delete_credit_topup(db: Session, topup_id: str, actor: User) -> Dict[str, Any]:
        ledger = ReportService._load_wallet_ledger(db)
        before_len = len(ledger["topups"])
        ledger["topups"] = [t for t in ledger["topups"] if t.get("id") != topup_id]
        if len(ledger["topups"]) == before_len:
            raise ValueError("Top-up entry not found.")
        ReportService._save_wallet_ledger(db, ledger)
        db.add(AuditLog(
            user_id=actor.id,
            user_name=actor.full_name,
            action="DELETE_MESSAGE_CREDIT_TOPUP",
            entity_type="SystemSetting",
            entity_id=topup_id,
        ))
        db.commit()
        return ReportService.get_message_credits(db, is_super_admin=True)