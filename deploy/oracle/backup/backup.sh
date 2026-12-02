#!/bin/sh
# WatchTogether database backups (runs inside the `backup` container).
#
#   wt-backup loop                 every hour, on the hour (the container's default)
#   wt-backup now                  one backup right away (used before deploys)
#   wt-backup now --local          the same, but never promoted to daily / off-site
#                                  (safety copy before a restore: it may be of an empty database)
#   wt-backup list-offsite         the encrypted copies stored off the server
#   wt-backup fetch [name|latest]  download + decrypt one into /backups/restored/
#                                  (after losing the server: same .env on the new one)
#
# Layout in /backups (= deploy/oracle/backups on the server):
#   hourly/wt-YYYYMMDD-HHMMSS.dump   every hour, kept BACKUP_KEEP_HOURS (48)
#   daily/wt-YYYYMMDD-HHMMSS.dump    first backup of each UTC day, kept BACKUP_KEEP_DAYS (30)
# Each daily dump is also copied OFF the server, encrypted, when BACKUP_OFFSITE is set
# (an rclone path such as "offsite:watchtogether-backups") — see docs/ORACLE.md.
#
# Dumps are pg_dump "custom" archives: restore with deploy/oracle/scripts/restore.sh.
set -eu

KEEP_HOURS="${BACKUP_KEEP_HOURS:-48}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
OFFSITE_KEEP_DAYS="${BACKUP_OFFSITE_KEEP_DAYS:-90}"

log() { echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }

# An rclone "crypt" remote ("wtcrypt:") wraps the off-site remote: file contents and
# names are encrypted on this server before they leave it. The passphrase stays in .env.
use_offsite() {
  if [ -z "${BACKUP_OFFSITE:-}" ]; then
    log "BACKUP_OFFSITE is not set"
    return 1
  fi
  if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
    log "BACKUP_PASSPHRASE is empty — refusing to use off-site storage unencrypted"
    return 1
  fi
  RCLONE_CONFIG_WTCRYPT_TYPE=crypt
  RCLONE_CONFIG_WTCRYPT_REMOTE="$BACKUP_OFFSITE"
  RCLONE_CONFIG_WTCRYPT_PASSWORD="$(rclone obscure "$BACKUP_PASSPHRASE")"
  export RCLONE_CONFIG_WTCRYPT_TYPE RCLONE_CONFIG_WTCRYPT_REMOTE RCLONE_CONFIG_WTCRYPT_PASSWORD
}

offsite_copy() {
  file="$1"
  [ -n "${BACKUP_OFFSITE:-}" ] || return 0
  use_offsite || return 1
  rclone copy --quiet "$file" wtcrypt:daily/
  rclone delete --quiet --min-age "${OFFSITE_KEEP_DAYS}d" wtcrypt:daily/ || true
  log "copied $(basename "$file") off the server (encrypted)"
}

backup_once() {
  local_only="${1:-}"
  mkdir -p /backups/hourly /backups/daily
  chmod 0700 /backups
  stamp="$(date -u +%Y%m%d-%H%M%S)"
  day="$(date -u +%Y%m%d)"
  partial="/backups/hourly/.wt-$stamp.partial"
  final="/backups/hourly/wt-$stamp.dump"

  pg_dump --format=custom --compress=9 --no-owner --file="$partial"
  # A dump that pg_restore can't read is no backup at all.
  pg_restore --list "$partial" >/dev/null
  chmod 0600 "$partial"
  mv "$partial" "$final"
  log "wrote $(basename "$final") ($(du -h "$final" | cut -f1))"

  # A brand-new (or not yet restored) server has an empty database: never let that
  # become "today's" copy, or the next `fetch latest` would bring back nothing.
  users="$(psql -At -c 'select count(*) from "User"' 2>/dev/null || echo 0)"
  if [ "${users:-0}" = "0" ] && [ "$local_only" != "--local" ]; then
    log "the database has no users yet — keeping this backup on the server only"
    local_only="--local"
  fi

  if [ "$local_only" != "--local" ] && ! ls "/backups/daily/wt-$day-"*.dump >/dev/null 2>&1; then
    cp -p "$final" "/backups/daily/"
    log "kept $(basename "$final") as today's daily backup"
    offsite_copy "/backups/daily/$(basename "$final")" || log "off-site copy FAILED (the local copy is fine)"
  fi

  find /backups/hourly -name 'wt-*.dump' -mmin +"$((KEEP_HOURS * 60))" -delete
  find /backups/hourly -name '.wt-*.partial' -mmin +60 -delete
  find /backups/daily -name 'wt-*.dump' -mtime +"$KEEP_DAYS" -delete
}

case "${1:-loop}" in
  now)
    backup_once "${2:-}"
    ;;
  list-offsite)
    use_offsite
    rclone lsl wtcrypt:daily/ | sort -k4
    ;;
  fetch)
    use_offsite
    name="${2:-latest}"
    if [ "$name" = "latest" ]; then name="$(rclone lsf wtcrypt:daily/ | sort | tail -n 1)"; fi
    [ -n "$name" ] || { log "no off-site backups found"; exit 1; }
    mkdir -p /backups/restored
    rclone copy "wtcrypt:daily/$name" /backups/restored/
    pg_restore --list "/backups/restored/$name" >/dev/null
    log "fetched and decrypted: backups/restored/$name — restore it with scripts/restore.sh"
    ;;
  loop)
    log "hourly backups on; keeping ${KEEP_HOURS} h of hourly and ${KEEP_DAYS} days of daily dumps"
    [ -n "${BACKUP_OFFSITE:-}" ] && log "off-site copies to ${BACKUP_OFFSITE%%:*}: (encrypted)" || log "off-site copies are OFF (BACKUP_OFFSITE not set)"
    # First backup shortly after start, then on every full hour.
    sleep 30
    while true; do
      backup_once || log "backup FAILED — retrying at the next hour"
      now="$(date -u +%s)"
      sleep $((3600 - now % 3600 + 60))
    done
    ;;
  *)
    echo "usage: wt-backup [loop|now|list-offsite|fetch [name|latest]]" >&2
    exit 2
    ;;
esac
