# WatchTogether — Architecture

WatchTogether is a desktop app for hanging out with friends: you add friends by
username, create **groups**, invite friends into them, chat in **text channels**
and talk in **voice channels**, where anyone can **share their screen** (up to
1080p at 120 fps, with sound).

## Overview

```
 WatchTogether app (desktop/ — Electron)          the same UI also runs in Chrome/Edge
 ┌───────────────────────────────────────────────────────────────────────┐
 │ group bar │ sidebar: friends or channels    │ friends / #text / 🔊 voice │
 │           │ voice panel · you (mic, deafen) │                              │
 └────┬──────────────────────┬───────────────────────────┬────────────────┘
      │ HTTPS JSON API       │ Server-Sent Events        │ WebSocket /rtc (signalling)
      │ /api/*               │ /api/events               │ + WebRTC UDP 7882 / TCP 7881
      ▼                      ▼                           ▼
 ┌──────────────────────────────────────────┐     ┌─────────────────────────────┐
 │ Next.js server (App Router)              │     │ media server (media-server/)│
 │  • Auth.js sessions                      │────▶│ our SFU: one room per voice │
 │  • services: friends, groups, channels,  │ API │ channel; forwards packets,  │
 │    invites, messages, voice              │     │ never decodes or re-encodes │
 │  • realtime hub (connections, presence,  │◀────│ webhook (HMAC-signed)       │
 │    who's in which voice channel)         │     └─────────────────────────────┘
 └──────────────┬───────────────────────────┘
                │ Prisma 7 (pg adapter)
                ▼
           PostgreSQL — users · friendships · groups · members · channels · messages · invites
```

**Media never touches the app server or the database.** Voice and screen shares
flow through our media server (see [MEDIA.md](MEDIA.md)); the app server only issues
join tokens and keeps track of
who is in which channel. Text and everything social goes through the API and the
event stream.

## Source layout

```
src/
  app/
    (auth)/login, register    sign-in / sign-up (username chosen here)
    app/                      the app: layout = shell (stays mounted → voice survives navigation)
      page.tsx                Friends home (online · all · pending · group invites · add friend)
      [groupId]/              → first text channel
      [groupId]/[channelId]/  text channel or voice channel
      settings/               profile, password, sessions
    api/
      app                     bootstrap state            events      live event stream (SSE)
      friends[/:id]           list / add / accept / remove
      groups[/:id]            list / create / details / rename / delete
      groups/:id/leave|members/:userId|channels|invites
      channels/:id[/messages] rename / delete / history / post
      invites[/:id][/accept]  pending invites / decline / accept
      voice/token|state       media join token · "I'm in channel X, muted, sharing"
      media/webhook           participant left (crash / network loss), HMAC-signed
      auth/*, users/me/*, health, cron/cleanup
  components/
    app/        shell, group bar, sidebars, friends home, channel views, dialogs, app state
    voice/      voice connection context, voice view (tiles + screen shares), controls
    streaming/  screen-share quality, desktop share picker, audio settings
    ui/         shadcn/ui primitives
  hooks/        screen share controller, video stats, frozen-capture detection…
  lib/
    realtime/   in-process hub (SSE connections, presence, voice state)
    services/   friends, groups (+channels), invites, messages, voice, bootstrap, audience, permissions
    media/      protocol + keys (shared with media-server/), join tokens, control-plane
                gateway; client/ = the browser side (MediaRoom, signalling, layer choice)
    streaming/  quality / fps presets, capture, publish options, media errors
    desktop/    contract + hooks for the desktop app bridge
    validation/ Zod schemas            auth/  Auth.js + session DAL
desktop/        Electron app (see DESKTOP.md)
media-server/   our SFU: rooms, signalling, speaking detection (see MEDIA.md)
prisma/         schema + migrations
tests/          unit · integration (real Postgres) · e2e · media (real media server)
```

## Data model

`prisma/schema.prisma`:

- **User** — `username` (unique, lower-case handle friends use to add you), display `name`, avatar gradient.
- **Friendship** — one row per pair (`pairKey` = sorted ids): `PENDING` (requester → addressee) or `ACCEPTED`.
  Adding someone who already asked you accepts their request.
- **Group** — name, icon gradient, owner. **GroupMember** — `OWNER` or `MEMBER`.
- **Channel** — `TEXT` or `VOICE`, ordered by position. A new group gets `#general` + `General`.
  A group always keeps at least one text channel.
