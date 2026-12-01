import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  session,
  shell,
  type MenuItemConstructorOptions,
  type PermissionRequest,
  type WebContents,
} from "electron";
import { join } from "node:path";
import { registerCapture, systemAudioSupported } from "./capture";
import { parseServerInput, type ServerTarget } from "./server";
import { forgetServer, getSettings, rememberServer, updateSettings } from "./settings";
import {
  closeTheater,
  onTheaterClosed,
  openTheaterFile,
  openTheaterUrl,
  theaterFrame,
  theaterSourceId,
  theaterState,
} from "./theater";
import {
  assertConnectSender,
  assertTrustedSender,
  connectPageUrl,
  isConnectPageUrl,
  isTrustedOrigin,
  isTrustedUrl,
  setServerOrigin,
  staticDir,
} from "./trust";

// ---------------------------------------------------------------------------
// Chromium switches (must be set before "ready").
// The host usually watches the movie in another window, so the app must keep
// capturing, encoding and rendering at full speed while covered or minimised.
// ---------------------------------------------------------------------------
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
// Let WebRTC use the GPU's H.264 encoder (Intel Quick Sync, NVIDIA NVENC, AMD VCN)
// for the constrained-baseline profile WebRTC negotiates. Without it Chromium
// falls back to the OpenH264 software encoder (~30–40 ms per 1080p frame, i.e.
// ~25 fps); with it 1080p encodes on the GPU and 60–120 fps become possible.
app.commandLine.appendSwitch("enable-features", "PlatformH264CbpEncoding");

app.setAppUserModelId("app.watchtogether.desktop");

const APP_ICON = join(staticDir, "icon.png");
/** Dev/test override: `electron . --wt-server=http://localhost:3000`. */
const serverOverride = app.commandLine.getSwitchValue("wt-server");

let mainWindow: BrowserWindow | null = null;
let connectError: string | null = null;

// --- helpers -----------------------------------------------------------------

function openExternal(url: string): void {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
}

const ignoreAborted = (error: unknown) => {
  if (!String(error).includes("ERR_ABORTED")) console.error("[load]", error);
};

function restoreBounds() {
  const { window: state } = getSettings();
  const bounds = { width: state.width, height: state.height, x: state.x, y: state.y };
  if (bounds.x !== undefined && bounds.y !== undefined) {
    // Drop a saved position that is no longer on any display (monitor unplugged).
    const visible = screen.getAllDisplays().some(({ workArea: a }) => {
      return bounds.x! < a.x + a.width - 100 && bounds.x! + 100 > a.x && bounds.y! >= a.y - 10 && bounds.y! < a.y + a.height - 100;
    });
    if (!visible) {
      bounds.x = undefined;
      bounds.y = undefined;
    }
  }
  return { bounds, maximized: state.maximized };
}

function showConnectScreen(error?: string): void {
  if (!mainWindow) return;
  connectError = error ?? null;
  setServerOrigin(null);
  void mainWindow.loadURL(connectPageUrl).catch(ignoreAborted);
}

function openServer(target: ServerTarget): void {
  if (!mainWindow) return;
  connectError = null;
  setServerOrigin(target.origin);
  rememberServer(target.origin);
  void mainWindow.loadURL(target.url).catch(ignoreAborted);
}

// --- security ------------------------------------------------------------------

const ALLOWED_PERMISSIONS = new Set([
  "media",
  "display-capture",
  "fullscreen",
  "clipboard-sanitized-write",
  "speaker-selection",
  "screen-wake-lock",
]);

function configureMainSession(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback, details: PermissionRequest) => {
    let allowed = ALLOWED_PERMISSIONS.has(permission) && isTrustedUrl(details.requestingUrl);
    if (allowed && permission === "media") {
      // The app only ever asks for the microphone — never the camera.
      const types = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
      allowed = types.every((t) => t === "audio");
    }
    callback(allowed);
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return ALLOWED_PERMISSIONS.has(permission) && isTrustedOrigin(requestingOrigin);
  });

  registerCapture(ses, {
    isTrustedOrigin,
    theaterFrame,
    ownWindowSourceIds: () =>
      [mainWindow && !mainWindow.isDestroyed() ? mainWindow.getMediaSourceId() : null, theaterSourceId()].filter(
        (id): id is string => !!id,
      ),
  });
}

function hardenContents(contents: WebContents): void {
  contents.on("will-attach-webview", (event) => event.preventDefault());
}

function attachContextMenu(contents: WebContents): void {
  contents.on("context-menu", (_event, params) => {
    const items: MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      items.push(
        { role: "cut", enabled: params.editFlags.canCut },
        { role: "copy", enabled: params.editFlags.canCopy },
        { role: "paste", enabled: params.editFlags.canPaste },
        { type: "separator" },
        { role: "selectAll" },
      );
    } else if (params.selectionText.trim()) {
      items.push({ role: "copy" });
    }
    if (/^https?:/i.test(params.linkURL)) {
      items.push({ label: "Copy link address", click: () => clipboard.writeText(params.linkURL) });
    }
    if (items.length > 0) Menu.buildFromTemplate(items).popup();
  });
}

