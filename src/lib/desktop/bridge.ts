"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { DesktopBridge } from "./contract";

export type { CaptureSelection, DesktopBridge, DesktopSource, TheaterInfo } from "./contract";

declare global {
  interface Window {
    /** Present only inside the WatchTogether desktop app (see desktop/). */
    watchTogetherDesktop?: DesktopBridge;
  }
}

export function getDesktopBridge(): DesktopBridge | null {
  return typeof window === "undefined" ? null : (window.watchTogetherDesktop ?? null);
}

const subscribe = () => () => undefined;

/** The desktop app's bridge, or null in a regular browser (and during server rendering). */
export function useDesktopBridge(): DesktopBridge | null {
  return useSyncExternalStore(subscribe, getDesktopBridge, () => null);
}

const COMMON_RATES = [60, 75, 90, 100, 120, 144, 165, 240];

/** Snaps a measured animation-frame rate to the nearest common display refresh rate. */
export function snapRefreshRate(measured: number): number {
  const nearest = COMMON_RATES.reduce((a, b) => (Math.abs(b - measured) < Math.abs(a - measured) ? b : a));
  return Math.abs(nearest - measured) / nearest < 0.08 ? nearest : Math.round(measured);
}

/**
 * Refresh rate of the user's display in Hz: reported by the OS in the desktop
 * app, estimated from requestAnimationFrame in a browser. Null while measuring.
 */
export function useDisplayRefreshRate(): number | null {
  const desktop = useDesktopBridge();
  const [hz, setHz] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (desktop) {
      desktop
        .getDisplayInfo()
        .then((info) => !cancelled && setHz(info.refreshRate))
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }
    let frames = 0;
    let start = 0;
    let handle = 0;
    const tick = (now: number) => {
      if (!start) start = now;
      frames += 1;
      if (now - start < 600) handle = requestAnimationFrame(tick);
      else if (!cancelled) setHz(snapRefreshRate(((frames - 1) * 1000) / (now - start)));
    };
    handle = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(handle);
    };
  }, [desktop]);

  return hz;
}
