# WatchTogether — Desktop app

`desktop/` is the Windows desktop app (it also builds for macOS/Linux, untested). It
is a native shell around the same web app — one UI codebase, served by the
WatchTogether server — that adds what a browser tab cannot do well:

- **Theater** — the host plays a **movie file** (built-in player) or a **website** in
  an app window that is captured *directly from Chromium's compositor*: up to the
  display's refresh rate, with only the movie's own sound (no voice-chat echo, no
  notification pings).
- **Native share picker** — every screen and window with live thumbnails, instead
  of the browser's dialog, and **system audio** for screens/windows on Windows
  (the app's own audio is excluded, so viewers don't hear their voices echoed).
- **Full speed in the background** — no throttling when the app is covered or
  minimised (the sharer is usually looking at the Theater, not the app).
- **No server address to type**: the production address is built in
  (`desktop/src/main/config.ts`) — the app opens straight to sign in / sign up. If the
  server can't be reached it shows "Can't connect" with **Retry**, and retries by itself
  (3 s, 5 s, 10 s… and as soon as the network comes back).
- No "click to enable audio" step, voice that stays connected while you browse.

## Why this stack

| Option | Verdict |
|---|---|
| **Electron + TypeScript** (chosen) | Ships its own Chromium, so the whole media stack is the same C++ WebRTC engine (libwebrtc, hardware encoders) the web app already uses — on every PC, at a known version. Gives the main process control of capture (`setDisplayMediaRequestHandler`, `desktopCapturer`, WebContents capture, Windows loopback audio) and of Chromium switches. Reuses 100 % of the React UI. |
| Tauri (Rust + system WebView2) | Smaller download, but WebView2 offers no control over capture sources, no system-audio loopback and no Chromium switches — the features this app exists for. |
| Fully native client (Rust/C++ + a native WebRTC library) | The only way past Chromium's own capture limits (see below), but months of work and a second UI. Worth it later only as a small native *capture module*, not a rewrite. |

The language is not the bottleneck: media is already encoded by C++/GPU code. What
matters is which capture path and which encoder are used — that is what the app
controls.

## Architecture

```
 WatchTogether desktop app (Electron)
 ┌──────────────────────────────────────────────────────────────────────┐
 │ Main process (Node, desktop/src/main)                                │
 │  main.ts     window, menu, Chromium switches, permissions, navigation│
 │  trust.ts    which origin is trusted (the connected server only)     │
 │  capture.ts  getSources / selectCaptureSource / display-media handler│
 │  theater.ts  Theater window (sandboxed session, no preload)          │
 │  settings.ts server + window state (userData/settings.json)          │
 └──────────────▲──────────────────────────────▲────────────────────────┘
                │ narrow IPC (validated)        │ captures (compositor frames + audio)
 ┌──────────────┴─────────────────────┐  ┌─────┴──────────────────────────┐
 │ App window (sandboxed renderer)    │  │ Theater window                  │
 │  loads https://<your server>       │  │  static/player.html (file) or   │
 │  preload exposes                   │  │  any https:// website           │
 │  window.watchTogetherDesktop       │  │  partition "persist:theater"    │
 │  (contract: src/lib/desktop/       │  └─────────────────────────────────┘
 │   contract.d.ts)                   │
 └──────────────┬─────────────────────┘
                │ WebRTC (same code as the browser) → our media server → viewers
```

**Share flow:** the web app (when `window.watchTogetherDesktop` exists) opens its own
picker → calls `selectCaptureSource({kind, sourceId, audio})` → calls the standard
`getDisplayMedia()` with its size/fps constraints → the main process answers that
request with the armed source (screen/window + `loopback` audio, or the Theater's
frame + audio). Selections expire after 30 s and are tied to the requesting page.

## Running

```bash
npm run desktop:install   # once (Electron, TypeScript, electron-builder)
npm run desktop           # opens the built-in production address
npm run desktop:dev       # development: --wt-server=http://localhost:3000
npm run desktop:shortcut  # Desktop + Start-menu shortcut "WatchTogether" (Windows)
```

From `desktop/`: `npm run build` (tsc), `npm test` (unit tests), `npm start`,
`npm run dev`, `npm run shortcut`, `npm run dist` / `dist:zip`.

**Shortcut without an installer.** `npm run desktop:shortcut` builds the app, generates
`static/icon.ico` from `static/icon.png` and writes `WatchTogether.lnk` to the Desktop and
the Start menu. The shortcut starts the npm-provided `electron.exe` with `desktop/` as the
app (exactly what `npm run desktop` does) and carries the app's AppUserModelID, so the
window groups under it on the taskbar and pinning works. Smart App Control lets that
`electron.exe` run, unlike a locally built, unsigned `WatchTogether.exe`. The shortcut runs
the compiled `dist/`: after changing the desktop sources, run `npm run desktop` (or the
shortcut script) once to rebuild; moving the project folder needs the script re-run.

## Packaging

