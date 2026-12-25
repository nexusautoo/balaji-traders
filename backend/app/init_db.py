import re
from app.config import settings
from app.database import engine, Base, SessionLocal, ensure_schema_migrations
from app.models.models import (
    User, UserRole, MessageTemplate, SystemSetting, Customer, CustomerCategory, BATCH_DAYS, BATCH_SIZE
)
from app.security.auth import get_password_hash
from app.integrations.whatsapp_provider import normalize_phone_number


DEFAULT_CUSTOMER_CATEGORIES = [
    ("Digital Color Paper", "blue", "Buyers of digital color photographic papers"),
    ("Fujifilm Processing Chemicals", "emerald", "Customers ordering Fujifilm minilab & processing chemicals"),
    ("Photographic Paper", "indigo", "General photographic paper buyers"),
    ("Printing Materials", "violet", "Printing supplies and consumables buyers"),
    ("Printing Chemicals", "amber", "Offset & commercial printing chemical buyers"),
    ("Regular Customers", "teal", "Repeat regular accounts"),
    ("Wholesale Customers", "sky", "High-volume B2B wholesale buyers"),
    ("Other Products", "slate", "Other trading merchandise buyers"),
]


def _slugify_category(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (name or "").strip().lower()).strip("-") or "category"


def seed_default_categories(db):
    """
    Idempotently seed the 8 default Balaji Traders categories on first upgrade
    without overwriting subsequent user edits or deletions.
    """
    already_seeded = db.query(SystemSetting).filter(
        SystemSetting.key == "default_categories_seeded_v1"
    ).first()
    if already_seeded:
        return

    existing_cats = db.query(CustomerCategory).all()
    existing_slugs = {c.slug for c in existing_cats}
    existing_names = {c.name.strip().lower() for c in existing_cats}

    for name, color, desc in DEFAULT_CUSTOMER_CATEGORIES:
        slug = _slugify_category(name)
        if slug in existing_slugs or name.strip().lower() in existing_names:
            continue
        db.add(CustomerCategory(
            name=name,
            slug=slug,
            description=desc,
            color=color,
            is_default=True,
            created_by_role="system",
        ))
        existing_slugs.add(slug)
        existing_names.add(name.strip().lower())

    db.add(SystemSetting(
        key="default_categories_seeded_v1",
        value="true",
        description="Flag indicating default Balaji Traders customer categories were seeded",
    ))
    db.commit()


def reconcile_customer_batches(db):
    """
    Preserve all existing customer records without deleting or duplicating them.
    1. Re-normalize `normalized_phone` from `mobile` using the first-number rule
       (fixes Excel float '.0' issues or multi-number strings while preserving `mobile`).
    2. Divide existing customers deterministically into 6 batches of 150 each:
       MONDAY (1-150), TUESDAY (151-300), WEDNESDAY (301-450),
       THURSDAY (451-600), FRIDAY (601-750), SATURDAY (751-900).
       Any overflow records (> 900) remain preserved with batch_day='UNASSIGNED'.
    """
    customers = db.query(Customer).order_by(Customer.id.asc()).all()
    if not customers:
        return {"total": 0, "assigned": 0}

    # Normalize phones safely while preserving original customer.mobile
    for cust in customers:
        new_norm = normalize_phone_number(cust.mobile)
        if new_norm and cust.normalized_phone != new_norm:
            cust.normalized_phone = new_norm

    # Count current occupancy per day for customers that ALREADY have a valid batch_day
    day_counts = {day: 0 for day in BATCH_DAYS}
    unassigned = []
    for cust in customers:
        if cust.batch_day in day_counts:
            day_counts[cust.batch_day] += 1
        elif cust.batch_day == "UNASSIGNED":
            pass
        else:
            unassigned.append(cust)

    assigned_now = 0
    if unassigned:
        day_idx = 0
        for cust in unassigned:
            while day_idx < len(BATCH_DAYS) and day_counts[BATCH_DAYS[day_idx]] >= BATCH_SIZE:
                day_idx += 1
            if day_idx < len(BATCH_DAYS):
                day = BATCH_DAYS[day_idx]
                day_counts[day] += 1
                cust.batch_day = day
                cust.batch_position = day_counts[day]
                assigned_now += 1
            else:
                cust.batch_day = "UNASSIGNED"
                cust.batch_position = cust.id

    db.commit()
    return {"total": len(customers), "assigned": assigned_now}


