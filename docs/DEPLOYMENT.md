# WatchTogether — Deployment Guide

> **Recommended: [one Oracle Cloud Always Free server](ORACLE.md)** — the ready-made
> production setup in `deploy/oracle/` (HTTPS, app, Postgres, media server, backups), $0/month.
> This page is the general reference for other hosts.

> Nothing in this repository deploys anything automatically or provisions paid
> services. Follow these steps when you are ready to host it.

## 1. What you need

| Component | Purpose | Options |
|---|---|---|
| Next.js app | UI + API + token issuer | Docker image from this repo (`Dockerfile`), any Node 24 host |
| PostgreSQL 15+ | users, rooms, chat | Managed Postgres or the `postgres` service in `docker-compose.yml` |
| Media server | voice + screen share (our SFU, `media-server/`) | Docker image `media-server/Dockerfile` on a host with a public IP and one open UDP + one TCP port |
| TLS | browsers only allow screen capture & mic on HTTPS | Caddy / nginx / Traefik / your platform's TLS |

## 2. Environment variables

All variables are validated at runtime (`src/lib/env.ts`); the app refuses to
serve requests with a missing or malformed value and prints which one is wrong.

| Variable | Required | Example | Notes |
|---|---|---|---|
| `APP_URL` | yes | `https://watch.example.com` | Public origin. Used for invite links and CSRF origin checks. |
| `DATABASE_URL` | yes | `postgresql://user:pass@db:5432/watchtogether?schema=public` | |
| `AUTH_SECRET` | yes | 32+ random bytes, base64 | `npx auth secret` or `openssl rand -base64 32` |
| `AUTH_TRUST_HOST` | behind a proxy | `true` | Lets Auth.js trust `X-Forwarded-Host`. |
| `AUTH_URL` | **yes in Docker/standalone** | `https://watch.example.com` | Public base URL for Auth.js redirects. Without it, the standalone server (bound to `0.0.0.0:3000`) builds redirect URLs like `http://0.0.0.0:3000/…`, which breaks sign-out redirects. |
| `MEDIA_SECRET` | yes | 32+ random chars | **Same value** on the app and the media server: signs join tokens, webhooks and control calls. |
| `MEDIA_API_URL` | yes | `http://media:7879` | App server → the media server's private control API. Never expose 7879 publicly. |
| `NEXT_PUBLIC_MEDIA_URL` | yes (**build time**) | `wss://live.example.com` | Browser → media server signalling (`/rtc` is added). Baked into the client bundle; pass as a Docker build arg. Also added to the CSP `connect-src`. |
| `CRON_SECRET` | optional | random | Enables `POST /api/cron/cleanup` (Bearer token). |
| `ROOM_CLEANUP_INTERVAL_MS` | optional | `300000` | In-process cleanup timer. `0` disables it (use the cron endpoint instead). |
| `TRUST_PROXY` | optional | `true` | Use `X-Real-IP`/`X-Forwarded-For` for IP rate limits. Only enable behind a proxy that overwrites these headers. |

`npm run setup:env` creates a local `.env` with strong random secrets.

## 3. Database migrations

```bash
DATABASE_URL=... npx prisma migrate deploy     # apply pending migrations (prod)
npx prisma migrate dev --name <change>         # create a new migration (dev only)
```

With Docker, the `migrator` image target runs `prisma migrate deploy` and exits;
the compose file runs it before the app starts.

## 4. Media server

The media server (`media-server/`, details in [MEDIA.md](MEDIA.md)) is configured with
environment variables only:

| Variable | Default | Notes |
|---|---|---|
| `MEDIA_SECRET` | — (required) | Same value as the app's. |
| `MEDIA_ANNOUNCED_ADDRESS` | empty = discover via STUN | The public IP browsers send media to. Set it explicitly behind unusual NATs, or `127.0.0.1` for same-machine tests. |
| `MEDIA_ADDRESS_RECHECK_SECONDS` | `0` (off) | With a discovered address: check it again every N seconds and restart the media server when it changed (home connections; the home server uses 300). |
| `MEDIA_WEBHOOK_URL` | empty = off | The app's `/api/media/webhook` (e.g. `http://app:3000/api/media/webhook`). |
| `MEDIA_SIGNAL_PORT` / `MEDIA_API_PORT` | 7880 / 7879 | Signalling (behind your TLS proxy) / private control API. |
| `MEDIA_RTC_UDP_PORT` / `MEDIA_RTC_TCP_PORT` | 7882 / 7881 | All WebRTC media, every room. Open both in the firewall. |
| `MEDIA_ROOM_CAPACITY` | 25 | People per voice channel. |
| `MEDIA_MAX_INCOMING_BITRATE` | 20 Mbps | Upload cap per member. |
| `MEDIA_LOG_LEVEL` | `info` | `debug` logs every request. |