`npm run desktop:dist` builds `desktop/release/WatchTogether-Setup-<version>.exe`
(NSIS, per-user install, Start-menu + desktop shortcut); `npm --prefix desktop run
dist:zip` builds a portable zip. Electron fuses are set (no `RunAsNode`, no
`NODE_OPTIONS`/`--inspect`, cookie encryption, asar integrity, asar-only loading).

**Code signing is required to distribute.** Unsigned builds trigger the SmartScreen
"Windows protected your PC" prompt, and on PCs with **Smart App Control** enforced
(new Windows 11 installs) Windows refuses to run them at all — on such a PC even
the NSIS step fails, because it runs the freshly built uninstaller. Sign with a
code-signing certificate or Azure Trusted Signing (`win.azureSignOptions` in
`electron-builder.yml`). Development runs (`npm run desktop`) use Electron's own
signed runtime and are not affected.

## Measured performance

Measured on the development laptop — Core i5-10500H, Intel UHD 630 + GTX 1650
(hybrid), 1920×1080 @ **120 Hz** — sharer = desktop app in a voice channel (microphone
on, as always), through the local SFU (LiveKit at the time of these measurements; the
browser-side encoder limits below do not depend on the server), to a second member in Chromium. The
Next.js server, the SFU and the viewer ran **on the same laptop**, so real use (viewers
on their own PCs) should do at least this well. Numbers are what the viewer decoded.

| Source | Settings | Result at the viewer |
|---|---|---|
| Theater · website (120 Hz animation) | 720p · 120 fps · Auto (VP8) | **62–69 fps**, ~3 Mbps |
| Theater · website | 1080p · 60 fps · Auto (VP8) | **28–30 fps**, ~2.2 Mbps (CPU-bound encoder) |
| Theater · website | 1080p · 60 fps · H.264 (Quick Sync, single layer) | **2–4 fps**, ~0.5 Mbps — see below |
| Entire screen | 1080p · 120 fps | 14–21 fps (capture-bound) |

What limits each path (all measured):

- **VP8 (default)** — published with a 30 fps lower simulcast layer, so WebRTC's
  bandwidth estimate ramps to several Mbps within seconds even though the share starts
  after the microphone. libvpx needs ~14 ms per 720p frame and ~35 ms per 1080p frame on
  this CPU: 720p reaches 60+ fps, 1080p about 30. A faster CPU raises both.
- **Hardware H.264 — not used.** Chromium uses the GPU H.264 encoder for WebRTC only with
  the `PlatformH264CbpEncoding` feature and only for a single layer. In a voice channel
  (microphone first, screen later) its bandwidth estimate stayed at ~0.7 Mbps and the
  encoder dropped most 1080p frames (~3 fps); with `maintain-framerate` the stream stalled
  and the page crashed. In an audio-free room it reached ~40 fps at 1080p, but voice
  channels always carry audio, so the feature is off and "Auto" means VP8.
- **Degradation** — at 60/120 fps the stream keeps its resolution and lets fps float.
  With `maintain-framerate` a 120 fps stream fell to **320×180** while bandwidth
  estimation ramped up and stayed there for over a minute; `balanced` gave 180p at
  10 fps.
- **Theater capture** — Chromium's compositor capture alone delivers ~98 fps at 1080p on
  this laptop, so the Theater is never the bottleneck.
- **Entire screen / window** — Chromium's desktop capturer may spend at most **50 % of
  one CPU core**; each 1080p grab costs 10–17 ms here (hybrid-GPU laptops copy frames
  between GPUs), which caps it near 30 fps whatever is requested. Getting past this
  needs a native capture module (Windows Graphics Capture → GPU encoder, e.g. in
  Rust) — see *Future work*.

## Security model

- Renderers are sandboxed with context isolation; no Node in any page. The preload
  exposes only the `DesktopBridge` (contract in `src/lib/desktop/contract.d.ts`), and
  the main process re-validates every call: sender must be the **main frame of the
  built-in server's origin** (or the bundled offline screen), inputs are parsed.
- The server address is compiled in. `--wt-server` is honoured only in unpackaged
  development builds, so an installed app can't be pointed at another site through its
  shortcut. The built-in address must be `https://`.
- The app window can only navigate within that server; other links open in the default
  browser. `<webview>` is blocked; new windows are denied.
- Permissions are granted only to that server: microphone (never camera),
  display capture, fullscreen, clipboard write, speaker selection, wake lock.
- The Theater runs in its own partition with no preload and only fullscreen
  permission; downloads are blocked. Websites there cannot reach the app.
- Plain `http://` is accepted only for localhost (capture needs a secure context).

## Future work

- Code signing + auto-update (electron-updater with a release feed).
- Native capture module for full-screen capture above 60 fps (Windows Graphics
  Capture + NVENC/Quick Sync, published to our media server through a native WebRTC library).
- `watchtogether://` links that open a group or channel in the app directly.
- Desktop notifications for messages and invites while the app is in the background.
- macOS: system picker (`useSystemPicker`) and ScreenCaptureKit audio.
