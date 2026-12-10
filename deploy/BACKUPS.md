# Backups

`deploy/backup.sh` dumps the PostgreSQL database of the compose `db` service
(`pg_dump` → gzip), optionally archives `backend/media`, and keeps the newest
14 backups of each kind (`KEEP`). Files go to `<repo>/backups/` (git-ignored):

    backups/db-20261204-030000.sql.gz
    backups/media-20261204-030000.tar.gz

It uses the production compose invocation by default
(`-p logivo --env-file backend/.env -f docker-compose.yml -f deploy/docker-compose.proxy.yml`);
override with `COMPOSE_PROJECT`, `COMPOSE_FILES`, `ENV_FILE`, `BACKUP_DIR`, `KEEP`, `BACKUP_MEDIA`.

## Cron (server)

```cron
# Every night at 03:15: database + media, keep 14
15 3 * * * cd /opt/logivo && BACKUP_MEDIA=1 bash deploy/backup.sh >> /var/log/logivo-backup.log 2>&1
```

Run once by hand first (`bash deploy/backup.sh`) and check the file appears.
Copy `backups/` off the server regularly (rsync/rclone to another host or object storage):
a backup that lives only on the same disk is not a backup.

## Restore

Dumps are made with `--clean --if-exists --no-owner`, so they can be loaded into the
existing database. Stop writers first so nothing changes mid-restore:

```bash
cd /opt/logivo
C="docker compose -p logivo --env-file backend/.env -f docker-compose.yml -f deploy/docker-compose.proxy.yml"
$C stop web celery celery-beat
gunzip -c backups/db-20261204-030000.sql.gz \
  | $C exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
$C start web celery celery-beat
```

Media:

```bash
tar -xzf backups/media-20261204-030000.tar.gz -C backend   # restores backend/media
```

Test a restore into a scratch database every few months
(`createdb -U "$POSTGRES_USER" restore_test` inside the `db` container, then load with `-d restore_test`).
