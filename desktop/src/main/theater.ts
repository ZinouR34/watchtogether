import { BrowserWindow, dialog, powerSaveBlocker, session, shell, type WebFrameMain } from "electron";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { TheaterInfo } from "../../../src/lib/desktop/contract";
import { staticDir } from "./trust";

/**
 * The Theater window: where the host plays what they share — a local movie
 * file in the built-in player, or a website. It runs in its own sandboxed
 * session ("persist:theater") with no preload and no access to the app, and
 * is captured directly by capture.ts.
 */

const VIDEO_EXTENSIONS = ["mp4", "m4v", "mkv", "webm", "mov", "ogv", "ogg", "mp3", "m4a", "flac", "wav"];
const PARTITION = "persist:theater";

let theater: BrowserWindow | null = null;
let info: TheaterInfo | null = null;
let wakeLock: number | null = null;
const closedListeners = new Set<() => void>();

export function onTheaterClosed(listener: () => void): void {
  closedListeners.add(listener);
}

export function theaterFrame(): WebFrameMain | null {
  return theater && !theater.isDestroyed() ? theater.webContents.mainFrame : null;
}

export function theaterSourceId(): string | null {
  return theater && !theater.isDestroyed() ? theater.getMediaSourceId() : null;
}

export function theaterState(): TheaterInfo | null {
  return theater && !theater.isDestroyed() ? info : null;
}

let sessionConfigured = false;
function theaterSession() {
  const ses = session.fromPartition(PARTITION);
  if (!sessionConfigured) {
    sessionConfigured = true;
    // Websites in the Theater only get fullscreen; no camera, mic, notifications…
    ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === "fullscreen"));
    ses.setPermissionCheckHandler((_wc, permission) => permission === "fullscreen");
    ses.on("will-download", (event) => event.preventDefault());
  }
  return ses;
}

function ensureWindow(): BrowserWindow {
  if (theater && !theater.isDestroyed()) return theater;
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 480,
    minHeight: 300,
    title: "WatchTogether Theater",
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    show: false,
    icon: join(staticDir, "icon.png"),
    webPreferences: {
      session: theaterSession(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      // Keep decoding/rendering at full rate while the window is covered:
      // it is being captured for the viewers.
      backgroundThrottling: false,
      autoplayPolicy: "no-user-gesture-required",
      spellcheck: false,
    },
  });
  win.removeMenu();
  win.once("ready-to-show", () => win.show());

  const contents = win.webContents;
  // Popups and target=_blank links open in the Theater itself.
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void contents.loadURL(url);
    else if (/^mailto:/i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    // Web mode may browse the web; the file player may not navigate anywhere.
    if (info?.kind !== "web" || !/^https?:/i.test(url)) event.preventDefault();
  });
  contents.on("page-title-updated", (event, title) => {
    event.preventDefault();
    if (info?.kind === "web" && title) {
      info = { ...info, title };
      win.setTitle(`${title} — WatchTogether Theater`);
    }
  });

  win.on("closed", () => {
    theater = null;
    info = null;
    if (wakeLock !== null && powerSaveBlocker.isStarted(wakeLock)) powerSaveBlocker.stop(wakeLock);
    wakeLock = null;
    for (const listener of closedListeners) listener();
  });

  // The screen must not go to sleep in the middle of a movie.
  wakeLock = powerSaveBlocker.start("prevent-display-sleep");
  theater = win;
  return win;
}

export async function openTheaterFile(parent: BrowserWindow): Promise<TheaterInfo | null> {
  const result = await dialog.showOpenDialog(parent, {
    title: "Choose a movie to play in the Theater",
    properties: ["openFile"],
    filters: [
      { name: "Videos", extensions: VIDEO_EXTENSIONS },
      { name: "All files", extensions: ["*"] },
    ],
  });
  const file = result.filePaths[0];
  if (result.canceled || !file) return null;

  const win = ensureWindow();
  const title = basename(file);
  info = { kind: "file", title };
  win.setTitle(`${title} — WatchTogether Theater`);
  await win.loadFile(join(staticDir, "player.html"), { query: { src: pathToFileURL(file).href, title } });
  win.show();
  return info;
}

export async function openTheaterUrl(raw: string): Promise<TheaterInfo> {
  let text = String(raw ?? "").trim();
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) text = `https://${text}`;
  const url = new URL(text);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only web addresses can be opened.");

  const win = ensureWindow();
  info = { kind: "web", title: url.hostname };
  win.setTitle(`${url.hostname} — WatchTogether Theater`);
  await win.loadURL(url.href).catch((error: unknown) => {
    // ERR_ABORTED happens on redirects/SPA navigations and is not a failure.
    if (!String(error).includes("ERR_ABORTED")) throw error;
  });
  win.show();
  return info;
}

export function closeTheater(): void {
  if (theater && !theater.isDestroyed()) theater.close();
}
