# WatchTogether on one Oracle Cloud Always Free server ($0/month)

Everything runs on a single Arm server from Oracle's Always Free tier: the app and
API, PostgreSQL, sign-in, live updates, our media server (voice + screen share), HTTPS with
automatic certificates, and hourly backups with an encrypted copy off the server.

```
 Desktop app / browser
   │  https://watch.example.com ─┐        wss://live.example.com ─┐     voice + video
   ▼                             ▼                                ▼     7881/TCP · 7882/UDP
 ┌─────────────────────── Oracle Always Free VM (Ubuntu 24.04, Arm) ─────────────────────┐
 │ Caddy :80/:443 (Let's Encrypt, auto-renew) ──▶ app :3000 (Next.js: pages, API, login,  │
 │                                    │              live updates, presence)              │
 │                                    └─────────▶ media :7880 ◀──── media ports ──────────│
 │ PostgreSQL (internal only) ◀── app, migrate, backup ──▶ ./backups ──▶ encrypted copy ──┼──▶ off-site
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

Files: [`deploy/oracle/`](../deploy/oracle/) — `docker-compose.yml`, `Caddyfile`,
`.env.example`, `backup/` (backup container) and `scripts/` (`setup-server.sh`,
`init-env.sh`, `deploy.sh`, `restore.sh`).

## What you need

- An Oracle Cloud account (a card is needed for verification; Always Free resources are not charged).
- A domain name for two addresses, e.g. `watch.example.com` (app) and `live.example.com`
  (voice + screen share signalling). A domain you own (~$10–15/year) is best: the app address is built into the
  desktop app, and owning it lets you move servers without breaking installed apps.
  Free alternative: two DuckDNS subdomains.
- Your PC with PowerShell (for SSH).

## 1. Oracle account

1. Sign up at [oracle.com/cloud/free](https://www.oracle.com/cloud/free/). **Home region**
   can't be changed later and free servers only run there: pick one near your users. Busy
   regions (Frankfurt, London, Ashburn) often have no free Arm capacity; a nearby quieter
   one (e.g. Paris, Marseille, Madrid, Milan) is often easier.
2. Turn on **two-factor sign-in** (Profile → Security).
3. **Billing → Budgets → Create budget**: $1, with an email alert. It should stay at $0.00.

## 2. Create the server

Menu → Compute → Instances → **Create instance**:

| Setting | Value |
|---|---|
| Image | Canonical **Ubuntu 24.04** |
| Shape | Ampere → **VM.Standard.A1.Flex**, "Always Free-eligible". Start with **1 OCPU / 6 GB** (easier to get; grow to 2 / 12 later: Edit → Edit shape) |
| Networking | create a new VCN with a **public subnet**, assign a public IPv4 address |
| SSH keys | Generate a key pair and **download the private key** (only chance) |
| Boot volume | 100 GB is plenty (200 GB is the free total) |

"Out of host capacity" just means no free Arm servers right now: retry at another time
of day, keep 1 OCPU / 6 GB, or use "Save as stack" + a retry loop in Cloud Shell.

If the instance has no public IP: instance → Attached VNICs → IP addresses → ⋮ → Edit →
Ephemeral public IP. If your account offers a **reserved** public IP for free, use it: it
survives rebuilding the instance.

**Backups of the whole server:** Storage → Boot volumes → your volume → *Assign backup
policy* (Bronze = monthly, or create a weekly policy). Always Free includes 5 volume backups.

## 3. Open the ports in Oracle's firewall

Networking → Virtual cloud networks → your VCN → Security Lists → Default → **Add Ingress Rules**
(Source CIDR `0.0.0.0/0`):

| Protocol | Port | For |
|---|---|---|
| TCP | 80 | HTTPS certificates + redirect to HTTPS |
| TCP | 443 | the app and media signalling |
| TCP | 7881 | voice/video when UDP is blocked |
| UDP | 7882 | voice/video |

SSH (TCP 22) is already open. Safer: edit that rule to allow only your own IP
(`<your-ip>/32`). Nothing else needs to be open — PostgreSQL is never exposed.

## 4. DNS

At your domain provider, create two **A** records pointing to the server's public IP:
`watch.example.com` and `live.example.com`. (If you use Cloudflare, set both to
**DNS only** — the grey cloud. Voice/video can't pass through Cloudflare's proxy.)

## 5. Prepare the server

From PowerShell on your PC (adjust the key path):

```powershell
ssh -i $HOME\Downloads\ssh-key-2026-12-01.key ubuntu@<public-ip>
```

On the server:

```bash
git clone <your private repository URL> watchtogether
cd watchtogether
bash deploy/oracle/scripts/setup-server.sh
exit   # log in again so the docker group applies
```

`setup-server.sh` installs security updates (and turns on automatic ones, rebooting at
04:30 when a kernel update needs it), Docker, the server-side firewall rules for the
ports above, a 2 GB swap file, and key-only SSH.

> **Getting the code onto the server.** A private GitHub repository is simplest (add the
> server's SSH key as a read-only *deploy key*). Without GitHub: `git bundle create wt.bundle --all`
> on your PC, copy it with `scp`, and `git clone wt.bundle watchtogether` on the server.

## 6. Settings and first start

```bash
cd ~/watchtogether/deploy/oracle
scripts/init-env.sh watch.example.com live.example.com you@example.com
cat .env        # copy the whole file into your password manager NOW
docker compose up -d --build      # first build: a few minutes
curl https://watch.example.com/api/health
# → {"status":"ok","checks":{"database":"ok","media":"ok"}}
```

`init-env.sh` generates every secret (database password, sign-in secret, media secret,
cron secret, backup passphrase). Without that `.env` you can't restore backups or
rebuild — keep the copy safe.

## 7. Move your existing data

On your PC (the old Docker Postgres must be running: `npm run infra:up`):

```powershell
docker exec watchtogether-postgres-1 pg_dump -U watchtogether -Fc -f /tmp/wt.dump watchtogether
docker cp watchtogether-postgres-1:/tmp/wt.dump .\wt.dump
scp -i $HOME\Downloads\ssh-key-2026-12-01.key .\wt.dump ubuntu@<public-ip>:~/wt.dump
```

On the server:

```bash
cd ~/watchtogether/deploy/oracle
scripts/restore.sh --check ~/wt.dump   # dry run: shows users / groups / messages inside
scripts/restore.sh ~/wt.dump           # type RESTORE
```

Everyone keeps their account and password — it's the same database, just moved.

## 8. Off-site backups

Hourly dumps already land in `deploy/oracle/backups/` (48 h of hourly, 30 days of daily).
Copies on the same server don't survive losing the server, so set up one off-site target
in `.env` (examples are in `.env.example`), then `docker compose up -d backup`:

- **Backblaze B2** (free tier, a different company — survives losing the Oracle account), or
- **Oracle Object Storage** (20 GB free; Customer Secret Keys under your profile).

Copies are encrypted on the server with `BACKUP_PASSPHRASE` (file names too). Check:

```bash
docker compose exec backup wt-backup now
docker compose exec backup wt-backup list-offsite
```

## 9. Desktop app

Set the address in [`desktop/src/main/config.ts`](../desktop/src/main/config.ts):

```ts
export const PRODUCTION_SERVER_URL = "https://watch.example.com";
```

then `npm run desktop:shortcut` (shortcut) or `npm run desktop:dist` (installer). The app
opens straight to sign in; if the server is down it shows "Can't connect" and retries.

## 10. Check before inviting friends

- [ ] `https://watch.example.com/api/health` is `ok`; `http://` redirects to `https://`
- [ ] Two people on **different networks** (e.g. one on a phone hotspot): sign in, chat,
      join voice, share a screen at 1080p — the stage badge shows resolution / fps / bitrate
