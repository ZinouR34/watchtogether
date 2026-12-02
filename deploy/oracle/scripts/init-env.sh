#!/usr/bin/env bash
# Creates deploy/oracle/.env with fresh random secrets.
#
#   scripts/init-env.sh watch.example.com live.example.com you@example.com
#
# Refuses to overwrite an existing .env (that would lock you out of the database).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -ne 3 ]; then
  echo "usage: scripts/init-env.sh <app-domain> <media-domain> <email for Let's Encrypt>" >&2
  exit 2
fi
if [ -e .env ]; then
  echo "✖ .env already exists — not overwriting it." >&2
  exit 1
fi

app_domain="$1"
media_domain="$2"
email="$3"
domain_re='^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$'
[[ "$app_domain" =~ $domain_re && "$media_domain" =~ $domain_re ]] || { echo "✖ invalid domain" >&2; exit 1; }
[[ "$email" == *@* ]] || { echo "✖ invalid email" >&2; exit 1; }

rand() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "$1"; }

umask 077
sed \
  -e "s|^APP_DOMAIN=.*|APP_DOMAIN=$app_domain|" \
  -e "s|^MEDIA_DOMAIN=.*|MEDIA_DOMAIN=$media_domain|" \
  -e "s|^ACME_EMAIL=.*|ACME_EMAIL=$email|" \
  -e "s|^POSTGRES_PASSWORD=__GENERATE__|POSTGRES_PASSWORD=$(rand 40)|" \
  -e "s|^AUTH_SECRET=__GENERATE__|AUTH_SECRET=$(rand 48)|" \
  -e "s|^MEDIA_SECRET=__GENERATE__|MEDIA_SECRET=$(rand 48)|" \
  -e "s|^CRON_SECRET=__GENERATE__|CRON_SECRET=$(rand 40)|" \
  -e "s|^BACKUP_PASSPHRASE=__GENERATE__|BACKUP_PASSPHRASE=$(rand 40)|" \
  .env.example > .env

echo "✔ Created deploy/oracle/.env (readable by you only)."
echo "  Save a copy in your password manager now — you need it to restore backups or rebuild the server."
