# WatchTogether — Deployment Guide

> **Recommended: [one Oracle Cloud Always Free server](ORACLE.md)** — the ready-made
> production setup in `deploy/oracle/` (HTTPS, app, Postgres, LiveKit, backups), $0/month.
> This page is the general reference for other hosts.

> Nothing in this repository deploys anything automatically or provisions paid
> services. Follow these steps when you are ready to host it.

## 1. What you need

| Component | Purpose | Options |
|---|---|---|
| Next.js app | UI + API + token issuer | Docker image from this repo (`Dockerfile`), any Node 24 host |
| PostgreSQL 15+ | users, rooms, chat | Managed Postgres or the `postgres` service in `docker-compose.yml` |
| LiveKit SFU | real-time media | Self-hosted `livekit/livekit-server` **or** LiveKit Cloud |
| TLS | browsers only allow screen capture & mic on HTTPS | Caddy / nginx / Traefik / your platform's TLS |
| TURN (recommended) | viewers behind strict NATs/firewalls | LiveKit's embedded TURN (TLS on 443/5349) or LiveKit Cloud |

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
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | yes | `API…` / 32+ chars | Must match the LiveKit server's `keys`. |
| `LIVEKIT_URL` | yes | `http://livekit:7880` or `https://<project>.livekit.cloud` | Server → LiveKit API. |
| `NEXT_PUBLIC_LIVEKIT_URL` | yes (**build time**) | `wss://livekit.example.com` | Browser → LiveKit. Baked into the client bundle; pass as a Docker build arg. Also added to the CSP `connect-src`. |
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

## 4. LiveKit configuration

### Self-hosted (single server)

Minimal `livekit.yaml`:

```yaml
port: 7880
rtc:
  tcp_port: 7881
  udp_port: 7882          # single UDP port (mux) – open it in the firewall
  use_external_ip: true   # discover the public IP via STUN
keys:
  <LIVEKIT_API_KEY>: <LIVEKIT_API_SECRET>
room:
  max_participants: 11    # 1 host + 10 viewers (hard backstop; per-room capacity is enforced by the app)
  empty_timeout: 600
  departure_timeout: 30
webhook:
  api_key: <LIVEKIT_API_KEY>
  urls:
    - https://watch.example.com/api/livekit/webhook
turn:
  enabled: true
  domain: turn.example.com
  tls_port: 5349
  udp_port: 3478
  cert_file: /certs/turn.crt
  key_file: /certs/turn.key
```

Firewall: TCP 443 (signalling via your TLS proxy → 7880), TCP 7881, UDP 7882,
TURN ports. Put TLS in front of 7880 so browsers can use `wss://`.

**Sizing for 1 host + 10 viewers at 1080p:** the SFU forwards, it does not
transcode, so CPU is low. Bandwidth per room ≈ host upload (~7 Mbps at the 1080p
preset including the 540p layer and audio) in, and up to ~5.3 Mbps × 10 viewers
≈ 53 Mbps out when everyone watches the top layer. Budget ~60 Mbps egress per
fully-loaded 1080p room; 2 vCPU / 2 GB RAM comfortably handles several rooms.

### LiveKit Cloud

Create a project, copy the API key/secret and the `wss://…livekit.cloud` URL into
`LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL` (https form) and
`NEXT_PUBLIC_LIVEKIT_URL`. Add `https://<your-app>/api/livekit/webhook` as a
webhook in the project settings. The free tier has usage limits; check pricing
before production use.

## 5. Running with Docker Compose (single host)

```bash
cp .env.example .env            # or: npm run setup:env
# edit APP_URL / NEXT_PUBLIC_LIVEKIT_URL / LIVEKIT_NODE_IP for your host
# set LIVEKIT_WEBHOOK_URL=http://app:3000/api/livekit/webhook when the app runs in compose
docker compose --profile app up -d --build
```

This starts Postgres, LiveKit, runs migrations, then the app on :3000. Put a TLS
reverse proxy in front of `:3000` (app) and `:7880` (LiveKit signalling). Example
Caddyfile:

```
watch.example.com {
  reverse_proxy app:3000
}
livekit.example.com {
  reverse_proxy livekit:7880
}
```

With Caddy in front set `TRUST_PROXY=true` and `AUTH_TRUST_HOST=true`.

## 6. Building the image yourself

```bash
docker build --build-arg NEXT_PUBLIC_LIVEKIT_URL=wss://livekit.example.com -t watchtogether .
docker build --target migrator -t watchtogether-migrate .
docker run --rm -e DATABASE_URL=... watchtogether-migrate
docker run -p 3000:3000 --env-file .env.production watchtogether
```

The runtime image runs as a non-root user and exposes a healthcheck on
`/api/health` (returns 503 if Postgres or LiveKit is unreachable).

## 7. Scaling notes

- Run **one** app instance: live updates (event streams, presence, who is in voice)
  live in an in-process hub. Several replicas would need a shared bus (Redis pub/sub or
  Postgres LISTEN/NOTIFY) behind `hub.publish` — see ARCHITECTURE.md. Everything else
  (JWT sessions, rate limits in Postgres) is already stateless.
- Event streams are long-lived HTTP responses: proxies must not buffer them (the app
  sends `X-Accel-Buffering: no` and a keep-alive every 25 s).
- One LiveKit node easily serves many 25-person voice channels; for more, run a LiveKit
  cluster with Redis (see LiveKit docs) or use LiveKit Cloud.
- Use connection pooling (e.g. PgBouncer) if you run many app replicas.

## 8. Production checklist

- [ ] HTTPS everywhere (`APP_URL`, `AUTH_URL` and `NEXT_PUBLIC_LIVEKIT_URL` use https/wss)
- [ ] Fresh `AUTH_SECRET`, `LIVEKIT_API_SECRET`, `CRON_SECRET`, DB password
- [ ] LiveKit webhook URL points to `/api/livekit/webhook`
- [ ] TURN enabled (or LiveKit Cloud) for viewers on restrictive networks
- [ ] `TRUST_PROXY=true` only if your proxy overwrites `X-Real-IP` / `X-Forwarded-For`
- [ ] Database backups configured
- [ ] `npx prisma migrate deploy` runs on every release
