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
- **Hardware H.264 encoding** — enables the GPU encoder (Intel Quick Sync, NVIDIA
  NVENC, AMD VCN) that Chromium leaves off for WebRTC, so 1080p at 60+ fps does not
  saturate the CPU.
- **Full speed in the background** — no throttling when the app is covered or
  minimised (the host is usually looking at the Theater, not the room).
- Remembered servers, invite-link pasting, no "click to enable audio" step for viewers.

## Why this stack

| Option | Verdict |
|---|---|
| **Electron + TypeScript** (chosen) | Ships its own Chromium, so the whole media stack is the same C++ WebRTC engine (libwebrtc, hardware encoders) the web app already uses — on every PC, at a known version. Gives the main process control of capture (`setDisplayMediaRequestHandler`, `desktopCapturer`, WebContents capture, Windows loopback audio) and of Chromium switches. Reuses 100 % of the React UI. |
| Tauri (Rust + system WebView2) | Smaller download, but WebView2 offers no control over capture sources, no system-audio loopback and no Chromium switches — the features this app exists for. |
| Fully native client (Rust/C++ + LiveKit Rust SDK) | The only way past Chromium's own capture limits (see below), but months of work and a second UI. Worth it later only as a small native *capture module*, not a rewrite. |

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
                │ WebRTC (same code as the browser) → LiveKit SFU → viewers
```

**Share flow:** the web app (when `window.watchTogetherDesktop` exists) opens its own
picker → calls `selectCaptureSource({kind, sourceId, audio})` → calls the standard
`getDisplayMedia()` with its size/fps constraints → the main process answers that
request with the armed source (screen/window + `loopback` audio, or the Theater's
frame + audio). Selections expire after 30 s and are tied to the requesting page.

## Running

```bash
npm run desktop:install   # once (Electron, TypeScript, electron-builder)
npm run desktop           # connect screen: paste a server address or invite link
npm run desktop:dev       # straight to http://localhost:3000
```

From `desktop/`: `npm run build` (tsc), `npm test` (unit tests), `npm start`,
`npm run dev`, `npm run dist` / `dist:zip`.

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
(hybrid), 1920×1080 @ **120 Hz** — host = desktop app, through the local LiveKit SFU,
to a Chromium viewer. The Next.js server, the SFU and the viewer ran **on the same
laptop**, so real parties (viewers elsewhere) should do at least this well.
Numbers are what the viewer decoded (WebRTC stats).

| Source | Settings | Result at the viewer |
|---|---|---|
| Theater · website (120 Hz animation) | 720p · 120 fps · H.264 (Quick Sync) | **62–66 fps**, 4.4 Mbps, no limit reported |
| Theater · website | 1080p · 120 fps · H.264 (Quick Sync) | **38–42 fps**, 5.5–6.4 Mbps, no limit reported |
| Theater · movie file (60 fps WebM) | 1080p · 120 fps · H.264 (Quick Sync) | 35–39 fps, movie sound received |
| Entire screen | 1080p · 120 fps · H.264 (Quick Sync) | 14–21 fps |
| *Before:* Theater, H.264 simulcast | 1080p · 120 fps (OpenH264 software ×2) | 15–20 fps |

What limits each path (all measured):

- **Hardware encoding** — Chromium only uses the GPU H.264 encoder for WebRTC with the
  `PlatformH264CbpEncoding` feature (the app enables it) and only for a **single
  layer**: simulcast always falls back to OpenH264 (~43 ms per 1080p frame). So above
  30 fps H.264 is published as one layer, and "Auto" chooses H.264 only when
  `mediaCapabilities` reports a power-efficient encoder; otherwise VP8 (software VP8
  at 720p was CPU-limited to ~37 fps here).
- **Degradation** — at 60/120 fps the stream keeps its resolution and lets fps float.
  With `maintain-framerate` a 120 fps stream fell to **320×180** while bandwidth
  estimation ramped up and stayed there for over a minute; `balanced` gave 180p at
  10 fps.
- **Theater capture** — Chromium's compositor capture alone delivers ~98 fps at
  1080p on this laptop; while also encoding on the same iGPU it settles at ~40 fps
  (1080p) / ~65 fps (720p). A desktop GPU or a dedicated encoder chip does better.
- **Entire screen / window** — Chromium's desktop capturer may spend at most **50 % of
  one CPU core**; each 1080p grab costs 10–17 ms here (hybrid-GPU laptops copy frames
  between GPUs), which caps it near 30 fps whatever is requested. Getting past this
  needs a native capture module (Windows Graphics Capture → GPU encoder, e.g. in
  Rust) — see *Future work*.

## Security model

- Renderers are sandboxed with context isolation; no Node in any page. The preload
  exposes only the `DesktopBridge` (contract in `src/lib/desktop/contract.d.ts`), and
  the main process re-validates every call: sender must be the **main frame of the
  connected server's origin** (or the bundled connect screen), inputs are parsed.
- The app window can only navigate within the connected server; other links open in
  the default browser. `<webview>` is blocked; new windows are denied.
- Permissions are granted only to the connected server: microphone (never camera),
  display capture, fullscreen, clipboard write, speaker selection, wake lock.
- The Theater runs in its own partition with no preload and only fullscreen
  permission; downloads are blocked. Websites there cannot reach the app.
- Plain `http://` is accepted only for localhost (capture needs a secure context).

## Future work

- Code signing + auto-update (electron-updater with a release feed).
- Native capture module for full-screen capture above 60 fps (Windows Graphics
  Capture + NVENC/Quick Sync, published through the LiveKit Rust SDK).
- `watchtogether://` invite links that open the app directly.
- macOS: system picker (`useSystemPicker`) and ScreenCaptureKit audio.