- **ChannelMessage** — text messages (≤ 2000 characters, line breaks kept).
- **GroupInvite** — a member invited one of their **friends**; the friend accepts or declines
  (unanswered invites expire after 30 days).
- **RateLimitBucket** — fixed-window rate limits shared by all instances.

Deleting a user cascades to their friendships, memberships, messages and owned groups;
deleting a group removes its channels, messages and invites.

## Who can do what

All rules are pure functions in `lib/services/permissions.ts` (unit-tested); services
re-check them on every request, with the session user as the actor.

| Action | Who |
|---|---|
| Add friend, accept / decline / remove | anyone / the addressee / either side |
| See a group, read & post messages, join its voice channels, invite **friends** | members (outsiders get 404) |
| Rename / delete the group, create / rename / delete channels, remove members | the owner |
| Leave a group | members (the owner deletes it instead) |

## Real-time

| What | Transport | Source of truth |
|---|---|---|
| Voice, screen video, screen sound | WebRTC tracks through our media server | media server |
| Speaking indicators, muted / paused tracks, who is connected | media server events over its WebSocket | media server |
| Messages, friend requests, invites, group changes, presence, who's in voice | `GET /api/events` (Server-Sent Events) | Postgres + realtime hub |

- The **realtime hub** (`lib/realtime/hub.ts`) holds every open event stream. Events
  go only to people allowed to see them (`services/audience.ts`): group events to that
  group's members, friend events to the two people involved, presence to friends and
  group co-members.
- Small, rare changes say "refetch" (`friends.changed`, `groups.changed`…); messages,
  presence and voice state carry their payload.
- **Presence** = having the app open. A user whose last connection drops stays online
  for 15 s (reloads, reconnects); then friends see them go offline and their voice state
  is cleared.
- **Voice state** ("Alex is in 🔊 General, muted, sharing") is reported by each app
  (`POST /api/voice/state`) and fanned out to the group. It is also cleared on going
  offline, on the media server's `participant_left` webhook, when leaving/removed from the group,
  and when a channel or group is deleted (the media server is told to disconnect them).
- After the stream reconnects, the app re-fetches `/api/app` and re-announces its voice
  state, so nothing is lost across server restarts.
- The hub is in-process: one app server instance. Several instances would need a shared
  bus (Redis pub/sub or Postgres `LISTEN/NOTIFY`) behind `hub.publish` and shared voice
  state — the rest of the server is already stateless.

## Voice channels and screen sharing

Details, protocol and diagrams: **[MEDIA.md](MEDIA.md)**.

- Each voice channel is one room on our media server (room id = channel id, max 25
  people). The join token (`POST /api/voice/token`, members only, 10 min to join) is
  signed with `MEDIA_SECRET` and says who you are and that you may publish your
  **microphone, screen and screen sound** — nothing else. Names and avatars come from
  the token, so nobody can pose as someone else.
- The app keeps **one** media connection in the shell layout (`MediaRoom` in
  `lib/media/client/room.ts`), so you stay in voice while reading other channels; the
  sidebar shows who is in each voice channel, who is muted/deafened and who is **LIVE**.
- Screen sharing reuses the streaming pipeline: resolution presets (480p/720p/1080p) at
  30/60/120 fps, "auto" codec = VP8 with a ≤30 fps simulcast layer (it ramps up reliably
  even though the share starts after the microphone — see DESKTOP.md), `maintain-resolution`
  above 30 fps. In the desktop app the share picker adds the **Theater** (movie file or
  website captured directly, with only its own sound).
- Viewers receive each video only while it is on screen, at the simulcast layer that fits
  its size; the server tells the sharer which layers anyone watches and the rest are
  switched off (nobody watching = nothing encoded).

## Request & authorization flow

1. **Proxy** (`src/proxy.ts`) optimistically redirects visitors without a session cookie
   away from `/app`.
2. **Data Access Layer** (`lib/auth/session.ts`) verifies the Auth.js JWT, loads the user
   and compares `sessionVersion` (bumped on password change / sign-out-everywhere, which
   also closes that user's event streams).
3. **Services** apply the rules above; route handlers never trust client-supplied user ids.
4. **Media authorization** is enforced by the media server from the signed join token.

## Internationalisation

All UI copy lives in `src/lib/i18n/dictionaries/en.ts` (the type source). Adding a locale =
add a dictionary satisfying `Dictionary` and register it. Layout uses logical
(`ms-*`/`me-*`/`start`) utilities, so RTL locales work.
