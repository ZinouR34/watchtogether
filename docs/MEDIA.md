# Voice & screen share — our media server

WatchTogether carries voice and screen shares through **its own media server**
(`media-server/`), an SFU (Selective Forwarding Unit): every member sends each of their
tracks **once** to the server, and the server forwards it to everyone else in the voice
channel. Nothing is decoded or re-encoded on the server, so it needs little CPU.

```
  sharer's app                          media server (media-server/)                      viewers' apps
 ┌──────────────┐  WebSocket /rtc   ┌──────────────────────────────────────┐   WebSocket /rtc   ┌──────────────┐
 │ MediaRoom    │◀═════════════════▶│ Session ─▶ Room (one per voice       │◀══════════════════▶│ MediaRoom    │
 │ (lib/media/  │  requests/events  │            channel): members, who    │                    │              │
 │  client)     │                   │            may publish what, who     │                    │              │
 │              │  WebRTC (SRTP)    │            watches what, speaking    │   WebRTC (SRTP)    │              │
 │ mic ─────────┼──────────────────▶│ mediasoup router ── forwards ────────┼───────────────────▶│ <audio>      │
 │ screen ──────┼── 2 layers ──────▶│   packets, picks the layer per ──────┼── 1 layer each ───▶│ <video>      │
 │ screen sound─┼──────────────────▶│   viewer                             │                    │              │
 └──────────────┘  UDP 7882/TCP 7881└───────────▲──────────────┬───────────┘                    └──────────────┘
                                                │ control API  │ webhook "participant_left"
                                                │ (private)    ▼ (HMAC-signed)
                                         ┌──────┴────────────────────┐
                                         │ app server (Next.js)      │ issues join tokens, kicks people
                                         └───────────────────────────┘ removed from a group, closes rooms
```

## What is ours, what is a library

| Layer | Who does it |
|---|---|
| Capture (`getDisplayMedia`, `getUserMedia`), encoding (VP8/H.264/Opus), encryption (DTLS-SRTP), congestion control | The browser's built-in WebRTC — every app uses it, Discord included |
| RTP/SDP plumbing: turning the server's parameters into an `RTCPeerConnection` setup | `mediasoup-client` (browser) |
| Receiving and forwarding packets, simulcast layer switching, bandwidth estimation towards viewers, audio levels | `mediasoup` worker (C++) on the server |
| Rooms, members, join tokens, permissions, signalling protocol, who-receives-what, layer choice, "nobody watches → stop encoding", speaking indicators, duplicate logins, capacity, kicking, webhooks, public-IP discovery (STUN), ICE restarts, device selection, playback, stats | **Our code** — `media-server/src/*`, `src/lib/media/*` |

## Files

| Where | What |
|---|---|
| `src/lib/media/protocol.ts` | The protocol: request/response and event types, shared by browser, app server and media server |
| `src/lib/media/keys.ts` | Join tokens (HS256), webhook signatures, control-API key — all derived from `MEDIA_SECRET` |
| `src/lib/media/tokens.ts`, `gateway.ts` | App server: issue a join token; call the control API |
| `src/app/api/media/webhook/route.ts` | App server: "someone's media connection ended" |
| `src/lib/media/client/room.ts` | Browser: `MediaRoom` — join, publish, receive, layers, speaking, ICE restart, snapshot for React |
| `src/lib/media/client/signaling.ts`, `layers.ts` | Browser: WebSocket request/response; which simulcast layer fits a video's on-screen size |
| `src/components/voice/voice-context.tsx`, `media-elements.tsx` | React: one `MediaRoom` for the app, `<MediaVideo>`, `<RemoteAudio>` |
| `src/hooks/use-screen-share.ts`, `lib/streaming/publish-options.ts` | Screen share: capture, simulcast layers, codec, pause, live quality changes |
| `media-server/src/index.ts` | Start-up: config, public IP, mediasoup worker, one `WebRtcServer` (all media on 2 ports) |
| `media-server/src/session.ts` | One browser's WebSocket: join (token check), requests in order, rate limit, heartbeat |
| `media-server/src/room.ts`, `rooms.ts` | A voice channel: members, transports, producers/consumers, speaking, layers wanted |
| `media-server/src/servers.ts` | Signalling server (`/rtc`) and private control API |
| `media-server/src/validation.ts`, `layers.ts`, `stun.ts`, `webhook.ts`, `config.ts` | Request validation, dynacast rule, STUN client, webhook sender, settings |

## Joining a voice channel

```
app ──POST /api/voice/token──▶ app server: member of the group? channel full?
     ◀── { token, serverUrl } ─  token = signed {user, channel, name, avatar, may publish mic/screen/screen-audio}, 10 min
app ══ WebSocket wss://<media>/rtc ══▶ media server
  join {token}                      → token verified, room opened, others told "peerJoined"
                                    ← router capabilities, everyone already here, who is speaking
  setRtpCapabilities                → what this browser can decode
  createTransport recv              ← ICE/DTLS parameters (one transport carries everything we receive)
  consume {producerId} × N          ← one consumer per track already published (starts paused)
  resumeConsumer (audio)            → voices start; videos start once they are on screen
```

