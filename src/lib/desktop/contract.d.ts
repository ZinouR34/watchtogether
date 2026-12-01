/**
 * Contract between the WatchTogether web app and the desktop shell (`desktop/`).
 *
 * The desktop app's preload script exposes an object of type `DesktopBridge` as
 * `window.watchTogetherDesktop`. In a normal browser it is undefined and the web
 * app falls back to the browser's own share picker. This file holds types only
 * (a .d.ts is never emitted), so both packages can import it.
 */

export type DesktopSourceKind = "screen" | "window";

export type DesktopSource = {
  /** desktopCapturer id, e.g. "screen:0:0" or "window:132456:0". */
  id: string;
  name: string;
  kind: DesktopSourceKind;
  /** JPEG data URL preview of the source. */
  thumbnail: string;
  /** PNG data URL of the owning app's icon (windows only). */
  appIcon: string | null;
};

/** What the next `getDisplayMedia()` call of the page will capture. */
export type CaptureSelection =
  | { kind: "source"; sourceId: string; audio: boolean }
  | { kind: "theater"; audio: boolean };

/** The in-app Theater window: plays a local movie file or a website, captured directly. */
export type TheaterInfo = { kind: "file" | "web"; title: string };

export type DesktopDisplayInfo = {
  /** Highest refresh rate among connected displays, in Hz (60 when unknown). */
  refreshRate: number;
};

export type DesktopBridge = {
  readonly version: string;
  readonly platform: string;
  /** Whether screen/window sources can include system audio (Windows loopback). */
  readonly systemAudio: boolean;
  getDisplayInfo(): Promise<DesktopDisplayInfo>;
  getSources(): Promise<DesktopSource[]>;
  /** Arms the page's next getDisplayMedia() call with this source (expires after 30 s). */
  selectCaptureSource(selection: CaptureSelection): Promise<void>;
  theater: {
    /** Shows a file dialog and plays the chosen movie. Null when the dialog is cancelled. */
    openFile(): Promise<TheaterInfo | null>;
    openUrl(url: string): Promise<TheaterInfo>;
    close(): Promise<void>;
    getState(): Promise<TheaterInfo | null>;
    /** Called when the Theater window is closed. Returns an unsubscribe function. */
    onClosed(listener: () => void): () => void;
  };
  /** Returns to the desktop app's "connect to a server" screen. */
  switchServer(): Promise<void>;
};
