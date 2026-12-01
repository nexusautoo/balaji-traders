import datetime
import os
import sqlite3
from pathlib import Path
from typing import Optional
from sqlalchemy import create_engine, event
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

# If SQLite, use connect_args check_same_thread=False and WAL mode for concurrency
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

    # Prune oldest backups beyond retention limit
    backups = sorted(target_dir.glob("balaji_traders_*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    for stale in backups[keep_last:]:
        try:
            stale.unlink()
        except OSError:
            pass

    return str(dest_path)
