#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/var/www/balaji-traders"
DB_FILE="$APP_DIR/backend/balaji_traders.db"
BACKUP_DIR="$APP_DIR/backend/backups"
mkdir -p "$BACKUP_DIR"

if [ -f "$DB_FILE" ]; then
  STAMP=$(date +"%Y%m%d_%H%M%S")
  sqlite3 "$DB_FILE" ".backup '$BACKUP_DIR/balaji_traders_${STAMP}.db'"
  # Retain last 14 days of backups
  find "$BACKUP_DIR" -name "balaji_traders_*.db" -type f -mtime +14 -delete
fi
