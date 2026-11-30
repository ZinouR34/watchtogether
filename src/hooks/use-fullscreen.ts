"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";

export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [ref]);

  const toggle = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await ref.current?.requestFullscreen({ navigationUI: "hide" });
    } catch {
      // Fullscreen can be refused (e.g. iframe policy); nothing to recover.
    }
  }, [ref]);

  return { isFullscreen, toggle, supported: typeof document !== "undefined" && !!document.fullscreenEnabled };
}
