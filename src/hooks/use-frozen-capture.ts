"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * Detects a capture that is barely producing frames — the typical symptom of
 * sharing a *window* whose video player is drawn on a hardware overlay the
 * capture can't see (frozen/black picture, ~1 fps).
 *
 * Counts frames actually presented by the host's own preview <video> (so it
 * measures the capture itself, independent of encoding or SFU layer choices).
 * Returns the measured fps once it has stayed below `threshold` for
 * `windows` consecutive windows while the tab is visible, otherwise null.
 */
export function useFrozenCapture(
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
  { threshold = 5, windows = 4, windowMs = 2000 } = {},
): number | null {
  const [lowFps, setLowFps] = useState<number | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!enabled || !video || typeof video.requestVideoFrameCallback !== "function") return;

    let frames = 0;
    let streak = 0;
    let cancelled = false;
    let handle = 0;
    const onFrame = () => {
      frames += 1;
      if (!cancelled) handle = video.requestVideoFrameCallback(onFrame);
    };
    handle = video.requestVideoFrameCallback(onFrame);

    const timer = setInterval(() => {
      const fps = (frames * 1000) / windowMs;
      frames = 0;
      // Background tabs don't paint video, which would look like a frozen capture.
      if (document.visibilityState !== "visible") {
        streak = 0;
        setLowFps(null);
        return;
      }
      streak = fps < threshold ? streak + 1 : 0;
      setLowFps(streak >= windows ? Math.round(fps) : null);
    }, windowMs);

    return () => {
      cancelled = true;
      clearInterval(timer);
      video.cancelVideoFrameCallback(handle);
    };
  }, [enabled, threshold, videoRef, windowMs, windows]);

  return enabled ? lowFps : null;
}
