import datetime
import re
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.integrations.whatsapp_provider import is_valid_phone, normalize_phone_number
from app.models.models import (
    AuditLog,
    Conversation,
    Customer,
    CustomerCategory,
    CustomerCategoryLink,
    SystemNotification,
    User,
    UserRole,
    WhatsAppMessage,
)


class DuplicateCategoryError(ValueError):
    pass


class DuplicatePhoneError(ValueError):
    def __init__(self, message: str, existing_customer_id: int, existing_customer_name: str):
        self.existing_customer_id = existing_customer_id
        self.existing_customer_name = existing_customer_name
        super().__init__(message)


def role_label_for_user(user: Optional[User]) -> str:
    if not user:
        return "system"
    return "balaji_owner" if user.role == UserRole.BUSINESS_OWNER else "nexus_admin"


def slugify_category(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (name or "").strip().lower()).strip("-") or "category"


def is_customer_opted_in(cust: Customer) -> bool:
    if cust.marketing_opt_in is False:
        return False
    if cust.opt_out:
        return False
    if cust.whatsapp_opt_in is False:
        return False
    return True


def serialize_customer(cust: Customer, categories_list: List[Dict[str, Any]]) -> Dict[str, Any]:
    norm_phone = cust.normalized_phone or normalize_phone_number(cust.mobile)
    opted_in = is_customer_opted_in(cust)
    return {
        "id": cust.id,
        "customer_code": cust.customer_code,
        "customer_name": cust.customer_name,
        "business_name": cust.business_name,
        "city": cust.city,
        "mobile": cust.mobile,
        "normalized_phone": norm_phone,
        "is_phone_valid": is_valid_phone(norm_phone),
        "notes": cust.notes,
        "marketing_opt_in": opted_in,
        "whatsapp_opt_in": bool(cust.whatsapp_opt_in),
        "opt_out": bool(cust.opt_out),
        "opt_in_source": cust.opt_in_source,
        "opt_in_timestamp": cust.opt_in_timestamp,
        "last_contact_at": cust.last_contact_at,
        "created_by_role": cust.created_by_role or "nexus_admin",
        "added_by_balaji": (cust.created_by_role == "balaji_owner"),
        "whatsapp_profile_name": cust.whatsapp_profile_name,
        "batch_day": cust.batch_day or "UNASSIGNED",
        "batch_position": cust.batch_position,
        "categories": categories_list,
        "category_ids": [c["id"] for c in categories_list],
        "created_at": cust.created_at,
        "updated_at": cust.updated_at,
    }


def _load_categories_for_customers(db: Session, customer_ids: List[int]) -> Dict[int, List[Dict[str, Any]]]:
    mapping: Dict[int, List[Dict[str, Any]]] = {cid: [] for cid in customer_ids}
    if not customer_ids:
        return mapping
    rows = (
        db.query(CustomerCategoryLink.customer_id, CustomerCategory)
        .join(CustomerCategory, CustomerCategoryLink.category_id == CustomerCategory.id)
        .filter(CustomerCategoryLink.customer_id.in_(customer_ids))
        .order_by(CustomerCategory.name.asc())
        .all()
    )
    for cid, cat in rows:
        mapping.setdefault(cid, []).append({
            "id": cat.id,
            "name": cat.name,
            "slug": cat.slug,
            "color": cat.color,
        })
    return mapping


