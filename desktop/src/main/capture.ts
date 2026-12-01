import {
  desktopCapturer,
  ipcMain,
  screen,
  webContents,
  type DesktopCapturerSource,
  type DisplayMediaRequestHandlerHandlerRequest,
  type Session,
  type Streams,
  type WebFrameMain,
} from "electron";
import type { CaptureSelection, DesktopDisplayInfo, DesktopSource } from "../../../src/lib/desktop/contract";
import { assertTrustedSender } from "./trust";

/**
 * Native screen capture for the web app.
 *
 * Instead of the browser's share picker, the web app shows its own picker (with
 * thumbnails from `getSources`), tells us what the user picked via
 * `selectCaptureSource`, then calls the standard `getDisplayMedia()` with its
 * size / frame-rate constraints. Our display-media handler answers that call
 * with the armed source:
 *
 * - screen / window → desktopCapturer source + Windows system-audio loopback;
 * - theater → the Theater window's own frames and audio, straight from Chromium's
 *   compositor. This path runs at up to the display refresh rate (≈100 fps on a
 *   120 Hz screen) and carries only the movie's sound, never the voice chat.
 */

const SELECTION_TTL_MS = 30_000;
const pending = new Map<number, { selection: CaptureSelection; expires: number }>();

export type CaptureDeps = {
  /** Media source ids of our own windows, hidden from the picker. */
  ownWindowSourceIds(): string[];
  /** The Theater window's main frame, if it is open. */
  theaterFrame(): WebFrameMain | null;
  isTrustedOrigin(origin: string): boolean;
};

function parseSelection(raw: unknown): CaptureSelection {
  const value = (raw ?? {}) as Record<string, unknown>;
  const audio = value.audio === true;
  if (value.kind === "theater") return { kind: "theater", audio };
  if (value.kind === "source" && typeof value.sourceId === "string" && /^(screen|window):[\w:-]+$/.test(value.sourceId)) {
    return { kind: "source", sourceId: value.sourceId, audio };
  }
  throw new Error("Invalid capture selection");
}

function toDto(source: DesktopCapturerSource): DesktopSource {
  const kind = source.id.startsWith("screen:") ? "screen" : "window";
  return {
    id: source.id,
    name: source.name,
    kind,
    thumbnail: `data:image/jpeg;base64,${source.thumbnail.toJPEG(72).toString("base64")}`,
    appIcon: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.resize({ width: 32 }).toDataURL() : null,
  };
}

export const systemAudioSupported = process.platform === "win32";

export function displayInfo(): DesktopDisplayInfo {
  const rates = screen.getAllDisplays().map((d) => d.displayFrequency || 0);
  const best = Math.max(0, ...rates);
  return { refreshRate: best > 0 ? Math.round(best) : 60 };
}

export function registerCapture(session: Session, deps: CaptureDeps): void {
  ipcMain.handle("wt:capture:display-info", (event) => {
    assertTrustedSender(event);
    return displayInfo();
  });

  ipcMain.handle("wt:capture:sources", async (event) => {
    assertTrustedSender(event);
    const own = new Set(deps.ownWindowSourceIds());
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 400, height: 225 },
      fetchWindowIcons: true,
    });
    return sources.filter((s) => !own.has(s.id) && !s.thumbnail.isEmpty()).map(toDto);
  });

  ipcMain.handle("wt:capture:select", (event, raw: unknown) => {
    assertTrustedSender(event);
    pending.set(event.sender.id, { selection: parseSelection(raw), expires: Date.now() + SELECTION_TTL_MS });
  });

  session.setDisplayMediaRequestHandler((request, callback) => {
    resolveStreams(request, deps).then(
      (streams) => callback(streams),
      (error) => {
        console.error("[capture] display media request failed", error);
        callback(null);
      },
    );
  });
}

function deny(reason: string): null {
  console.warn(`[capture] display media request denied: ${reason}`);
  return null;
}

async function resolveStreams(
  request: DisplayMediaRequestHandlerHandlerRequest,
  deps: CaptureDeps,
): Promise<Streams | null> {
  if (!request.frame) return deny("no requesting frame");
  if (!deps.isTrustedOrigin(request.securityOrigin)) return deny(`untrusted origin ${request.securityOrigin}`);
  const contents = webContents.fromFrame(request.frame);
  if (!contents) return deny("requesting frame has no webContents");
  const armed = pending.get(contents.id);
  pending.delete(contents.id);
  if (!armed || armed.expires < Date.now()) return deny("no source was selected in the app's picker");
  const { selection } = armed;
  const wantAudio = selection.audio && request.audioRequested;

  if (selection.kind === "theater") {
    const frame = deps.theaterFrame();
    if (!frame) return deny("the Theater is not open");
    // enableLocalEcho: the host keeps hearing the movie while it is captured.
    return { video: frame, ...(wantAudio ? { audio: frame, enableLocalEcho: true } : {}) };
  }

  const sources = await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 0, height: 0 } });
  const source = sources.find((s) => s.id === selection.sourceId);
  if (!source) return deny(`source ${selection.sourceId} is gone`);
  return { video: source, ...(wantAudio && systemAudioSupported ? { audio: "loopback" as const } : {}) };
}