- [ ] `sudo reboot` → after ~1 minute everything is back by itself
- [ ] `scripts/restore.sh --check backups/daily/<latest>.dump` succeeds
- [ ] Off-site: `docker compose exec backup wt-backup list-offsite` shows today's copy
- [ ] A free uptime monitor (e.g. UptimeRobot, Better Stack) watches `/api/health`

## Day-to-day

| Task | Command (in `~/watchtogether/deploy/oracle`) |
|---|---|
| Update to the latest code | `scripts/deploy.sh` (backs up first, rebuilds, restarts, checks health) |
| Undo the last update | `scripts/deploy.sh --rollback` |
| See what's running | `docker compose ps` |
| Logs | `docker compose logs --tail=100 app` (or `media`, `caddy`, `backup`) |
| Backup now | `docker compose exec backup wt-backup now` |
| Test a backup | `scripts/restore.sh --check backups/daily/<file>.dump` |
| Restore | `scripts/restore.sh backups/daily/<file>.dump` |
| Disk space | `df -h /` and `du -sh backups` |

Certificates renew by themselves (Caddy). Ubuntu security updates install by themselves.

## Recovery

| What happened | What to do | Time |
|---|---|---|
| A container crashed / the server rebooted | Nothing — Docker restarts everything | ~1 min |
| An update broke something | `scripts/deploy.sh --rollback` | ~5 min |
| Wrong data (deleted by mistake…) | `scripts/restore.sh backups/hourly/<before>.dump` | ~5 min, ≤ 1 h lost |
| The disk / server is broken | Restore the boot-volume backup in the Oracle console | ~30 min |
| The server or the Oracle account is gone | New server (steps 2–6, same `.env` from your password manager), `docker compose exec backup wt-backup fetch latest`, `scripts/restore.sh backups/restored/<file>.dump`, point DNS at the new IP | ~1 h, ≤ 1 day lost (the off-site copy is daily) |

