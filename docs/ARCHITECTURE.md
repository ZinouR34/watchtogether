# WatchTogether — Architecture

## Overview

```
 Browser (host)                         Browser (viewer ×10)
 ─────────────                          ────────────────────
 getDisplayMedia ─► screen track ─┐    ┌─► <video> (adaptive layer)
 mic ─────────────► voice track  ─┤    ├─► <audio> stream + voices
                                  │    │
                       WebRTC (UDP 7882 / TCP 7881 / TURN)
                                  ▼    │
                        ┌──────────────┴──────┐
                        │   LiveKit SFU        │  one upstream per track,
                        │   (forwards, never   │  fan-out to every viewer,
                        │    transcodes)       │  simulcast layer per viewer
                        └──────┬───────▲───────┘
            Room service API   │       │ webhooks (signed)
            (create, list,     │       │ participant joined/left
             kick, mute,       ▼       │
             sendData)  ┌──────────────┴──────────────────────────┐
                        │ Next.js app (App Router)                 │
                        │  • Pages (RSC)  • Route handlers (/api)  │
                        │  • Auth.js (credentials, JWT session)    │
                        │  • Services: rooms, messages, users      │
                        │  • Token issuer (server-side only)       │
                        └──────────────┬──────────────────────────┘
                                       │ Prisma 7 (pg adapter)
                                       ▼
                                  PostgreSQL
                  users · rooms · memberships · chat · rate limits
```

**Media never touches the app server or the database.** The host publishes exactly
one screen-share video track (with simulcast layers) and, when available, one
system-audio track. The LiveKit SFU forwards them to every viewer. There is no
peer-to-peer mesh: the host's upload cost is constant regardless of viewer count.

## Source layout

```
src/
  app/
    (marketing)/page.tsx        landing page
    (auth)/login, register      auth pages (client forms → Auth.js / API)
    dashboard/                  dashboard, profile, settings (server-guarded layout)
    join/[code]/                invitation landing page
    room/[roomId]/              watch room (server checks access, client connects)
    api/
      auth/[...nextauth]        Auth.js handlers
      auth/register             sign-up
      rooms/…                   CRUD, join, leave, invite, participants, messages
      livekit/token             media token issuer
      livekit/webhook           LiveKit webhook receiver (signature-verified)
      cron/cleanup              housekeeping trigger (Bearer CRON_SECRET)
      users/me…                 profile, password, sign-out-everywhere
      health                    readiness probe (DB + LiveKit)
  components/
    ui/          shadcn/ui primitives (Radix, RTL-ready)
    layout/      headers, logo, user menu
    marketing/   landing page pieces
    dashboard/   room cards, create/join dialogs
    room/        watch room: layout, stage, control bar, sidebar panels
    streaming/   quality + audio popovers, ambient glow
    chat/        chat panel
  hooks/         screen share controller, chat, members, stats, server events…
  lib/
    auth/        Auth.js config, password hashing, session DAL
    db/          Prisma client singleton (lazy)
    livekit/     token grants, SFU control-plane gateway
    services/    rooms, messages, users, cleanup, pure permission rules
    streaming/   quality presets, capture, publish options, media errors
    validation/  Zod schemas
    i18n/        locale config + dictionaries (en; fr/ar planned, RTL-ready)
    api/         route wrapper (CSRF origin check, error mapping), fetch client
  types/         DTOs shared by server and client
prisma/          schema + migrations
tests/           unit, integration, e2e, media
desktop/         Electron desktop app (own package; see DESKTOP.md)
```

## Request & authorization flow

1. **Proxy** (`src/proxy.ts`) optimistically redirects visitors without a session
   cookie away from `/dashboard`, `/room/*`, `/join/*`.
2. **Data Access Layer** (`lib/auth/session.ts → getCurrentUser`) verifies the
   Auth.js JWT, loads the user from Postgres and compares `sessionVersion`
   (bumped on password change / sign-out-everywhere) — revoked sessions die
   immediately even though JWTs are stateless.
3. **Services** re-check every permission with the pure rules in
   `lib/services/permissions.ts` (membership, host-only actions, room status,
   expiry, capacity, chat switch). Route handlers never trust client-supplied
   user ids; the actor is always the session user.
4. **Media authorization** is enforced by the SFU itself through the token grant:
   hosts may publish `screen_share`, `screen_share_audio`, `microphone`; viewers at
   most `microphone` (and none if the host revoked it). Nobody gets
   `canPublishData`, so chat/room events can only originate from the server.