def init_database():
    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations(engine)

    db = SessionLocal()
    try:
        # 1. Preserve/Seed Super Admin (nexus_admin)
        admin_user = db.query(User).filter(User.username == "nexus_admin").first()
        if not admin_user:
            admin_user = User(
                username="nexus_admin",
                email="admin@nexussolutions.tech",
                full_name="P. Vishruth (Nexus Solutions)",
                hashed_password=get_password_hash(settings.ADMIN_DEFAULT_PASSWORD),
                role=UserRole.SUPER_ADMIN,
                is_active=True
            )
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)
            print("[INFO] Created Super Admin: nexus_admin")

        # 2. Preserve/Seed Business Owner (balaji_owner)
        owner_user = db.query(User).filter(User.username == "balaji_owner").first()
        if not owner_user:
            owner_user = User(
                username="balaji_owner",
                email="mukesh@balajitraders.com",
                full_name="Mukesh Kanodia (Balaji Traders)",
                hashed_password=get_password_hash(settings.OWNER_DEFAULT_PASSWORD),
                role=UserRole.BUSINESS_OWNER,
                is_active=True
            )
            db.add(owner_user)
            db.commit()
            db.refresh(owner_user)
            print("[INFO] Created Business Owner: balaji_owner")

        # 3. Seed Marketing Templates for Manual Promotional Campaigns (Text & Image)
        promo_text = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == "balaji_promo_text"
        ).first()
        if not promo_text:
            db.add(MessageTemplate(
                template_name="balaji_promo_text",
                meta_template_id=None,
                category="MARKETING",
                language="en",
                header_type="NONE",
                header_text=None,
                body_text=(
                    "Hello {{1}},\n\n"
                    "{{2}}\n\n"
                    "Regards,\nBALAJI TRADERS"
                ),
                footer_text="Reply STOP to unsubscribe",
                variables=["customer_name", "message_text"],
                approval_status="PENDING",  # Must be approved in Meta WhatsApp Manager for live Meta mode
                is_active=True
            ))

        promo_image = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == "balaji_promo_image"
        ).first()
        if not promo_image:
            db.add(MessageTemplate(
                template_name="balaji_promo_image",
                meta_template_id=None,
                category="MARKETING",
                language="en",
                header_type="IMAGE",
                header_text="Promotional Image Header",
                body_text=(
                    "Hello {{1}},\n\n"
                    "{{2}}\n\n"
                    "Regards,\nBALAJI TRADERS"
                ),
                footer_text="Reply STOP to unsubscribe",
                variables=["customer_name", "message_text"],
                approval_status="PENDING",  # Must be approved in Meta WhatsApp Manager for live Meta mode
                is_active=True
            ))

        # 4. Seed non-secret Business Defaults & Clean Legacy Mock Placeholders
        # Keep whatsapp_provider / phone_number_id / waba_id driven cleanly by env unless explicitly saved with real values
        defaults = {
            "promo_text_template_name": "balaji_promo_text",
            "promo_image_template_name": "balaji_promo_image",
            "promo_template_language": "en",
            "client_name": "Balaji Traders",
            "client_owner": "Mukesh Kanodia",
            "vendor_name": "Nexus Solutions",
            "vendor_contact": "P. Vishruth",
        }
        for k, v in defaults.items():
            if not db.query(SystemSetting).filter(SystemSetting.key == k).first():
                db.add(SystemSetting(key=k, value=v, description=f"Configuration for {k}"))

        # If legacy DB still holds placeholder values while real Render/.env vars are set, clear placeholders so env wins cleanly
        for pkey, placeholders in (
            ("whatsapp_phone_number_id", {"mock_phone_number_id", "109876543210123", "your_meta_phone_number_id_here"}),
            ("whatsapp_business_account_id", {"mock_waba_id", "987654321098765", "your_whatsapp_business_account_id_here"}),
        ):
            row = db.query(SystemSetting).filter(SystemSetting.key == pkey).first()
            if row and (row.value or "").strip() in placeholders:
                db.delete(row)

        if (settings.WHATSAPP_PROVIDER or "").strip().lower() == "meta":
            prov_row = db.query(SystemSetting).filter(SystemSetting.key == "whatsapp_provider").first()
            if prov_row and (prov_row.value or "").strip().lower() == "mock":
                prov_row.value = "meta"

        # Deactivate legacy mock templates from older releases without breaking foreign keys
        legacy_mock_tmpls = db.query(MessageTemplate).filter(
            MessageTemplate.template_name.like("meta_tmpl_%")
        ).all()
        for legacy in legacy_mock_tmpls:
            legacy.is_active = False

        db.commit()

        # 5. Reconcile existing customers into 6 weekday batches of 150 without data loss
        batch_stats = reconcile_customer_batches(db)
        if batch_stats["total"] > 0:
            print(f"[INFO] Customers reconciled into weekday batches: {batch_stats}")

        # 6. Idempotently seed default Balaji Traders customer categories
        seed_default_categories(db)

        print("[INFO] Database initialization completed (Manual Campaign Mode).")
    except Exception as e:
        db.rollback()
        print(f"[ERROR] Error initializing database: {e}")
        raise e
    finally:
        db.close()


if __name__ == "__main__":
    init_database()
