# Backup and recovery

Project report NFR2: *automatic backup and recovery mechanisms to prevent data loss.*

## What it does

`docker compose --profile backup up -d backup` starts a small container that, every `BACKUP_INTERVAL_HOURS` (default 24), writes a
compressed `pg_dump` of the whole database to the `db-backups` volume as `medpilot-<UTC timestamp>.dump`, checks that the archive
reads back (`pg_restore --list`), and keeps the newest `BACKUP_KEEP` (default 7). A dump that fails the check is deleted and
`BACKUP FAILED` is logged to stderr (`docker compose logs backup`), so a bad file is never mistaken for a backup. The first backup is taken
when the container starts.

Take one on demand: `docker compose --profile backup run --rm -e BACKUP_ONCE=1 backup`

## Restoring

```bash
docker compose stop backend                                                    # nothing may write while the tables are rebuilt
docker compose --profile backup run --rm backup ls -1 /backups                 # pick a file
docker compose --profile backup run --rm backup restore.sh /backups/medpilot-<stamp>.dump
docker compose start backend
```

`restore.sh` refuses a missing or unreadable file before it touches the database, and restores in one transaction, so a failure leaves the
database as it was. (On Windows Git Bash put `MSYS_NO_PATHCONV=1` in front, or the `/backups/...` path is rewritten.)

## Read this before relying on it

- **The encryption keys are not in the dump.** Encrypted columns are stored as ciphertext, so a restore is only useful together with the same
  `DATA_ENCRYPTION_KEYS` / `BLIND_INDEX_KEY` (or the same KMS-wrapped keys and KMS key). Back those up separately from the database.
- **A dump is patient data.** It is only as sensitive as the database, which has plain `dateOfBirth`, vitals and lab values. Keep the volume
  off shared disks and copy dumps to storage that is not on the same machine; a backup on the same disk does not survive the disk.
- The uploaded OCR files (`backend/uploads/lab-reports/`) are not in the dump; back that folder up too.
- **Tested** by taking a backup, truncating `Patient` (cascading to everything below it), restoring, and reading the patients back through the API
  with their names decrypted. A restore into an empty database or a different server was not tried.
- This is a nightly dump, not point-in-time recovery: you can lose up to `BACKUP_INTERVAL_HOURS` of work. Continuous archiving (WAL) would be the next step.
