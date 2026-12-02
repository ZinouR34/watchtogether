#!/usr/bin/env bash
# Update WatchTogether on the server — with a backup first and a way back.
#
#   scripts/deploy.sh             pull the latest code, back up the database, rebuild, restart
#   scripts/deploy.sh --rollback  go back to the previous app version (keeps the data)
#
# Database migrations only ever add things, so the previous app version keeps
# working on the newer database. To undo data changes, restore a backup instead
# (scripts/restore.sh).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "✖ deploy/oracle/.env is missing (scripts/init-env.sh)." >&2; exit 1; }
# shellcheck disable=SC1091
APP_DOMAIN="$(grep -E '^APP_DOMAIN=' .env | cut -d= -f2-)"

images=(watchtogether-app watchtogether-migrate watchtogether-media watchtogether-backup)

wait_healthy() {
  echo "▶ Waiting for https://$APP_DOMAIN/api/health …"
  for _ in $(seq 1 60); do
    if curl -fsS --max-time 5 "https://$APP_DOMAIN/api/health" >/dev/null 2>&1; then
      echo "✔ WatchTogether is up."
      return 0
    fi
    sleep 5
  done
  echo "✖ Not healthy after 5 minutes. Logs: docker compose logs --tail=100 app" >&2
  return 1
}

if [ "${1:-}" = "--rollback" ]; then
  for image in "${images[@]}"; do
    docker image inspect "$image:previous" >/dev/null 2>&1 || { echo "✖ No previous version of $image." >&2; exit 1; }
    docker tag "$image:previous" "$image:current"
  done
  docker compose up -d --no-build
  wait_healthy
  exit 0
fi

echo "▶ Fetching the latest code…"
git -C ../.. pull --ff-only

echo "▶ Backing up the database first…"
docker compose exec -T backup wt-backup now

echo "▶ Keeping the running version for --rollback…"
for image in "${images[@]}"; do
  if docker image inspect "$image:current" >/dev/null 2>&1; then docker tag "$image:current" "$image:previous"; fi
done

echo "▶ Building (a few minutes)…"
docker compose build

echo "▶ Restarting…"
docker compose up -d
wait_healthy
docker image prune -f >/dev/null
