import datetime
import sqlite3
from pathlib import Path
from typing import Optional
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

connect_args = {}
is_sqlite = settings.DATABASE_URL.startswith("sqlite")
if is_sqlite:
    connect_args = {"check_same_thread": False, "timeout": 15}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=True
)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_schema_migrations(target_engine=None):
    """
    Safely add new columns to existing PostgreSQL or SQLite tables without deleting
    or altering any existing customer, user, or campaign records.
    """
    eng = target_engine or engine
    inspector = inspect(eng)
    existing_tables = set(inspector.get_table_names())

    alter_specs = {
        "users": [
            ("token_version", "INTEGER DEFAULT 1"),
        ],
        "customers": [
            ("batch_day", "VARCHAR(20)"),
            ("batch_position", "INTEGER"),
            ("business_name", "VARCHAR(255)"),
            ("city", "VARCHAR(120)"),
            ("notes", "TEXT"),
            ("marketing_opt_in", "BOOLEAN DEFAULT TRUE"),
            ("opt_in_source", "VARCHAR(100)"),
            ("opt_in_timestamp", "TIMESTAMP"),
            ("last_contact_at", "TIMESTAMP"),
            ("created_by_role", "VARCHAR(50)"),
            ("created_by_user_id", "INTEGER"),
            ("whatsapp_profile_name", "VARCHAR(255)"),
        ],
        "message_templates": [
            ("header_type", "VARCHAR(20) DEFAULT 'NONE'"),
            ("components_json", "JSON"),
        ],
        "campaigns": [
            ("batch_day", "VARCHAR(20)"),
            ("message_text", "TEXT"),
            ("template_name", "VARCHAR(100)"),
            ("media_id", "INTEGER"),
            ("image_filename", "VARCHAR(255)"),
            ("image_mime_type", "VARCHAR(100)"),
            ("meta_media_id", "VARCHAR(100)"),
            ("week_key", "VARCHAR(20)"),
            ("idempotency_key", "VARCHAR(64)"),
            ("targeting_mode", "VARCHAR(30) DEFAULT 'BATCH'"),
            ("category_ids", "JSON"),
            ("category_name", "VARCHAR(255)"),
            ("template_params", "JSON"),
            ("excluded_count", "INTEGER DEFAULT 0"),
            ("submitted_count", "INTEGER DEFAULT 0"),
            ("read_count", "INTEGER DEFAULT 0"),
            ("pending_count", "INTEGER DEFAULT 0"),
            ("error_summary", "TEXT"),
            ("started_at", "TIMESTAMP"),
            ("worker_heartbeat_at", "TIMESTAMP"),
            ("completed_at", "TIMESTAMP"),
        ],
        "whatsapp_messages": [
            ("batch_day", "VARCHAR(20)"),
            ("conversation_id", "INTEGER"),
            ("category_name", "VARCHAR(255)"),
            ("customer_name_snapshot", "VARCHAR(255)"),
            ("meta_media_id", "VARCHAR(100)"),
            ("error_code", "VARCHAR(50)"),
            ("api_response_raw", "TEXT"),
            ("last_retry_at", "TIMESTAMP"),
            ("read_at", "TIMESTAMP"),
            ("failed_at", "TIMESTAMP"),
            ("sent_by_user_id", "INTEGER"),
        ],
    }

    with eng.begin() as conn:
        is_pg = eng.dialect.name == "postgresql"
        for table_name, columns in alter_specs.items():
            if table_name not in existing_tables:
                continue
            existing_cols = {col["name"] for col in inspector.get_columns(table_name)}
            for col_name, col_type in columns:
                if col_name not in existing_cols:
                    if is_pg:
                        conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN IF NOT EXISTS {col_name} {col_type}"))
                    else:
                        conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_type}"))

        if "customers" in existing_tables:
            # Backfill existing active customer records cleanly with marketing_opt_in=true & opt_in_source='existing_portal_import'
            conn.execute(text(
                "UPDATE customers SET "
                "marketing_opt_in = CASE WHEN COALESCE(opt_out, FALSE) = TRUE OR COALESCE(whatsapp_opt_in, TRUE) = FALSE THEN FALSE ELSE TRUE END, "
                "opt_in_source = COALESCE(opt_in_source, 'existing_portal_import'), "
                "opt_in_timestamp = COALESCE(opt_in_timestamp, created_at, CURRENT_TIMESTAMP), "
                "created_by_role = COALESCE(created_by_role, 'nexus_admin') "
                "WHERE opt_in_source IS NULL OR marketing_opt_in IS NULL OR created_by_role IS NULL"
            ))

        if "campaigns" in existing_tables:
            try:
                conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_campaigns_idempotency_key ON campaigns(idempotency_key)"))
            except Exception:
                pass

        if "whatsapp_messages" in existing_tables:
            try:
                conn.execute(text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_campaign_phone_active "
                    "ON whatsapp_messages(campaign_id, phone_number) WHERE status != 'SKIPPED'"
                ))
            except Exception:
                pass
            try:
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_whatsapp_messages_conversation_id ON whatsapp_messages(conversation_id)"))
            except Exception:
                pass

        # On PostgreSQL, make campaigns.template_id nullable if legacy schema had NOT NULL
        if is_pg and "campaigns" in existing_tables:
            try:
                conn.execute(text("ALTER TABLE campaigns ALTER COLUMN template_id DROP NOT NULL"))
            except Exception:
                pass

        # On PostgreSQL, allow test / inbox messages without a CRM customer and widen wamid columns
        if is_pg and "whatsapp_messages" in existing_tables:
            conn.execute(text(
                "ALTER TABLE whatsapp_messages "
                "ALTER COLUMN customer_id DROP NOT NULL"
            ))
            try:
                conn.execute(text("ALTER TABLE whatsapp_messages ALTER COLUMN whatsapp_message_id TYPE VARCHAR(255)"))
            except Exception:
                pass

        if is_pg and "inbox_messages" in existing_tables:
            for col_widen in ("wamid", "media_id", "media_mime_type"):
                try:
                    conn.execute(text(f"ALTER TABLE inbox_messages ALTER COLUMN {col_widen} TYPE VARCHAR(255)"))
                except Exception:
                    pass


def backup_sqlite_database(backup_dir: Optional[str] = None, keep_last: int = 14) -> Optional[str]:
    """Create a WAL-safe online backup of the SQLite database without external CLI tools."""
    if not is_sqlite:
        return None
    db_path_str = engine.url.database
    if not db_path_str or db_path_str == ":memory:":
        return None
    src_path = Path(db_path_str).resolve()
    if not src_path.is_file():
        return None

    target_dir = Path(backup_dir or settings.BACKUP_DIR)
    target_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    dest_path = target_dir / f"balaji_traders_{stamp}.db"

    with sqlite3.connect(str(src_path)) as src_conn:
        with sqlite3.connect(str(dest_path)) as dst_conn:
            src_conn.backup(dst_conn)

    backups = sorted(target_dir.glob("balaji_traders_*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    for stale in backups[keep_last:]:
        try:
            stale.unlink()
        except OSError:
            pass

    return str(dest_path)
