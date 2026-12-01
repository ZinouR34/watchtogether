import { app } from "electron";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { originOf } from "./server";

export type WindowState = { x?: number; y?: number; width: number; height: number; maximized: boolean };

export type Settings = {
  /** Origin of the last server the user connected to. */
  server: string | null;
  /** Most recent first, max 6. */
  recentServers: string[];
  window: WindowState;
};

const DEFAULTS: Settings = {
  server: null,
  recentServers: [],
  window: { width: 1360, height: 860, maximized: false },
};

let cache: Settings | null = null;

const settingsFile = () => join(app.getPath("userData"), "settings.json");

function sanitize(raw: unknown): Settings {
  const value = (raw ?? {}) as Partial<Record<keyof Settings, unknown>>;
  const server = typeof value.server === "string" ? originOf(value.server) : null;
  const recentServers = Array.isArray(value.recentServers)
    ? value.recentServers.map((s) => (typeof s === "string" ? originOf(s) : null)).filter((s): s is string => !!s)
    : [];
  const w = (value.window ?? {}) as Partial<Record<keyof WindowState, unknown>>;
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : undefined);
  return {
    server,
    recentServers: [...new Set(recentServers)].slice(0, 6),
    window: {
      x: num(w.x),
      y: num(w.y),
      width: Math.max(960, num(w.width) ?? DEFAULTS.window.width),
      height: Math.max(600, num(w.height) ?? DEFAULTS.window.height),
      maximized: w.maximized === true,
    },
  };
}

export function getSettings(): Settings {
  if (!cache) {
    try {
      cache = sanitize(JSON.parse(readFileSync(settingsFile(), "utf8")));
    } catch {
      cache = sanitize(DEFAULTS);
    }
  }
  return cache;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  cache = sanitize({ ...getSettings(), ...patch });
  const file = settingsFile();
  try {
    mkdirSync(dirname(file), { recursive: true });
    // Write-then-rename so a crash never leaves a half-written file.
    writeFileSync(`${file}.tmp`, JSON.stringify(cache, null, 2));
    renameSync(`${file}.tmp`, file);
  } catch (error) {
    console.error("[settings] could not save", error);
  }
  return cache;
}

export function rememberServer(origin: string): void {
  const recent = [origin, ...getSettings().recentServers.filter((s) => s !== origin)];
  updateSettings({ server: origin, recentServers: recent });
}

export function forgetServer(origin: string): void {
  const s = getSettings();
  updateSettings({
    server: s.server === origin ? null : s.server,
    recentServers: s.recentServers.filter((r) => r !== origin),
  });
}
