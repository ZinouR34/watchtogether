import { app } from "electron";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type WindowState = { x?: number; y?: number; width: number; height: number; maximized: boolean };

/**
 * Local app settings (userData/settings.json). The server address is NOT a setting:
 * it is built into the app (config.ts). Older versions stored `server` and
 * `recentServers` here; those keys are ignored and dropped on the next save.
 */
export type Settings = {
  window: WindowState;
};

const DEFAULTS: Settings = {
  window: { width: 1360, height: 860, maximized: false },
};

let cache: Settings | null = null;

const settingsFile = () => join(app.getPath("userData"), "settings.json");

function sanitize(raw: unknown): Settings {
  const value = (raw ?? {}) as Partial<Record<keyof Settings, unknown>>;
  const w = (value.window ?? {}) as Partial<Record<keyof WindowState, unknown>>;
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : undefined);
  return {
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