The new server can be anywhere (Oracle again or any small VPS) — installed desktop apps
keep working as long as the domain stays the same.

## Capacity (estimates — confirm with a load test)

| On 2 OCPU / 12 GB | |
|---|---|
| Memory used by the whole stack | ~2.5–3.5 GB |
| Accounts, groups, messages | thousands |
| People online at once | several hundred |
| People in voice at once | ~100–200 (25 per channel) |
| 1080p screen-share viewers at once | ~30–60 (CPU is the limit) |

Half of that on 1 OCPU / 6 GB.

**Traffic (10 TB/month free outbound):** voice ≈ 30 MB per person-hour; a 1080p share ≈
2.25 GB per viewer-hour → ~4,400 viewer-hours per month. A 4-person movie night every
evening (2 h) uses ~540 GB/month.

## Costs

$0/month for the server, traffic, storage, certificates and the Oracle Object Storage
backup target. Possible costs: the domain (~$10–15/year), signing the Windows installer
for distribution, and — only if you ever upgrade the Oracle account to Pay As You Go —
anything above the free limits.

## Limits and risks

- **One server**: no redundancy. Recovery is the plan above (~1 h).
- **Oracle can reclaim idle Always Free servers** (CPU, network and memory all under 20 %
  for 7 days). A running WatchTogether uses well over 20 % of the memory; check Oracle's
  current rules. Off-site backups make the worst case a 1-hour rebuild.
- **Free limits changed in 2026** (Arm: 2 OCPU / 12 GB total). Stay within them —
  instances above the limits can be disabled.
- **Networks that block everything except web traffic** (some offices, schools) can't
  carry voice: media needs TCP 7881 or UDP 7882. A TURN server on port 443 would fix that
  (needs a third address and a TLS port of its own) — not set up yet.
- Oracle blocks outgoing email (port 25). If password-reset emails are added later, use
  an email API service (free tiers exist).

## Rehearse it on your PC

The same setup runs on Windows with Docker Desktop, using local certificates and
`*.127.0.0.1.sslip.io` addresses (public DNS that points to your own PC). This is how it
was tested before the first deploy:

```bash
# test env file outside the repo, created with scripts/init-env.sh, plus:
#   APP_DOMAIN=app.127.0.0.1.sslip.io  MEDIA_DOMAIN=live.127.0.0.1.sslip.io
#   CADDY_EXTRA_GLOBAL_OPTIONS=local_certs  MEDIA_ANNOUNCED_ADDRESS=127.0.0.1
#   BACKUP_DIR=<a folder>  BACKUP_OFFSITE=offsite:/backups/offsite-test  RCLONE_CONFIG_OFFSITE_TYPE=local
docker stop watchtogether-media-1          # the dev media server uses the same media ports
docker compose -p watchtogether-localtest --env-file <test.env> -f deploy/oracle/docker-compose.yml up -d --build
E2E_BASE_URL=https://app.127.0.0.1.sslip.io npx playwright test   # e2e + real voice/screen share
```

Rehearsed again on 2026-12-02 with our own media server: all 9 browser tests passed through
Caddy over HTTPS (voice, 1080p screen share with sound, the "nobody watching" test), with the
webhook reaching the app inside Docker. The production sign-up limit (10 per IP per hour)
stops a full run from one PC after 5 tests' worth of accounts: clear the `RateLimitBucket`
table of the test database between runs.

Result of the first rehearsal (2026-12-01, with LiveKit as the media server): all 8 browser tests passed through Caddy over HTTPS (sign-up,
login, friends, groups, live chat, voice, 1080p screen share), client IPs can't be faked
past Caddy, and a full disaster drill (wipe database + local backups → fetch the encrypted
off-site copy → restore) brought every account back with its old password.
