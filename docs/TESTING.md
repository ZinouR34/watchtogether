# WatchTogether — Testing Report

## How to run

```bash
npm run infra:up          # Postgres + the media server must be running
npm run media:test        # media server unit tests (no services needed)
npm run test:unit         # no services needed
npm run test:integration  # uses database <name>_test (created + migrated automatically)
npm run test:e2e          # builds the app, serves it on :3100 with database <name>_e2e
npm run test:media        # real WebRTC through our media server (same app server as e2e)
npx playwright show-report  # HTML report with traces/screenshots of failures
```

Media tests use Chromium's fake capture devices: `getDisplayMedia` returns a
synthetic **1920×1080 @ 30 fps** screen plus a synthetic audio track, and the fake
microphone emits a periodic tone. Everything else — signalling, encoding,
simulcast, the SFU, subscription, decoding, playback — is real.

## Suites

### Unit — Vitest (`tests/unit`, no I/O)

| File | Covers |
|---|---|
| `validation.test.ts` | Register/login/profile/password schemas, email normalisation, password rules, display-name sanitising (control & bidi chars), room create/update schemas (capacity 1–10, lifetimes, names), id format, invite code/link extraction, chat sanitising & length limits |
| `permissions.test.ts` | Authorization rules: expiry, access (host/member/stranger/removed, private → 404), joining (invite required, link rooms, bans, closed/expired), host-only management, chat switch, screen-publish (host only), mic permission matrix, capacity |
| `tokens.test.ts` | Voice join tokens: publish sources (mic, screen, screen sound — nothing else), claims/TTL, wrong secret / expired / altered rejected; media webhook signatures |
| `media-client.test.ts` | Simulcast layer choice by on-screen size (letterboxing, high-DPI), sender/receiver video stats, signalling URL |
| `media-server/test/*` | (Node's test runner) token + webhook + API-key crypto, `alg: none` refused, STUN client against a local fake STUN server, request validation, "layers wanted", config |
| `streaming-presets.test.ts` | 480p/720p/1080p@30 presets, simulcast layers strictly lower, upload estimates, capture constraints capped (never upscale) |
| `security-helpers.test.ts` | Open-redirect guard, media error classification, CSRF origin check, error responses (no internals leaked, `Retry-After`) |

### Integration — Vitest + real PostgreSQL (`tests/integration`)

The SFU control plane is replaced by an in-memory `FakeMediaGateway` that records
calls and simulates who is connected (real-SFU behaviour is covered by the media suite).

| File | Covers |
|---|---|
| `rooms.test.ts` | Room creation (host membership, invite format, lifetime), active-room limit, dashboard listing, joining by invite, invalid/revoked invites, private vs link rooms, **capacity against live presence**, closed/expired rooms (lazy expiry persisted + SFU teardown), **token grants per role**, tokens refused to strangers/removed users/full rooms, mic revocation reflected in tokens + live permissions, host-only actions rejected for viewers, private rooms not revealed, host cannot be moderated, settings sync, closing, removing, leaving & re-joining |
| `chat.test.ts` | Persist + server broadcast + ordered history, membership scoping, no cross-room leakage, removed members locked out, chat switch, validation, duplicate rejection, rate limiting, cursor pagination |
| `accounts-and-cleanup.test.ts` | bcrypt hashing (no plaintext), duplicate email, sign-up rate limit, password change (requires current, revokes sessions), sign-out-everywhere, profile update, rate limiter window + atomicity under concurrency, cleanup (expiry + notification + SFU deletion, idempotent), retention purge with cascade |

### End-to-end — Playwright (`tests/e2e`, production build)

| Test | Covers |
|---|---|
| registration → dashboard | UI sign-up, auto sign-in, redirect |
| registration field errors | server-side validation surfaced per field |
| login / logout / wrong password | credentials auth, error message, sign-out, protected redirect with `callbackUrl` |
| anonymous access | protected pages redirect; APIs return 401 |
| cross-site writes | API rejects foreign `Origin` (403 `BAD_ORIGIN`) |
| create room from dashboard | dialog → room page, invite link shown, room listed on dashboard |
| join via invitation link | signed-out invite → login → join page → room; presence count on both sides; chat both directions; leave → dashboard |
| close room | viewers see "host ended", invite link no longer usable |
| invalid invites / private rooms | invalid invite message; stranger gets **404** for a private room page and its API |
| remove a viewer | kicked viewer sees the message; token re-issue refused (403) |
| media permissions | entering a room triggers no mic/screen permission request |
| profile & settings | display name update reflected on profile |

### Media — Playwright + our real media server (`tests/media`)

| Test | Verifies with real media |
|---|---|
| 1080p stream + audio + voice + controls | host publishes 1920×1080 (sender stats); viewer decodes **1920×1080 ≥ 20 fps**; screen/system audio arrives non-silent; viewer mic → host hears it and sees the speaking indicator; pause/resume overlay; live switch to 720p re-publishes at 720 (sender and receiver); stop → viewer back to waiting state, video removed |
| 10 viewers + 11th rejected | host + **10 concurrent viewers** in separate browser contexts, each decoding frames; host sees 11 participants; 11th viewer gets `409 ROOM_FULL` |
| reconnection + duplicate tab | 8 s network outage → stream resumes, still exactly one `<video>` and the same number of audio elements (no duplicate subscriptions); opening a second tab replaces the first connection and shows "joined from another tab" with Rejoin |
| host leave/return + close | host tab closes → viewers see "host not in the room", video removed; host returns and re-shares → viewers resume automatically; host closes the room → stream terminated for everyone |

## Results — own media server (2026-12-02, Windows 11, media server in Docker)

LiveKit was replaced by our own media server ([MEDIA.md](MEDIA.md)); this run is on the
current groups/channels app (the 2026-12-01 report below is the earlier rooms version).

| Suite | Result |
|---|---|
| TypeScript (app + media server) | ✅ 0 errors |
| ESLint | ✅ 0 errors, 0 warnings |
| Unit (Vitest) | ✅ **76 / 76** |
| Media server unit (Node test runner) | ✅ **21 / 21** (incl. room membership: duplicate login, capacity, kicks) |
| Integration (Vitest + Postgres 17) | ✅ **25 / 25** (incl. the signed media webhook) |
| Media (Playwright + real media server) | ✅ **2 / 2** |
| Production stack rehearsal (`deploy/oracle` on Docker Desktop, Caddy + HTTPS, `E2E_BASE_URL`) | ✅ **9 / 9** (e2e + media; one rerun after clearing the sign-up rate limit) |

| Scenario (fake devices, one PC) | Measured |
|---|---|
| Screen share received in a 2560×1440 window | **1920×1080 @ 20 fps** (the fake source's own rate), ~1 Mbps |
| Sharer's upload while one viewer watches / nobody watches / viewer back | 1080p layer on → **0.00 Mbps, 0 fps** → back on (dynacast) |
| Voice and screen sound at the other member | non-silent (AnalyserNode RMS > 0.005 / > 0.01) |
| Control API without / with a wrong key | 401; not reachable on the public signalling port |

## Results (final run, 2026-12-01, Windows 11, 12 CPU / 8 GB Docker, LiveKit 1.13.11 in Docker)

| Suite | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | ✅ 0 errors |
| ESLint (incl. React Compiler hook rules) on `src` + `tests` | ✅ 0 errors, 0 warnings |
| Unit (Vitest) | ✅ **60 / 60** |
| Integration (Vitest + Postgres 17) | ✅ **37 / 37** |
| End-to-end (Playwright, production build) | ✅ **12 / 12** |
| Media (Playwright + real LiveKit SFU) | ✅ **4 / 4** |
| **Total** | ✅ **113 / 113** |

### Measured media figures (from WebRTC stats inside the test browsers)

| Scenario | Measured |
|---|---|
| Host publishing at the 1080p preset (sender, top layer) | **1920×1080 @ 20 fps**, ~2.0 Mbps total |
| Viewer with a large player (receiver) | **1920×1080 @ 20 fps**, ~1.0 Mbps; `<video>.videoWidth = 1920` |
| Live switch to 720p (receiver) | **1280×720 @ 20 fps** |
| 10 concurrent viewers, small players | every viewer **960×540 @ 20 fps**, ~0.45 Mbps each; host's 1080p layer paused by dynacast (0 fps) because no viewer needed it |
| 11th viewer | `409 ROOM_FULL` |
| Stream audio at viewer / voice at host | non-silent signal measured with an AnalyserNode (RMS > 0.01 / > 0.005) |
| Network drop (8 s offline) | stream resumed, 1 `<video>`, same number of audio elements |

**Why 20 fps and not 30:** Chromium's synthetic screen source itself produces
20 frames per second (measured directly with `requestVideoFrameCallback`, even
though its settings report 30). The pipeline delivered every frame the source
produced (20 sent / 19–20 received). A real screen provides up to the 30 fps the
presets request; **30 fps on real content was not measured in this environment.**
Bitrates are low because the synthetic picture is simple; real film content uses
up to the preset cap (5 Mbps at 1080p).

### What the tests do *not* prove

- Performance on real networks (all traffic was localhost; no packet loss/latency
  shaping beyond the offline test). 1080p over the internet depends on the host's
  upload — see the 1080p preset's ~7 Mbps requirement.
- Real system-audio capture from an OS (the synthetic source stands in for it).
- The **speaking indicator** with real voices: it is driven by the media server's audio-level
  detection (earlier by LiveKit's active-speaker detection). With Chromium's synthetic tone it fired in one run
  and not another (noise suppression largely removes a steady tone), so the
  suite asserts the received audio level instead and records the indicator as an
  annotation.
- Firefox / Safari, mobile browsers, and 10 viewers at the full 1080p layer at once
  (the 10-viewer test used small players, so the SFU served the 540p layer).

### Issues found by the tests and fixed

1. Private room pages returned HTTP 200 (streamed) before `notFound()` → loading
   boundary removed, now 404.
2. Server logged false "LiveKit unavailable" errors when broadcasting to rooms with
   nobody connected (LiveKit replies 503 "no response from servers") → treated as
   "room not active".
3. Speaking-indicator assertion flaky with synthetic audio → replaced with a
   measured-audio assertion (see above).
4. Unmuted microphone icon was announced to screen readers as "Speaking" → now
   "Microphone on".
5. On phones the host's share prompt overflowed the stage and the control bar
   clipped the Leave button → container-query sizing, compact controls.
6. Docker image build type-checked the Playwright config (test helpers are not in
   the image) → test-runner configs excluded from the Docker context.
7. In the container, Auth.js redirect URLs used the bind address
   (`http://0.0.0.0:3000`) → `AUTH_URL` documented and set in docker-compose.

### Container smoke test

`docker build` (runner + migrator targets) → `migrator` against Postgres reported
"1 migration found" and applied nothing new → app container: `/api/health` OK
(database + LiveKit), `/` and `/login` 200, anonymous `/api/rooms` 401, a
credentials sign-in attempt exercised raw SQL + Prisma model queries + bcrypt and
returned `invalid_credentials`; process runs as non-root user `nextjs`.
