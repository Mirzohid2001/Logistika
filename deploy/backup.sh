#!/usr/bin/env bash
# Logivo backup: gzipped pg_dump of the compose `db` service (+ optional media tar).
# Keeps the newest $KEEP backups of each kind. See deploy/BACKUPS.md.
#
# Usage (from anywhere):
#   deploy/backup.sh                 # database only
#   BACKUP_MEDIA=1 deploy/backup.sh  # database + backend/media
#
# Environment overrides:
#   BACKUP_DIR      target directory            (default: <repo>/backups)
#   KEEP            backups to keep per kind    (default: 14)
#   BACKUP_MEDIA    1 = also archive backend/media (default: 0)
#   COMPOSE_PROJECT compose project name        (default: logivo)
#   COMPOSE_FILES   space separated -f files    (default: docker-compose.yml deploy/docker-compose.proxy.yml)
#   ENV_FILE        compose --env-file          (default: backend/.env)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

BACKUP_DIR="${BACKUP_DIR:-$REPO_ROOT/backups}"
KEEP="${KEEP:-14}"
BACKUP_MEDIA="${BACKUP_MEDIA:-0}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-logivo}"
COMPOSE_FILES="${COMPOSE_FILES:-docker-compose.yml deploy/docker-compose.proxy.yml}"
ENV_FILE="${ENV_FILE:-backend/.env}"
STAMP="$(date +%Y%m%d-%H%M%S)"

compose_args=(-p "$COMPOSE_PROJECT")
[ -f "$ENV_FILE" ] && compose_args+=(--env-file "$ENV_FILE")
for f in $COMPOSE_FILES; do
  [ -f "$f" ] && compose_args+=(-f "$f")
done

log() { echo "[$(date '+%F %T')] $*"; }

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true
umask 077

# --- database -------------------------------------------------------------
db_file="$BACKUP_DIR/db-$STAMP.sql.gz"
tmp_file="$db_file.partial"
log "Dumping database to $db_file"
# Credentials come from the db container's own POSTGRES_* environment.
docker compose "${compose_args[@]}" exec -T db sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --clean --if-exists' \
  | gzip -9 > "$tmp_file"
# Fail loudly on an empty/broken dump instead of rotating good backups away.
if ! gzip -t "$tmp_file" || [ "$(gzip -dc "$tmp_file" | head -c 1024 | wc -c)" -lt 100 ]; then
  rm -f "$tmp_file"
  log "ERROR: database dump is empty or corrupt" >&2
  exit 1
fi
mv "$tmp_file" "$db_file"
log "Database dump OK ($(du -h "$db_file" | cut -f1))"

# --- media (optional) -----------------------------------------------------
if [ "$BACKUP_MEDIA" = "1" ] && [ -d backend/media ]; then
  media_file="$BACKUP_DIR/media-$STAMP.tar.gz"
  log "Archiving backend/media to $media_file"
  tar -czf "$media_file.partial" -C backend media
  mv "$media_file.partial" "$media_file"
  log "Media archive OK ($(du -h "$media_file" | cut -f1))"
fi

# --- rotation -------------------------------------------------------------
rotate() {
  local pattern="$1"
  # Newest first; delete everything after the first $KEEP.
  ls -1t "$BACKUP_DIR"/$pattern 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
    log "Removing old backup $old"
    rm -f -- "$old"
  done
}
rotate 'db-*.sql.gz'
rotate 'media-*.tar.gz'

log "Backup finished"
