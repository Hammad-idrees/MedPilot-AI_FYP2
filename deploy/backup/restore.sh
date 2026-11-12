#!/bin/sh
# Restores a dump made by backup-loop.sh into the database, replacing what is there.
#
#   docker compose --profile backup run --rm backup restore.sh /backups/medpilot-<stamp>.dump
#
# Stop the API first (docker compose stop backend) so nothing writes while the tables are rebuilt, then start it again.
# The dump only holds ciphertext for encrypted columns: the API needs the same DATA_ENCRYPTION_KEYS (or KMS-wrapped keys) as when the
# dump was made, or every encrypted field becomes unreadable.
set -eu

: "${PGPASSWORD:?PGPASSWORD must be set}"
export PGHOST="${PGHOST:-db}" PGUSER="${PGUSER:-postgres}" PGDATABASE="${PGDATABASE:-medpilot}"
FILE="${1:?usage: restore.sh /backups/medpilot-<stamp>.dump}"

[ -f "$FILE" ] || { echo "No such backup: $FILE" >&2; exit 1; }
pg_restore --list "$FILE" > /dev/null || { echo "$FILE is not a readable backup" >&2; exit 1; }

echo "Restoring $FILE into $PGDATABASE on $PGHOST ..."
pg_restore --clean --if-exists --no-owner --single-transaction --dbname="$PGDATABASE" "$FILE"
echo "Restore finished."
