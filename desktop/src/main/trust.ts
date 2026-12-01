import type { IpcMainInvokeEvent } from "electron";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { originOf } from "./server";

/**
 * Single source of truth for "which content may talk to the desktop shell".
 * Only two things are trusted: the bundled connect screen (file://) and the
 * WatchTogether server the user connected to. Everything else — other sites,
 * pages in the Theater window — gets no bridge, no permissions, no navigation.
 */

let serverOrigin: string | null = null;

export const staticDir = join(__dirname, "..", "..", "static");
export const connectPageUrl = pathToFileURL(join(staticDir, "connect.html")).href;

export function setServerOrigin(origin: string | null): void {
  serverOrigin = origin;
}

export function getServerOrigin(): string | null {
  return serverOrigin;
}

/**
 * Electron reports origins in different shapes depending on the API
 * ("http://localhost:3000" vs "http://localhost:3000/"), so always compare
 * normalised origins.
 */
export function isTrustedOrigin(origin: string | null | undefined): boolean {
  return !!origin && !!serverOrigin && originOf(origin) === serverOrigin;
}

export function isTrustedUrl(url: string): boolean {
  return isTrustedOrigin(url);
}

export function isConnectPageUrl(url: string): boolean {
  return url.split(/[?#]/, 1)[0] === connectPageUrl;
}

/** Throws unless the IPC call comes from the main frame of the connected server. */
export function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !isTrustedUrl(frame.url)) {
    throw new Error("Untrusted sender");
  }
}

/** Throws unless the IPC call comes from the bundled connect screen. */
export function assertConnectSender(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !isConnectPageUrl(frame.url)) {
    throw new Error("Untrusted sender");
  }
}
