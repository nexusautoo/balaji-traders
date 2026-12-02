import os
import sys
from pathlib import Path

# Always run relative to backend/ so SQLite path matches uvicorn startup
REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
os.chdir(BACKEND_DIR)
sys.path.insert(0, str(BACKEND_DIR))

from app.init_db import init_database
from app.database import SessionLocal
from app.services.batch_service import BatchService


def main():
    default_excel = Path(r"C:\Users\VISHRUTH\Desktop\balajidata.xlsx")
    file_path = Path(sys.argv[1]) if len(sys.argv) > 1 else default_excel

    if not file_path.is_file():
        print(f"[ERROR] File not found: {file_path}")
        sys.exit(1)

    init_database()
    db = SessionLocal()
    try:
        data = file_path.read_bytes()
        res = BatchService.import_customers_file(db, data, file_path.name)
        print("[SUCCESS] Customer import complete:")
        print(f"  File: {res['filename']}")
        print(f"  Newly imported: {res['imported_count']}")
        print(f"  Duplicates skipped: {res['skipped_duplicates']}")
        print(f"  Total customers in DB: {res['total_customers_in_db']}")

        overview = BatchService.get_batches_overview(db)
        print("\n[BATCH DISTRIBUTION]")
        for b in overview["batches"]:
            print(
                f"  Batch {b['batch_number']} ({b['batch_day']}): {b['total_customers']} customers "
                f"(Valid: {b['valid_customers']}, Invalid: {b['invalid_customers']}, Opted Out: {b['opted_out_customers']})"
            )
        if overview["unassigned_customers"] > 0:
            print(f"  Unassigned overflow (>900): {overview['unassigned_customers']}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