The microphone opens on the first unmute: `createTransport send` → `produce {source: "mic"}`.
Muting pauses it (`pauseProducer`): nothing is sent, and everyone sees the muted icon.

## Screen sharing

- `getDisplayMedia` captures the screen (+ its sound); `produce {source: "screen"}` sends
  **two VP8 layers** (e.g. 1920×1080 at the chosen fps + 960×540 at ≤30 fps), or one
  H.264 layer above 30 fps so it stays on the GPU encoder. `produce {source: "screen-audio"}`
  sends stereo 128 kbps Opus.
- **Viewers only receive a video while it is on screen** (`attachVideo`): leaving the voice
  view pauses that consumer on the server. The size it is drawn at picks the layer
  (`pickSpatialLayer`): a thumbnail gets 540p, the big view 1080p.
- **Dynacast:** the server works out the highest layer anyone is watching and sends the
  sharer `layersWanted`; the sharer switches the other layers off — or stops encoding
  entirely when nobody watches (tested in `tests/media/voice.spec.ts`).
- Pause = `pauseProducer` (viewers see "Paused"); quality/codec change = close the producer
  and produce a new one from the same capture (≈1 s).

## Speaking, muted, live

- Speaking: the server reads the audio level every browser writes into each voice packet
  (an RTP header extension) for all microphones in the room, every 400 ms, and broadcasts
  who is above −60 dBov. It never decodes audio.
- Muted / paused: `producerPaused` events. "LIVE" in the sidebar comes from the app's own
  voice state (`POST /api/voice/state`), which people outside the channel see too.

## Security

- Join tokens are HS256-signed with a key derived from `MEDIA_SECRET`; the header must match
  exactly (no `alg: none`), they expire after 10 minutes and name one room and one person.
  The server only lets a member publish the sources in their token, one track each, of the
  right kind. Names and avatars come from the token.
- Every WebSocket message is size-limited (256 KB), validated (zod) and rate-limited
  (300 per 10 s); a socket that doesn't join within 10 s is closed; dead sockets are dropped
  by a 15 s ping.
- Same person joining twice (second device, reload) replaces the old connection (`duplicate`).
- The control API listens on a separate private port with a bearer key; the webhook is
  HMAC-signed with a 5-minute replay window. Each use has its own derived key.
- Media is encrypted between each browser and the server (DTLS-SRTP). The server can see
  it while forwarding — like any SFU (this is not end-to-end encryption).

## Running it

- **Locally:** `npm run infra:up` builds and starts it in Docker with Postgres. On this
  Windows PC it must run in Docker: Smart App Control blocks the unsigned native mediasoup
  worker (error 4551). `npm run media:install` installs its packages only for types,
  `npm run media:test` runs its unit tests, `npm run media:logs` follows its log.
- **Production:** the `media` service in `deploy/oracle/docker-compose.yml`. It asks a STUN
  server for the VM's public IP at start-up (`MEDIA_ANNOUNCED_ADDRESS` overrides it).
- **On your PC** ([HOME-SERVER.md](HOME-SERVER.md)): the same service on ports 7891/tcp +
  7892/udp; it re-checks the public IP every 5 minutes (`MEDIA_ADDRESS_RECHECK_SECONDS`)
  and exits when it changed, so Docker restarts it with the new address.
- Settings: see [DEPLOYMENT.md](DEPLOYMENT.md#4-media-server).

## Debugging

| Symptom | Look at |
|---|---|
| "Couldn't connect" toast | `npm run media:logs`; `curl http://localhost:7879/health`; is `MEDIA_SECRET` the same in both places (join fails with `unauthorized`)? |
| Connected, but no sound / black video | ICE can't reach `MEDIA_ANNOUNCED_ADDRESS`:7882/udp (or 7881/tcp): wrong IP, firewall, Oracle security list. `chrome://webrtc-internals` shows the candidate pairs |
| Low quality | The stage badge shows measured resolution / fps / bitrate and why the encoder limits itself (`bandwidth`, `cpu`); see DESKTOP.md for measured encoder limits |
| Speaking ring never lights | Noise suppression removes steady tones (fake devices); real voices work |
| Everything | `MEDIA_LOG_LEVEL=debug` |

## Limits (not built yet)

- **No TURN relay**: networks that only allow web traffic (some schools, offices) can't
  reach UDP 7882 / TCP 7881. A TURN server on TCP 443 would fix it.
- **One mediasoup worker** (one CPU core). Plenty for friends; more would need rooms spread
  over several workers.
- If the WebSocket drops (server restart, long network loss) you leave the channel with a
  toast and join again by hand; short network changes are healed by ICE restarts.
- No end-to-end encryption (see Security).