// --- windows -------------------------------------------------------------------

function createMainWindow(): BrowserWindow {
  const { bounds, maximized } = restoreBounds();
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 960,
    minHeight: 600,
    title: "WatchTogether",
    icon: APP_ICON,
    backgroundColor: "#07070b",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, "..", "preload", "preload.js"),
      additionalArguments: [`--wt-version=${app.getVersion()}`, `--wt-system-audio=${systemAudioSupported ? 1 : 0}`],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
      // Viewers hear the stream immediately — no "click to enable audio" step.
      autoplayPolicy: "no-user-gesture-required",
      spellcheck: false,
    },
  });
  if (maximized) win.maximize();
  win.once("ready-to-show", () => win.show());

  const contents = win.webContents;
  contents.on("will-navigate", (event, url) => {
    if (isTrustedUrl(url) || isConnectPageUrl(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  contents.on("will-redirect", (event, url) => {
    if (isTrustedUrl(url) || isConnectPageUrl(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isTrustedUrl(url)) void contents.loadURL(url).catch(ignoreAborted);
    else openExternal(url);
    return { action: "deny" };
  });
  contents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || !isTrustedUrl(url)) return; // -3 = ERR_ABORTED
    showConnectScreen(
      `Couldn't reach ${new URL(url).host} (${description}). Check the address, or ask the host whether the party is still running.`,
    );
  });
  contents.on("render-process-gone", (_event, details) => {
    console.error("[renderer] gone", details.reason);
    if (details.reason !== "clean-exit") contents.reload();
  });
  attachContextMenu(contents);

  win.on("close", () => {
    updateSettings({ window: { ...win.getNormalBounds(), maximized: win.isMaximized() } });
  });
  win.on("closed", () => {
    mainWindow = null;
    closeTheater();
  });
  return win;
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "&File",
      submenu: [
        { label: "Switch server…", accelerator: "CmdOrCtrl+Shift+S", click: () => showConnectScreen() },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "&Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "&View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "&Help",
      submenu: [
        {
          label: "About WatchTogether",
          click: () =>
            void dialog.showMessageBox({
              title: "About WatchTogether",
              message: `WatchTogether ${app.getVersion()}`,
              detail: `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
              icon: APP_ICON,
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- IPC -------------------------------------------------------------------------

function registerIpc(): void {
  // Connect screen
  ipcMain.handle("wt:connect:state", (event) => {
    assertConnectSender(event);
    return { recent: getSettings().recentServers, error: connectError, version: app.getVersion() };
  });
  ipcMain.handle("wt:connect:open", (event, input: unknown) => {
    assertConnectSender(event);
    const result = parseServerInput(String(input ?? ""));
    if (!result.ok) return result;
    openServer(result.target);
    return { ok: true };
  });
  ipcMain.handle("wt:connect:forget", (event, origin: unknown) => {
    assertConnectSender(event);
    if (typeof origin === "string") forgetServer(origin);
    return getSettings().recentServers;
  });

  // Web app
  ipcMain.handle("wt:app:switch-server", (event) => {
    assertTrustedSender(event);
    showConnectScreen();
  });
  ipcMain.handle("wt:theater:open-file", (event) => {
    assertTrustedSender(event);
    return mainWindow ? openTheaterFile(mainWindow) : null;
  });
  ipcMain.handle("wt:theater:open-url", (event, url: unknown) => {
    assertTrustedSender(event);
    return openTheaterUrl(String(url ?? ""));
  });
  ipcMain.handle("wt:theater:close", (event) => {
    assertTrustedSender(event);
    closeTheater();
  });
  ipcMain.handle("wt:theater:state", (event) => {
    assertTrustedSender(event);
    return theaterState();
  });
  onTheaterClosed(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("wt:theater:closed");
  });
}

// --- lifecycle -------------------------------------------------------------------

function start(): void {
  mainWindow = createMainWindow();
  const override = serverOverride ? parseServerInput(serverOverride) : null;
  const saved = getSettings().server;
  if (override?.ok) openServer(override.target);
  else if (saved) openServer({ origin: saved, url: `${saved}/dashboard` });
  else showConnectScreen();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on("web-contents-created", (_event, contents) => hardenContents(contents));
  app.on("window-all-closed", () => app.quit());

  void app.whenReady().then(() => {
    nativeTheme.themeSource = "dark";
    configureMainSession();
    registerIpc();
    buildMenu();
    start();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) start();
    });
  });
}
