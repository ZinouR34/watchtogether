#!/usr/bin/env bash
# Restore WatchTogether's database from a backup (a pg_dump "custom" archive).
#
#   scripts/restore.sh --check backups/daily/wt-20261205-030000.dump
#       Drill: restore into a scratch database, show what is inside, delete it again.
#       The live app keeps running. Do this regularly — an untested backup is a guess.
#
#   scripts/restore.sh backups/daily/wt-20261205-030000.dump
#       REPLACE the live database with the backup (asks for confirmation). The app is
#       stopped meanwhile, and the current database is backed up first.
#
# Also used to move existing data onto a new server: copy the dump file over and run
# the second form.
set -euo pipefail
cd "$(dirname "$0")/.."

mode="replace"
if [ "${1:-}" = "--check" ]; then mode="check"; shift; fi
dump="${1:-}"
if [ -z "$dump" ] || [ ! -f "$dump" ]; then
  echo "usage: scripts/restore.sh [--check] <file.dump>" >&2
  exit 2
fi

psql() {
  docker compose exec -T -e PGOPTIONS='-c client_min_messages=warning' postgres \
    psql -U watchtogether -v ON_ERROR_STOP=1 "$@"
}
restore_into() { docker compose exec -T postgres pg_restore -U watchtogether --no-owner --exit-on-error -d "$1" < "$dump"; }
counts() {
  psql -d "$1" -At -F ' ' -c "select 'users', count(*) from \"User\" union all
    select 'groups', count(*) from \"Group\" union all
    select 'channels', count(*) from \"Channel\" union all
    select 'messages', count(*) from \"ChannelMessage\" union all
    select 'friendships', count(*) from \"Friendship\""
}

if [ "$mode" = "check" ]; then
  scratch="wt_restore_check"
  psql -d postgres -qc "drop database if exists $scratch" -c "create database $scratch"
  if restore_into "$scratch"; then
    echo "✔ $dump restores cleanly. It contains:"
    counts "$scratch" | sed 's/^/    /'
    status=0
  else
    echo "✖ $dump could NOT be restored." >&2
    status=1
  fi
  psql -d postgres -qc "drop database $scratch"
  exit $status
fi

echo "This REPLACES the live WatchTogether database with:"
echo "    $dump"
read -r -p "Type RESTORE to continue: " answer
[ "$answer" = "RESTORE" ] || { echo "Cancelled."; exit 1; }

echo "▶ Backing up the current database first (kept on this server only)…"
# --local: never promoted to "today's" off-site copy — it may be of an empty database.
docker compose exec -T backup wt-backup now --local

echo "▶ Stopping the app…"
docker compose stop app

echo "▶ Restoring…"
psql -d postgres -qc "drop database if exists watchtogether_restoring" -c "create database watchtogether_restoring"
restore_into watchtogether_restoring
psql -d postgres -qAt \
  -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'watchtogether' and pid <> pg_backend_pid()" >/dev/null
psql -d postgres -q -c "drop database watchtogether" -c "alter database watchtogether_restoring rename to watchtogether"
counts watchtogether | sed 's/^/    /'

echo "▶ Starting the app (pending migrations run first)…"
docker compose up -d
echo "✔ Restored."
