#!/bin/sh
# POSIX sh script (compatible with postgres:16-alpine /bin/sh)
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
INTERVAL_SECONDS="${BACKUP_INTERVAL_SECONDS:-86400}"

run_single_backup() {
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"

  TS="$(date -u +%Y%m%dT%H%M%SZ)"
  FINAL_FILE="${BACKUP_DIR}/booking_${TS}.dump"
  TMP_FILE="${FINAL_FILE}.tmp"

  rm -f "$TMP_FILE"

  if [ -n "${DATABASE_URL:-}" ]; then
    pg_dump -Fc --no-owner --no-acl -d "$DATABASE_URL" -f "$TMP_FILE"
  else
    pg_dump -Fc --no-owner --no-acl -f "$TMP_FILE"
  fi

  if [ ! -s "$TMP_FILE" ]; then
    rm -f "$TMP_FILE"
    echo "{\"scope\":\"backup\",\"ok\":false,\"error\":\"Empty dump file\"}" >&2
    return 1
  fi

  # Verify archive table-of-contents integrity before rotating old backups
  if ! pg_restore --list "$TMP_FILE" >/dev/null 2>&1; then
    rm -f "$TMP_FILE"
    echo "{\"scope\":\"backup\",\"ok\":false,\"error\":\"Corrupted pg_dump archive\"}" >&2
    return 1
  fi

  chmod 600 "$TMP_FILE"
  mv "$TMP_FILE" "$FINAL_FILE"

  # Prune archives older than KEEP_DAYS only after a verified new backup exists
  find "$BACKUP_DIR" -maxdepth 1 -type f -name 'booking_*.dump' -mtime +"$KEEP_DAYS" -delete

  SIZE_BYTES="$(wc -c < "$FINAL_FILE" | tr -d ' ')"
  echo "{\"scope\":\"backup\",\"ok\":true,\"file\":\"${FINAL_FILE}\",\"sizeBytes\":${SIZE_BYTES},\"keepDays\":${KEEP_DAYS}}"
}

if [ "${1:-}" = "--loop" ]; then
  trap 'exit 0' INT TERM
  while true; do
    run_single_backup || true
    sleep "$INTERVAL_SECONDS" &
    wait $!
  done
else
  run_single_backup
fi