Firewall: TCP 443 (signalling via your TLS proxy → 7880), TCP 7881, UDP 7882.
Put TLS in front of 7880 so browsers can use `wss://`. Port 7879 stays private.

**Sizing for one sharer + 10 viewers at 1080p:** the server forwards packets, it never
decodes or re-encodes, so CPU is low (one core handles many rooms). Bandwidth per room ≈
host upload (~7 Mbps at the 1080p 30 fps preset including the 540p layer and audio) in,
and up to ~5.3 Mbps × 10 viewers ≈ 53 Mbps out when everyone watches the top layer —
less in practice, since viewers with a small window get the 540p layer and videos nobody
has on screen are not sent at all.

## 5. Running with Docker Compose (single host)

```bash
cp .env.example .env            # or: npm run setup:env
# edit APP_URL / NEXT_PUBLIC_MEDIA_URL / MEDIA_ANNOUNCED_ADDRESS for your host
# set MEDIA_WEBHOOK_URL=http://app:3000/api/media/webhook when the app runs in compose
docker compose --profile app up -d --build
```

This starts Postgres, the media server, runs migrations, then the app on :3000. Put a TLS
reverse proxy in front of `:3000` (app) and `:7880` (media signalling). Example
Caddyfile:

```
watch.example.com {
  reverse_proxy app:3000
}
live.example.com {
  reverse_proxy media:7880
}
```

With Caddy in front set `TRUST_PROXY=true` and `AUTH_TRUST_HOST=true`.

## 6. Building the image yourself

```bash
docker build --build-arg NEXT_PUBLIC_MEDIA_URL=wss://live.example.com -t watchtogether .
docker build -f media-server/Dockerfile -t watchtogether-media .   # the media server
docker build --target migrator -t watchtogether-migrate .
docker run --rm -e DATABASE_URL=... watchtogether-migrate
docker run -p 3000:3000 --env-file .env.production watchtogether
```

The runtime image runs as a non-root user and exposes a healthcheck on
`/api/health` (returns 503 if Postgres or the media server is unreachable).

## 7. Scaling notes

- Run **one** app instance: live updates (event streams, presence, who is in voice)
  live in an in-process hub. Several replicas would need a shared bus (Redis pub/sub or
  Postgres LISTEN/NOTIFY) behind `hub.publish` — see ARCHITECTURE.md. Everything else
  (JWT sessions, rate limits in Postgres) is already stateless.
- Event streams are long-lived HTTP responses: proxies must not buffer them (the app
  sends `X-Accel-Buffering: no` and a keep-alive every 25 s).
- One media server (one mediasoup worker = one CPU core) serves many 25-person voice
  channels. Beyond that it would need several workers or servers with rooms spread
  across them (mediasoup can pipe a room between workers) — not built yet.
- Use connection pooling (e.g. PgBouncer) if you run many app replicas.

## 8. Production checklist

- [ ] HTTPS everywhere (`APP_URL`, `AUTH_URL` and `NEXT_PUBLIC_MEDIA_URL` use https/wss)
- [ ] Fresh `AUTH_SECRET`, `MEDIA_SECRET` (same on app + media server), `CRON_SECRET`, DB password
- [ ] `MEDIA_WEBHOOK_URL` points to the app's `/api/media/webhook`
- [ ] UDP 7882 + TCP 7881 open to the media server; 7879 not reachable from outside
- [ ] `TRUST_PROXY=true` only if your proxy overwrites `X-Real-IP` / `X-Forwarded-For`
- [ ] Database backups configured
- [ ] `npx prisma migrate deploy` runs on every release
