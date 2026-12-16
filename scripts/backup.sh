#!/usr/bin/env bash
# Daily PostgreSQL + uploads backup. Run from cron, e.g.:  15 2 * * * /opt/app/scripts/backup.sh
# Requires DATABASE_URL in the environment (or backend/.env) and pg_dump installed.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f backend/.env ] && set -a && . <(grep -E '^(DATABASE_URL|UPLOAD_DIR)=' backend/.env) && set +a
OUT="${BACKUP_DIR:-./backups}"; mkdir -p "$OUT"; STAMP=$(date +%Y%m%d-%H%M%S)
pg_dump --format=custom --no-owner "$DATABASE_URL" > "$OUT/db-$STAMP.dump"
[ -d "${UPLOAD_DIR:-backend/uploads}" ] && tar czf "$OUT/uploads-$STAMP.tgz" -C "$(dirname "${UPLOAD_DIR:-backend/uploads}")" "$(basename "${UPLOAD_DIR:-backend/uploads}")" || true
find "$OUT" -type f -mtime +${KEEP_DAYS:-30} -delete
echo "Backup written to $OUT ($STAMP)"
# RESTORE:  createdb scholarship_restore && pg_restore --no-owner -d scholarship_restore db-YYYYMMDD-HHMMSS.dump
# Copy backups OFF the server (object storage / another machine) — a backup on the same disk is not a backup.
