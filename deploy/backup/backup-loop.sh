#!/bin/sh
# Automatic database backup (project report NFR2). Every BACKUP_INTERVAL_HOURS it writes a compressed dump of the whole
# database to /backups, checks that the archive can be read back, and keeps the newest BACKUP_KEEP of them.
#
# A dump holds the encrypted columns as ciphertext, so it is only as sensitive as the database, but it is still patient data:
# keep the volume off shared disks, and keep the encryption keys somewhere else (a dump is useless without them, and so is the
# database). Restore with restore.sh.
set -eu

: "${PGPASSWORD:?PGPASSWORD must be set}"
export PGHOST="${PGHOST:-db}" PGUSER="${PGUSER:-postgres}" PGDATABASE="${PGDATABASE:-medpilot}"
INTERVAL_HOURS="${BACKUP_INTERVAL_HOURS:-24}"
KEEP="${BACKUP_KEEP:-7}"
DIR="${BACKUP_DIR:-/backups}"

case "$INTERVAL_HOURS$KEEP" in *[!0-9]*) echo "BACKUP_INTERVAL_HOURS and BACKUP_KEEP must be whole numbers" >&2; exit 2 ;; esac
[ "$KEEP" -ge 1 ] || { echo "BACKUP_KEEP must be at least 1" >&2; exit 2; }

backup_once() {
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  target="$DIR/medpilot-$stamp.dump"
  # written under a temporary name, so a half-written or unreadable file is never mistaken for a backup
  if pg_dump --format=custom --no-owner --file="$target.partial" && pg_restore --list "$target.partial" > /dev/null; then
    mv "$target.partial" "$target"
    echo "backup ok: $target ($(wc -c < "$target") bytes)"
  else
    rm -f "$target.partial"
    echo "BACKUP FAILED at $stamp" >&2
    return 1
  fi
  # keep the newest $KEEP, delete the rest
  ls -1t "$DIR"/medpilot-*.dump 2> /dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old" && echo "removed old backup: $old"; done
}

while true; do
  backup_once || true
  [ "${BACKUP_ONCE:-0}" = "1" ] && exit 0
  sleep "$((INTERVAL_HOURS * 3600))"
done
