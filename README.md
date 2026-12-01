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
- **Screen sharing in voice** via `getDisplayMedia` → **LiveKit SFU** (one upstream
  track, fan-out to viewers, simulcast + adaptive streaming). Presets: 480p, 720p,
  1080p at **30, 60 or 120 fps**; VP8 (default, with simulcast) or H.264.
- **Windows desktop app** ([desktop/](desktop/), Electron): native screen/window
  picker with system audio, and the **Theater** — plays a movie file or website
  inside the app and streams it directly at up to the display's refresh rate, with
  only the movie's sound (no voice-chat echo). See [Desktop app](docs/DESKTOP.md).
- **Text channels**: persisted history, live delivery, unread markers, member list.
- **Auth.js** credentials auth with revocable sessions; Postgres + Prisma 7.
- Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · shadcn/ui · Lucide.

Docs: [Architecture](docs/ARCHITECTURE.md) · [Desktop app](docs/DESKTOP.md) ·
[Oracle server ($0)](docs/ORACLE.md) · [Deployment](docs/DEPLOYMENT.md) · [Security](docs/SECURITY.md) · [Testing report](docs/TESTING.md)

---

## Quick start (local development)

Prerequisites: **Node.js 24**, **Docker Desktop** (for Postgres + LiveKit), Chrome or Edge.

```bash
npm install                 # also generates the Prisma client
npm run setup:env           # creates .env with random secrets (never committed)
npm run infra:up            # Postgres on :5433, LiveKit on :7880/7881/7882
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

### Quick test over the internet from your computer (temporary)

`npm run share` puts your local server online for a while, without a server:

1. Create a free project at [cloud.livekit.io](https://cloud.livekit.io) (LiveKit Cloud relays
   the video/audio to your friends; check its free-plan limits). In **Settings → Keys** create
   a key.
2. Fill in `.env.share` (copy `.env.share.example`): project URL (`wss://….livekit.cloud`),
   API key and API secret. The file is git-ignored.
3. Install Cloudflare's tunnel tool once: `winget install --id Cloudflare.cloudflared`
   (free, no account needed for quick tunnels).
4. With Postgres running (`npm run infra:up`), run `npm run share`. It builds the app,
   opens a public `https://….trycloudflare.com` address and prints it.
5. Open that address in Chrome or Edge, sign in, add your friends by username and
   invite them into a group. (The desktop app opens its built-in address instead.)

Your computer must stay on with `npm run share` running, and the address changes every
time — fine for a test, not for a group of friends. For that, use the Oracle server above.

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

`LIVEKIT_NODE_IP` in `.env` defaults to `127.0.0.1`, which only works on the same
machine. Set it to your LAN IP, set `NEXT_PUBLIC_LIVEKIT_URL=ws://<LAN-IP>:7880`,
and restart (`npm run infra:up` and `npm run dev`). Note that browsers only allow
screen capture and microphone access on **HTTPS or localhost**, so remote
devices need HTTPS for the app (e.g. a TLS reverse proxy — see the deployment guide).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server / production build / production server |
| `npm run lint` / `typecheck` | ESLint (incl. React Compiler rules) / `tsc --noEmit` |
| `npm run setup:env` | Create `.env` from `.env.example` with generated secrets |
| `npm run infra:up` / `infra:down` | Start/stop Postgres + LiveKit (docker compose) |
| `npm run db:migrate` / `db:deploy` / `db:studio` | Prisma migrate dev / deploy / Studio |
| `npm run test:unit` | Vitest unit tests (no services needed) |
| `npm run test:integration` | Vitest integration tests against a real Postgres test DB |
| `npm run test:e2e` | Playwright end-to-end tests (builds and serves the app on :3100) |
| `npm run test:media` | Playwright real-media tests through the LiveKit SFU |
| `npm run desktop` / `desktop:dev` | Desktop app (built-in server address) / desktop app on localhost:3000 |
| `npm run desktop:install` / `desktop:dist` | Install the desktop app's tooling / build the Windows installer |
| `npm run desktop:shortcut` | Desktop + Start-menu shortcut that opens the desktop app (no installer needed) |

## Environment

See [`.env.example`](.env.example) for every variable with comments, and the
[deployment guide](docs/DEPLOYMENT.md#2-environment-variables) for production
values. Required: `APP_URL`, `DATABASE_URL`, `AUTH_SECRET`, `LIVEKIT_API_KEY`,
`LIVEKIT_API_SECRET`, `LIVEKIT_URL`, `NEXT_PUBLIC_LIVEKIT_URL`.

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
