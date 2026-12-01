import { contextBridge, ipcRenderer } from "electron";
import type { CaptureSelection, DesktopBridge } from "../../../src/lib/desktop/contract";

/**
 * The only bridge between web content and the desktop shell. Every call is a
 * narrow IPC request that the main process re-validates (sender origin, input
 * shape) — nothing from Node or Electron leaks into the page.
 *
 * - On the bundled connect screen (file://) it exposes `watchTogetherConnect`.
 * - On the WatchTogether server it exposes `watchTogetherDesktop` (DesktopBridge).
 */

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length);
}

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("watchTogetherConnect", {
    getState: () => ipcRenderer.invoke("wt:connect:state"),
    open: (input: string) => ipcRenderer.invoke("wt:connect:open", String(input)),
    forget: (origin: string) => ipcRenderer.invoke("wt:connect:forget", String(origin)),
  });
} else {
  const bridge: DesktopBridge = {
    version: arg("wt-version") ?? "0.0.0",
    platform: process.platform,
    systemAudio: arg("wt-system-audio") === "1",
    getDisplayInfo: () => ipcRenderer.invoke("wt:capture:display-info"),
    getSources: () => ipcRenderer.invoke("wt:capture:sources"),
    selectCaptureSource: (selection: CaptureSelection) =>
      ipcRenderer.invoke("wt:capture:select", {
        kind: selection.kind,
        audio: selection.audio === true,
        sourceId: selection.kind === "source" ? String(selection.sourceId) : undefined,
      }),
    theater: {
      openFile: () => ipcRenderer.invoke("wt:theater:open-file"),
      openUrl: (url: string) => ipcRenderer.invoke("wt:theater:open-url", String(url)),
      close: () => ipcRenderer.invoke("wt:theater:close"),
      getState: () => ipcRenderer.invoke("wt:theater:state"),
      onClosed: (listener: () => void) => {
        const handler = () => listener();
        ipcRenderer.on("wt:theater:closed", handler);
        return () => {
          ipcRenderer.removeListener("wt:theater:closed", handler);
        };
      },
    },
    switchServer: () => ipcRenderer.invoke("wt:app:switch-server"),
  };
  contextBridge.exposeInMainWorld("watchTogetherDesktop", bridge);
}
