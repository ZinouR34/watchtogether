# WatchTogether

A desktop app for hanging out with friends: add friends by username, create
**groups**, invite your friends into them, chat in **text channels**, and talk in
**voice channels** where anyone can **share their screen** — with sound, up to
1080p at 120 fps.

- **Friends**: add by @username, accept / decline / remove, see who is online and in which voice channel.
- **Groups** with text and voice channels; the owner manages channels and members;
  members invite their **friends** (who accept or decline). Everything updates live
  (Server-Sent Events).
- **Voice channels**: stay connected while browsing, mute / deafen, speaking
  indicators, per-person volume.
- **Our own media server** ([media-server/](media-server/), an SFU built on the mediasoup
  packet engine): one upstream track per sharer, fanned out to everyone in the channel;
  simulcast with per-viewer layer choice, layers nobody watches switched off, speaking
  detection, signed join tokens. How it works: [docs/MEDIA.md](docs/MEDIA.md).
- **Screen sharing in voice** via `getDisplayMedia`. Presets: 480p, 720p, 1080p at
  **30, 60 or 120 fps**; VP8 (default, with simulcast) or H.264.
- **Windows desktop app** ([desktop/](desktop/), Electron): native screen/window
  picker with system audio, and the **Theater** — plays a movie file or website
  inside the app and streams it directly at up to the display's refresh rate, with
  only the movie's sound (no voice-chat echo). See [Desktop app](docs/DESKTOP.md).
- **Text channels**: persisted history, live delivery, unread markers, member list.
- **Auth.js** credentials auth with revocable sessions; Postgres + Prisma 7.
- Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · shadcn/ui · Lucide.

Docs: [Architecture](docs/ARCHITECTURE.md) · [Voice & screen share (media server)](docs/MEDIA.md) · [Desktop app](docs/DESKTOP.md) ·
[Oracle server ($0)](docs/ORACLE.md) · [Server on your PC](docs/HOME-SERVER.md) · [Deployment](docs/DEPLOYMENT.md) · [Security](docs/SECURITY.md) · [Testing report](docs/TESTING.md)

---

## Quick start (local development)

Prerequisites: **Node.js 24**, **Docker Desktop** (for Postgres + the media server), Chrome or Edge.

```bash
npm install                 # also generates the Prisma client
npm run setup:env           # creates .env with random secrets (never committed)
npm run infra:up            # Postgres on :5433, media server on :7880 (+ media 7881/tcp, 7882/udp)
npm run db:deploy           # apply migrations
npm run dev                 # http://localhost:3000
```

Open http://localhost:3000 (or the desktop app: `npm run desktop:dev`), create an
account, and create a second account in another browser profile to add as a friend.

### Host it for your friends ($0/month)

The whole app — website/API, database, sign-in, live updates, voice and screen share,
HTTPS and backups — runs on **one Oracle Cloud Always Free server** with Docker Compose.
The desktop app has that server's address built in: friends open it, sign in or sign
up, and they're together — nobody types an address. Step by step:
**[docs/ORACLE.md](docs/ORACLE.md)** (setup in `deploy/oracle/`).

### No server yet? Host it on your PC

Until you have a VPS, your Windows PC can be the server: the same stack in Docker Desktop,
reachable at a free DuckDNS address (`https://<name>.duckdns.org`) through port forwarding
on your router. `npm run server:setup` once, then `npm run server:start` (or the
"WatchTogether Server" Desktop icon from `npm run server:shortcut`). Moving to a VPS later
keeps the same address, so friends keep their app. Step by step:
**[docs/HOME-SERVER.md](docs/HOME-SERVER.md)** (setup in `deploy/home/`).

### Desktop app (Windows)

```bash
npm run desktop:install     # once: Electron + build tools (desktop/node_modules)
npm run desktop             # start the app (opens the server address built into desktop/src/main/config.ts)
npm run desktop:dev         # development: pointed at http://localhost:3000
npm run desktop:shortcut    # once: puts a "WatchTogether" icon on the Desktop and in the Start menu
```