## Real-time channels

| What | Transport | Source of truth |
|---|---|---|
| Screen video / stream audio / voice | LiveKit WebRTC tracks | LiveKit |
| Presence, speaking, connection quality | LiveKit participant events | LiveKit |
| Chat messages | `POST /api/rooms/:id/messages` → persisted → server `sendData` (topic `wt.chat`) | Postgres |
| Room events (settings, kicked, ended) | server `sendData` (topic `wt.room`) | Postgres |

Clients drop any data packet that has a participant sender — only server-originated
packets are accepted.

## Streaming pipeline

- Capture: `navigator.mediaDevices.getDisplayMedia` with the preset's size/fps caps,
  `systemAudio: "include"`, `restrictOwnAudio` (keeps the call's own audio out of the
  capture), `contentHint = "motion"` (film-optimised encoding).
- Publish: `LocalVideoTrack` + `LocalAudioTrack` published with
  `lib/streaming/publish-options.ts`. A stream is a resolution preset (480p/720p/1080p)
  at 30, 60 or 120 fps (`resolvePreset`: top-layer bitrate ×1 / ×1.6 / ×2.4, e.g.
  1080p 5 / 8 / 12 Mbps). Codec "auto" = VP8, or H.264 above 30 fps when
  `mediaCapabilities` reports a power-efficient (GPU) H.264 encoder
  (`lib/streaming/hardware.ts`). Simulcast adds a ≤30 fps lower layer (1080p → 540p,
  720p → 360p) except for H.264 above 30 fps, which goes out as one layer because
  Chromium encodes H.264 simulcast in software. Degradation: `maintain-framerate` at
  30 fps, `maintain-resolution` at 60/120 fps. Stereo Opus music preset without DTX
  for the stream audio.
- Distribution: `dynacast` (host stops encoding unused layers) and
  `adaptiveStream` (each viewer subscribes to the layer that fits its player size;
  fullscreen switches up automatically).
- Quality switch while live: capture is re-constrained via `applyConstraints` and
  the video track is re-published with the new encoding (≈1 s blip).
- Pause/resume: the tracks are muted/unmuted (viewers see a paused overlay).
- Desktop app: when `window.watchTogetherDesktop` exists the host gets the app's own
  picker (screens, windows, the Theater) instead of the browser's; the choice is armed
  in the desktop shell and the same `getDisplayMedia()` call runs. See
  [DESKTOP.md](DESKTOP.md).
- Stats: the badge on the stage shows *measured* WebRTC stats (resolution, fps,
  bitrate, encoder limitation reason), not the requested preset.

## Data model

See `prisma/schema.prisma`. Highlights:

- `Room.inviteCode` — 128-bit random, unique; rotating it revokes old links.
- `RoomParticipant(roomId, userId)` unique — membership; `role`, `canSpeak`,
  `removedAt` (bans re-joining), `leftAt` (maintained by webhooks/leave).
- `RoomMessage` indexed by `(roomId, createdAt)`; cascades with the room.
- `RateLimitBucket` — fixed-window counters shared by all app instances.
- Cascades: deleting a user removes their rooms, memberships and messages;
  deleting a room removes memberships and messages.

## Room lifecycle

`ACTIVE` → (`CLOSED` by host | `EXPIRED` at `expiresAt`). Expiry is applied lazily
on access and by the cleanup job (in-process every 5 min, or `POST /api/cron/cleanup`),
which also broadcasts `room.ended`, deletes the SFU room (disconnecting everyone),
purges ended rooms after 30 days and prunes old rate-limit buckets.

## Capacity

Per-room capacity (1–10 viewers) is checked against **live SFU presence** when a
user joins and again when a media token is issued; a user who is already connected
never counts against themselves. LiveKit additionally enforces a hard cap of 11
participants per room (`max_participants`) as a backstop.

## Internationalisation

All UI copy lives in `src/lib/i18n/dictionaries/en.ts` (the type source). Adding
French or Arabic = add a dictionary satisfying `Dictionary`, register it, move the
locale from `plannedLocales` to `locales`. `<html dir>` comes from
`getDirection(locale)`, and shadcn/ui was initialised with RTL support (logical
`ms-*`/`me-*`/`text-start` utilities are used throughout).
