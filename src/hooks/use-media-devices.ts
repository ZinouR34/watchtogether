"use client";

import { useEffect, useState } from "react";

/**
 * Microphones or speakers on this computer, kept up to date when devices are
 * plugged in or out. Labels stay empty until the microphone was allowed once.
 */
export function useMediaDevices(kind: "audioinput" | "audiooutput"): MediaDeviceInfo[] {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    const media = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let cancelled = false;
    const load = () => {
      media
        .enumerateDevices()
        .then((list) => {
          if (!cancelled) setDevices(list.filter((d) => d.kind === kind && d.deviceId));
        })
        .catch(() => undefined);
    };
    load();
    media.addEventListener("devicechange", load);
    return () => {
      cancelled = true;
      media.removeEventListener("devicechange", load);
    };
  }, [kind]);

  return devices;
}