Hosts get the in-app share picker and the Theater (best quality for movies). Building an
installer (`npm run desktop:dist`) needs code signing to run on PCs with Windows Smart App
Control — see [docs/DESKTOP.md](docs/DESKTOP.md#packaging).

### Testing with other devices on your network

`MEDIA_ANNOUNCED_ADDRESS` in `.env` defaults to `127.0.0.1`, which only works on the same
machine. Set it to your LAN IP, set `NEXT_PUBLIC_MEDIA_URL=ws://<LAN-IP>:7880`,
and restart (`npm run infra:up` and `npm run dev`). Note that browsers only allow
screen capture and microphone access on **HTTPS or localhost**, so remote
devices need HTTPS for the app (e.g. a TLS reverse proxy — see the deployment guide).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server / production build / production server |
| `npm run lint` / `typecheck` | ESLint (incl. React Compiler rules) / `tsc --noEmit` |
| `npm run setup:env` | Create `.env` from `.env.example` with generated secrets |
| `npm run infra:up` / `infra:down` | Build + start / stop Postgres and the media server (docker compose) |
| `npm run media:test` / `media:typecheck` | Media server unit tests (Node's test runner) / its type check |
| `npm run media:install` / `media:logs` | Install the media server's packages (types; it runs in Docker) / follow its logs |
| `npm run db:migrate` / `db:deploy` / `db:studio` | Prisma migrate dev / deploy / Studio |
| `npm run test:unit` | Vitest unit tests (no services needed) |
| `npm run test:integration` | Vitest integration tests against a real Postgres test DB |
| `npm run test:e2e` | Playwright end-to-end tests (builds and serves the app on :3100) |
| `npm run test:media` | Playwright real-media tests through our media server |
| `npm run desktop` / `desktop:dev` | Desktop app (built-in server address) / desktop app on localhost:3000 |
| `npm run desktop:install` / `desktop:dist` / `desktop:zip` | Install the desktop app's tooling / build the Windows installer / build a portable zip |
| `npm run server:setup` / `server:start` / `server:stop` | Home server on this PC: create its settings (once) / start / stop it ([guide](docs/HOME-SERVER.md)) |
| `npm run server:status` / `server:logs` / `server:backup` / `server:update` / `server:shortcut` | Home server: checks / logs / backup now / rebuild with the latest code / Desktop icon |
| `npm run desktop:shortcut` | Desktop + Start-menu shortcut that opens the desktop app (no installer needed) |

## Environment

See [`.env.example`](.env.example) for every variable with comments, and the
[deployment guide](docs/DEPLOYMENT.md#2-environment-variables) for production
values. Required: `APP_URL`, `DATABASE_URL`, `AUTH_SECRET`, `MEDIA_SECRET`,
`MEDIA_API_URL`, `NEXT_PUBLIC_MEDIA_URL`.

## Browser support

Desktop **Chrome** and **Edge** (current versions) are the targets.

| Capability | Chrome / Edge (Windows, ChromeOS) | Chrome / Edge (macOS) | Firefox / Safari |
|---|---|---|---|
| Share screen / window / tab | ✓ | ✓ | screen & window only |
| Share system audio (entire screen) | ✓ | ✗ (tab audio only) | ✗ |
| Share tab audio | ✓ | ✓ | ✗ |
| Voice & text chat, watching shares | ✓ | ✓ | ✓ (best effort) |

The desktop app adds the Theater, the native share picker and system audio on Windows.

## Known limitations

- **Resolution and frame rate are targets, not guarantees.** WebRTC congestion control
  lowers resolution (30 fps) or frame rate (60/120 fps) when the host's upload, CPU or
  GPU can't keep up; viewers on slow links receive the lower simulcast layer where one
  is sent. Capture can't exceed the display's refresh rate, and films are 24–30 fps
  anyway. The stage badge shows the real, measured resolution / fps / bitrate —
  measured numbers for the desktop app are in [docs/DESKTOP.md](docs/DESKTOP.md#measured-performance).
- **System audio depends on OS and browser** (see table). Window sharing never
  includes audio. The app warns the host when no audio was captured.
- **DRM-protected video** (e.g. some streaming services) appears black when
  shared; this browser protection is respected and never bypassed. Only share
  content you are authorised to share.
- The host's own speaker output: when sharing the *entire screen* with system
  audio, the app requests `restrictOwnAudio` so the voice chat isn't re-captured;
  browsers without that constraint may echo voices back — prefer sharing a tab or
  wearing headphones.
- Changing quality or codec while live re-publishes the track (≈1 s interruption).
- Remote devices need HTTPS for capture/mic (browser security requirement).
- English only today; the i18n layer is ready for French and Arabic (RTL).
- See [Security](docs/SECURITY.md#audit-findings--decisions) for accepted security trade-offs.