class CategoryCustomerService:
    # --- CATEGORIES ---
    @staticmethod
    def list_categories(db: Session) -> Dict[str, Any]:
        cats = db.query(CustomerCategory).order_by(CustomerCategory.name.asc()).all()
        active_customers = (
            db.query(Customer)
            .filter(Customer.status != "DELETED")
            .all()
        )
        cust_by_id = {c.id: c for c in active_customers}

        links = db.query(CustomerCategoryLink).all()
        cat_customer_ids: Dict[int, set] = {cat.id: set() for cat in cats}
        categorized_customer_ids = set()

        for lk in links:
            if lk.customer_id in cust_by_id and lk.category_id in cat_customer_ids:
                cat_customer_ids[lk.category_id].add(lk.customer_id)
                categorized_customer_ids.add(lk.customer_id)

        items = []
        for cat in cats:
            cids = cat_customer_ids[cat.id]
            opted_in_count = sum(1 for cid in cids if is_customer_opted_in(cust_by_id[cid]))
            items.append({
                "id": cat.id,
                "name": cat.name,
                "slug": cat.slug,
                "description": cat.description,
                "color": cat.color or "blue",
                "is_default": bool(cat.is_default),
                "created_by_role": cat.created_by_role,
                "customer_count": len(cids),
                "opted_in_count": opted_in_count,
                "created_at": cat.created_at,
                "updated_at": cat.updated_at,
            })

        uncategorized_count = sum(1 for cid in cust_by_id if cid not in categorized_customer_ids)
        return {
            "categories": items,
            "total_categories": len(items),
            "uncategorized_count": uncategorized_count,
            "total_customers": len(cust_by_id),
        }

    @staticmethod
    def create_category(
        db: Session,
        name: str,
        description: Optional[str],
        color: Optional[str],
        user: User,
    ) -> Dict[str, Any]:
        clean_name = " ".join((name or "").strip().split())
        if not clean_name:
            raise ValueError("Category name cannot be empty.")
        slug = slugify_category(clean_name)

        existing = (
            db.query(CustomerCategory)
            .filter(
                or_(
                    func.lower(CustomerCategory.name) == clean_name.lower(),
                    CustomerCategory.slug == slug,
                )
            )
            .first()
        )
        if existing:
            raise DuplicateCategoryError(f"Category '{existing.name}' already exists.")

        cat = CustomerCategory(
            name=clean_name,
            slug=slug,
            description=(description or "").strip() or None,
            color=(color or "blue").strip()[:40],
            is_default=False,
            created_by_role=role_label_for_user(user),
        )
        db.add(cat)
        db.flush()
        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="CREATE_CATEGORY",
            entity_type="CustomerCategory",
            entity_id=str(cat.id),
            details={"name": cat.name, "by_role": role_label_for_user(user)},
        ))
        db.commit()
        db.refresh(cat)
        return {
            "id": cat.id,
            "name": cat.name,
            "slug": cat.slug,
            "description": cat.description,
            "color": cat.color,
            "is_default": bool(cat.is_default),
            "created_by_role": cat.created_by_role,
            "customer_count": 0,
            "opted_in_count": 0,
            "created_at": cat.created_at,
            "updated_at": cat.updated_at,
        }

    @staticmethod
    def update_category(
        db: Session,
        category_id: int,
        name: Optional[str],
        description: Optional[str],
        color: Optional[str],
        user: User,
    ) -> Dict[str, Any]:
        cat = db.query(CustomerCategory).filter(CustomerCategory.id == category_id).first()
        if not cat:
            raise ValueError("Category not found.")

        if name is not None:
            clean_name = " ".join(name.strip().split())
            if not clean_name:
                raise ValueError("Category name cannot be empty.")
            new_slug = slugify_category(clean_name)
            dup = (
                db.query(CustomerCategory)
                .filter(
                    CustomerCategory.id != category_id,
                    or_(
                        func.lower(CustomerCategory.name) == clean_name.lower(),
                        CustomerCategory.slug == new_slug,
                    ),
                )
                .first()
            )
            if dup:
                raise DuplicateCategoryError(f"Another category named '{dup.name}' already exists.")
            cat.name = clean_name
            cat.slug = new_slug

        if description is not None:
            cat.description = description.strip() or None
        if color is not None:
            cat.color = color.strip()[:40] or "blue"

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="UPDATE_CATEGORY",
            entity_type="CustomerCategory",
            entity_id=str(cat.id),
            details={"name": cat.name, "by_role": role_label_for_user(user)},
        ))
        db.commit()
        db.refresh(cat)

        overview = CategoryCustomerService.list_categories(db)
        matched = next((c for c in overview["categories"] if c["id"] == cat.id), None)
        return matched or {
            "id": cat.id,
            "name": cat.name,
            "slug": cat.slug,
            "description": cat.description,
            "color": cat.color,
            "is_default": bool(cat.is_default),
            "created_by_role": cat.created_by_role,
            "customer_count": 0,
            "opted_in_count": 0,
            "created_at": cat.created_at,
            "updated_at": cat.updated_at,
        }

    @staticmethod
    def delete_category(db: Session, category_id: int, user: User) -> Dict[str, Any]:
        cat = db.query(CustomerCategory).filter(CustomerCategory.id == category_id).first()
        if not cat:
            raise ValueError("Category not found.")

        unlinked = (
            db.query(CustomerCategoryLink)
            .filter(CustomerCategoryLink.category_id == category_id)
            .delete(synchronize_session=False)
        )
        cat_name = cat.name
        db.delete(cat)
        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="DELETE_CATEGORY",
            entity_type="CustomerCategory",
            entity_id=str(category_id),
            details={"name": cat_name, "unlinked_customers": unlinked},
        ))
        db.commit()
        return {
            "success": True,
            "message": f"Category '{cat_name}' deleted. All {unlinked} customer link(s) removed safely without deleting customers.",
        }

    # --- CUSTOMERS ---
    @staticmethod
    def list_customers(
        db: Session,
        search: Optional[str] = None,
        category_filter: Optional[str] = None,
        batch_day: Optional[str] = None,
        opt_in: Optional[str] = None,
        added_by_balaji: Optional[bool] = None,
        page: int = 1,
        page_size: int = 50,
    ) -> Dict[str, Any]:
        all_active = (
            db.query(Customer)
            .filter(Customer.status != "DELETED")
            .order_by(Customer.updated_at.desc(), Customer.id.desc())
            .all()
        )
        all_ids = [c.id for c in all_active]
        cat_map = _load_categories_for_customers(db, all_ids)

        uncategorized_count = sum(1 for c in all_active if len(cat_map.get(c.id, [])) == 0)
        balaji_added_count = sum(1 for c in all_active if c.created_by_role == "balaji_owner")
        opted_in_count = sum(1 for c in all_active if is_customer_opted_in(c))
        opted_out_count = len(all_active) - opted_in_count

        filtered = all_active

        if category_filter:
            cf = category_filter.strip().lower()
            if cf == "uncategorized":
                filtered = [c for c in filtered if len(cat_map.get(c.id, [])) == 0]
            elif cf.isdigit():
                cid_target = int(cf)
                filtered = [
                    c for c in filtered
                    if any(cat["id"] == cid_target for cat in cat_map.get(c.id, []))
                ]

        if batch_day:
            bd = batch_day.strip().upper()
            if bd == "UNASSIGNED":
                filtered = [c for c in filtered if (c.batch_day or "UNASSIGNED") == "UNASSIGNED"]
            else:
                filtered = [c for c in filtered if (c.batch_day or "").upper() == bd]

        if opt_in:
            oi = opt_in.strip().lower()
            if oi in ("true", "1", "yes", "opted_in"):
                filtered = [c for c in filtered if is_customer_opted_in(c)]
            elif oi in ("false", "0", "no", "opted_out"):
                filtered = [c for c in filtered if not is_customer_opted_in(c)]

        if added_by_balaji is True:
            filtered = [c for c in filtered if c.created_by_role == "balaji_owner"]

        if search and search.strip():
            q = search.strip().lower()
            q_digits = re.sub(r"[^\d]", "", q)
            use_phone_digits = len(q_digits) >= 4 or bool(re.fullmatch(r"[\d\s+\-()]+", q))
            filtered = [
                c for c in filtered
                if q in (c.customer_name or "").lower()
                or q in (c.business_name or "").lower()
                or q in (c.city or "").lower()
                or q in (c.notes or "").lower()
                or q in (c.mobile or "").lower()
                or q in (c.normalized_phone or "").lower()
                or (use_phone_digits and q_digits and q_digits in (c.normalized_phone or ""))
            ]

        total_filtered = len(filtered)
        safe_page_size = max(1, min(page_size, 500))
        total_pages = max(1, (total_filtered + safe_page_size - 1) // safe_page_size)
        safe_page = max(1, min(page, total_pages))
        start = (safe_page - 1) * safe_page_size
        page_rows = filtered[start:start + safe_page_size]

        items = [serialize_customer(c, cat_map.get(c.id, [])) for c in page_rows]
        return {
            "items": items,
            "total": total_filtered,
            "page": safe_page,
            "page_size": safe_page_size,
            "total_pages": total_pages,
            "summary": {
                "total_customers": len(all_active),
                "uncategorized_count": uncategorized_count,
                "balaji_added_count": balaji_added_count,
                "opted_in_count": opted_in_count,
                "opted_out_count": opted_out_count,
            },
        }

    @staticmethod
    def create_customer(
        db: Session,
        customer_name: str,
        mobile: str,
        user: User,
        business_name: Optional[str] = None,
        city: Optional[str] = None,
        notes: Optional[str] = None,
        category_ids: Optional[List[int]] = None,
        marketing_opt_in: bool = True,
        opt_in_source: Optional[str] = None,
    ) -> Dict[str, Any]:
        clean_name = " ".join((customer_name or "").strip().split())
        if not clean_name:
            raise ValueError("Customer name is required.")

        norm_phone = normalize_phone_number(mobile)
        if not is_valid_phone(norm_phone):
            raise ValueError(
                f"Invalid WhatsApp mobile number '{mobile}'. Enter a valid 10-digit Indian mobile number (normalized to 91XXXXXXXXXX)."
            )

        existing = (
            db.query(Customer)
            .filter(
                Customer.normalized_phone == norm_phone,
                Customer.status != "DELETED",
            )
            .first()
        )
        if existing:
            raise DuplicatePhoneError(
                f"A customer with WhatsApp number {norm_phone} already exists ({existing.customer_name}).",
                existing_customer_id=existing.id,
                existing_customer_name=existing.customer_name,
            )

        cat_ids = sorted({int(cid) for cid in (category_ids or [])})
        if cat_ids:
            valid_cats = db.query(CustomerCategory.id).filter(CustomerCategory.id.in_(cat_ids)).all()
            found_ids = {r[0] for r in valid_cats}
            missing = set(cat_ids) - found_ids
            if missing:
                raise ValueError(f"Unknown category id(s): {sorted(missing)}")

        role_lbl = role_label_for_user(user)
        now = datetime.datetime.utcnow()

        base_code = f"CUST_{norm_phone}"
        code = base_code
        suffix = 1
        while db.query(Customer.id).filter(Customer.customer_code == code).first():
            code = f"{base_code}_{suffix}"
            suffix += 1

        cust = Customer(
            customer_code=code,
            customer_name=clean_name,
            ledger_name=clean_name,
            business_name=(business_name or "").strip() or None,
            city=(city or "").strip() or None,
            mobile=norm_phone,
            normalized_phone=norm_phone,
            notes=(notes or "").strip() or None,
            whatsapp_opt_in=bool(marketing_opt_in),
            opt_out=not bool(marketing_opt_in),
            marketing_opt_in=bool(marketing_opt_in),
            opt_in_source=(opt_in_source or "").strip() or (
                "balaji_owner_portal" if role_lbl == "balaji_owner" else "nexus_admin_portal"
            ),
            opt_in_timestamp=now if marketing_opt_in else None,
            created_by_role=role_lbl,
            created_by_user_id=user.id,
            status="ACTIVE",
            batch_day="UNASSIGNED",
            batch_position=None,
        )
        db.add(cust)
        db.flush()

        for cid in cat_ids:
            db.add(CustomerCategoryLink(
                customer_id=cust.id,
                category_id=cid,
                assigned_by_role=role_lbl,
            ))

        # Link any existing WhatsApp conversation for this phone
        conv = db.query(Conversation).filter(Conversation.phone_number == norm_phone).first()
        if conv:
            conv.customer_id = cust.id
            conv.customer_name = cust.customer_name

        if role_lbl == "balaji_owner":
            cat_names = []
            if cat_ids:
                cat_names = [
                    c.name for c in db.query(CustomerCategory).filter(CustomerCategory.id.in_(cat_ids)).all()
                ]
            cat_str = ", ".join(cat_names) if cat_names else "Uncategorized"
            db.add(SystemNotification(
                recipient_role="SUPER_ADMIN",
                title=f"New Customer Added by Balaji: {cust.customer_name}",
                message=f"{cust.customer_name} ({norm_phone}) added under [{cat_str}] and is live for campaigns.",
                category="CUSTOMER_SYNC",
                is_read=False,
                link="/customers?added_by_balaji=true",
            ))

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="CREATE_CUSTOMER",
            entity_type="Customer",
            entity_id=str(cust.id),
            details={"phone": norm_phone, "created_by_role": role_lbl, "category_ids": cat_ids},
        ))
        db.commit()
        db.refresh(cust)

        cat_map = _load_categories_for_customers(db, [cust.id])
        return serialize_customer(cust, cat_map.get(cust.id, []))

    @staticmethod
    def update_customer(
        db: Session,
        customer_id: int,
        user: User,
        customer_name: Optional[str] = None,
        mobile: Optional[str] = None,
        business_name: Optional[str] = None,
        city: Optional[str] = None,
        notes: Optional[str] = None,
        category_ids: Optional[List[int]] = None,
        marketing_opt_in: Optional[bool] = None,
        opt_in_source: Optional[str] = None,
    ) -> Dict[str, Any]:
        cust = (
            db.query(Customer)
            .filter(Customer.id == customer_id, Customer.status != "DELETED")
            .first()
        )
        if not cust:
            raise ValueError("Customer not found.")

        role_lbl = role_label_for_user(user)
        now = datetime.datetime.utcnow()

        if customer_name is not None:
            clean_name = " ".join(customer_name.strip().split())
            if not clean_name:
                raise ValueError("Customer name cannot be empty.")
            cust.customer_name = clean_name

        if mobile is not None:
            norm_phone = normalize_phone_number(mobile)
            if not is_valid_phone(norm_phone):
                raise ValueError(f"Invalid WhatsApp mobile number '{mobile}'.")
            dup = (
                db.query(Customer)
                .filter(
                    Customer.id != customer_id,
                    Customer.normalized_phone == norm_phone,
                    Customer.status != "DELETED",
                )
                .first()
            )
            if dup:
                raise DuplicatePhoneError(
                    f"Another customer ({dup.customer_name}) already uses {norm_phone}.",
                    existing_customer_id=dup.id,
                    existing_customer_name=dup.customer_name,
                )
            cust.mobile = norm_phone
            cust.normalized_phone = norm_phone

        if business_name is not None:
            cust.business_name = business_name.strip() or None
        if city is not None:
            cust.city = city.strip() or None
        if notes is not None:
            cust.notes = notes.strip() or None

        if marketing_opt_in is not None:
            opt_val = bool(marketing_opt_in)
            cust.marketing_opt_in = opt_val
            cust.whatsapp_opt_in = opt_val
            cust.opt_out = not opt_val
            if opt_val:
                cust.opt_in_timestamp = now
                if opt_in_source:
                    cust.opt_in_source = opt_in_source.strip()
                elif not cust.opt_in_source:
                    cust.opt_in_source = f"{role_lbl}_portal"
            else:
                cust.opt_in_source = (opt_in_source or "").strip() or f"{role_lbl}_opt_out"

        if category_ids is not None:
            cat_ids = sorted({int(cid) for cid in category_ids})
            if cat_ids:
                valid_cats = db.query(CustomerCategory.id).filter(CustomerCategory.id.in_(cat_ids)).all()
                found_ids = {r[0] for r in valid_cats}
                missing = set(cat_ids) - found_ids
                if missing:
                    raise ValueError(f"Unknown category id(s): {sorted(missing)}")

            db.query(CustomerCategoryLink).filter(
                CustomerCategoryLink.customer_id == customer_id
            ).delete(synchronize_session=False)
            for cid in cat_ids:
                db.add(CustomerCategoryLink(
                    customer_id=customer_id,
                    category_id=cid,
                    assigned_by_role=role_lbl,
                ))

        cust.updated_at = now

        # Sync conversation display info if linked
        conv = db.query(Conversation).filter(
            or_(Conversation.customer_id == customer_id, Conversation.phone_number == cust.normalized_phone)
        ).first()
        if conv:
            conv.customer_id = cust.id
            conv.customer_name = cust.customer_name
            conv.phone_number = cust.normalized_phone

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="UPDATE_CUSTOMER",
            entity_type="Customer",
            entity_id=str(cust.id),
            details={"by_role": role_lbl, "category_ids": category_ids, "marketing_opt_in": marketing_opt_in},
        ))
        db.commit()
        db.refresh(cust)

        cat_map = _load_categories_for_customers(db, [cust.id])
        return serialize_customer(cust, cat_map.get(cust.id, []))

    @staticmethod
    def delete_customer(db: Session, customer_id: int, user: User) -> Dict[str, Any]:
        cust = db.query(Customer).filter(Customer.id == customer_id).first()
        if not cust:
            raise ValueError("Customer not found.")

        cname = cust.customer_name
        cphone = cust.normalized_phone

        # Preserve historical message report names cleanly before unlinking FK
        db.query(WhatsAppMessage).filter(WhatsAppMessage.customer_id == customer_id).update(
            {
                WhatsAppMessage.customer_name_snapshot: cname,
                WhatsAppMessage.customer_id: None,
            },
            synchronize_session=False,
        )
        db.query(Conversation).filter(Conversation.customer_id == customer_id).update(
            {Conversation.customer_id: None},
            synchronize_session=False,
        )
        db.query(CustomerCategoryLink).filter(CustomerCategoryLink.customer_id == customer_id).delete(
            synchronize_session=False
        )

        db.delete(cust)
        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="DELETE_CUSTOMER",
            entity_type="Customer",
            entity_id=str(customer_id),
            details={"customer_name": cname, "phone": cphone, "by_role": role_label_for_user(user)},
        ))
        db.commit()
        return {"success": True, "message": f"Customer '{cname}' deleted and excluded from future campaigns."}

    @staticmethod
    def bulk_assign_categories(
        db: Session,
        category_ids: List[int],
        mode: str,
        user: User,
        customer_ids: Optional[List[int]] = None,
        batch_day: Optional[str] = None,
        uncategorized_only: bool = False,
    ) -> Dict[str, Any]:
        clean_cat_ids = sorted({int(cid) for cid in category_ids})
        if not clean_cat_ids and mode != "replace":
            raise ValueError("Select at least one category to assign.")

        if clean_cat_ids:
            valid_cats = db.query(CustomerCategory.id).filter(CustomerCategory.id.in_(clean_cat_ids)).all()
            found_ids = {r[0] for r in valid_cats}
            missing = set(clean_cat_ids) - found_ids
            if missing:
                raise ValueError(f"Unknown category id(s): {sorted(missing)}")

        q = db.query(Customer).filter(Customer.status != "DELETED")
        if customer_ids:
            q = q.filter(Customer.id.in_(customer_ids))
        elif batch_day:
            q = q.filter(Customer.batch_day == batch_day.strip().upper())

        targets = q.all()
        if uncategorized_only:
            categorized_ids = {r[0] for r in db.query(CustomerCategoryLink.customer_id).distinct().all()}
            targets = [t for t in targets if t.id not in categorized_ids]

        if not targets:
            raise ValueError("No matching customers found for bulk category assignment.")

        target_ids = [t.id for t in targets]
        role_lbl = role_label_for_user(user)
        now = datetime.datetime.utcnow()

        if mode == "replace":
            db.query(CustomerCategoryLink).filter(
                CustomerCategoryLink.customer_id.in_(target_ids)
            ).delete(synchronize_session=False)
            existing_pairs = set()
        else:
            existing_pairs = {
                (r[0], r[1])
                for r in db.query(CustomerCategoryLink.customer_id, CustomerCategoryLink.category_id)
                .filter(CustomerCategoryLink.customer_id.in_(target_ids))
                .all()
            }

        added = 0
        for t in targets:
            t.updated_at = now
            for cid in clean_cat_ids:
                if (t.id, cid) not in existing_pairs:
                    db.add(CustomerCategoryLink(
                        customer_id=t.id,
                        category_id=cid,
                        assigned_by_role=role_lbl,
                    ))
                    existing_pairs.add((t.id, cid))
                    added += 1

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="BULK_ASSIGN_CATEGORIES",
            entity_type="Customer",
            details={
                "target_count": len(target_ids),
                "category_ids": clean_cat_ids,
                "mode": mode,
                "added_links": added,
                "by_role": role_lbl,
            },
        ))
        db.commit()
        return {
            "success": True,
            "updated_customers": len(target_ids),
            "added_links": added,
            "message": f"Updated categories for {len(target_ids)} customer(s).",
        }
