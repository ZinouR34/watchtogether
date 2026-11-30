"use client";

import { useEffect, useState } from "react";
import { LocalVideoTrack, RemoteVideoTrack, type Track } from "livekit-client";

export type VideoStats = {
  width: number;
  height: number;
  fps: number;
  /** bits per second */
  bitrate: number;
  /** Sender only: why the encoder is limiting quality ("bandwidth", "cpu"), if it is. */
  limitation?: string;
};

/**
 * Polls WebRTC stats for the stream being sent (host) or received (viewer):
 * actual resolution, frame rate and bitrate. This is what the quality badge shows
 * — measured values, not the requested preset.
 */
export function useVideoStats(track: Track | undefined, intervalMs = 2000): VideoStats | null {
  const [state, setState] = useState<{ track: Track; stats: VideoStats } | null>(null);

  useEffect(() => {
    if (!track) return;
    let cancelled = false;
    let last: { frames: number; at: number } | null = null;

    const poll = async () => {
      try {
        if (track instanceof RemoteVideoTrack) {
          const s = await track.getReceiverStats();
          if (!s || cancelled) return;
          const now = performance.now();
          const fps = last && now > last.at ? ((s.framesDecoded - last.frames) * 1000) / (now - last.at) : 0;
          last = { frames: s.framesDecoded, at: now };
          setState({
            track,
            stats: {
              width: s.frameWidth ?? 0,
              height: s.frameHeight ?? 0,
              fps: Math.max(0, Math.round(fps)),
              bitrate: track.currentBitrate,
            },
          });
        } else if (track instanceof LocalVideoTrack) {
          const layers = await track.getSenderStats();
          if (cancelled || layers.length === 0) return;
          const top = layers.reduce((a, b) => ((b.frameWidth ?? 0) > (a.frameWidth ?? 0) ? b : a));
          const reason = top.qualityLimitationReason;
          setState({
            track,
            stats: {
              width: top.frameWidth ?? 0,
              height: top.frameHeight ?? 0,
              fps: Math.round(top.framesPerSecond ?? 0),
              bitrate: track.currentBitrate,
              limitation: reason && reason !== "none" ? reason : undefined,
            },
          });
        }
      } catch {
        // stats are best-effort
      }
    };

    const first = setTimeout(poll, 500);
    const id = setInterval(poll, intervalMs);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(id);
    };
  }, [track, intervalMs]);

  return state && state.track === track ? state.stats : null;
}

export function formatStats(stats: VideoStats): string {
  const mbps = stats.bitrate > 0 ? ` · ${(stats.bitrate / 1_000_000).toFixed(1)} Mbps` : "";
  return `${stats.height}p · ${stats.fps} fps${mbps}`;
}
