"use client";

import { useEffect, useState } from "react";
import type { MediaRoom, RoomTrack } from "@/lib/media/client/room";

export type VideoStats = {
  width: number;
  height: number;
  fps: number;
  /** bits per second */
  bitrate: number;
  /** Sender only: why the encoder is limiting quality ("bandwidth", "cpu"), if it is. */
  limitation?: string;
};

type RtpStats = {
  type: string;
  kind?: string;
  frameWidth?: number;
  frameHeight?: number;
  framesPerSecond?: number;
  framesDecoded?: number;
  bytesSent?: number;
  bytesReceived?: number;
  qualityLimitationReason?: string;
};

type Sample = { bytes: number; frames: number; at: number };

/** Summarise one stats report; `last` is the previous sample (for rates). */
export function readVideoStats(report: Iterable<RtpStats>, local: boolean, last: Sample | null, now: number): { stats: VideoStats; sample: Sample } | null {
  const rtp = [...report].filter((s) => s.type === (local ? "outbound-rtp" : "inbound-rtp") && (s.kind ?? "video") === "video");
  if (rtp.length === 0) return null;
  // The sender has one entry per simulcast layer: describe the largest one sent, count all bytes.
  const top = rtp.reduce((a, b) => ((b.frameWidth ?? 0) > (a.frameWidth ?? 0) ? b : a));
  const bytes = rtp.reduce((sum, s) => sum + (local ? (s.bytesSent ?? 0) : (s.bytesReceived ?? 0)), 0);
  const frames = top.framesDecoded ?? 0;
  const seconds = last && now > last.at ? (now - last.at) / 1000 : 0;
  const bitrate = seconds ? Math.max(0, ((bytes - last!.bytes) * 8) / seconds) : 0;
  const fps = local ? (top.framesPerSecond ?? 0) : seconds ? Math.max(0, (frames - last!.frames) / seconds) : 0;
  const reason = top.qualityLimitationReason;
  return {
    stats: {
      width: top.frameWidth ?? 0,
      height: top.frameHeight ?? 0,
      fps: Math.round(fps),
      bitrate: Math.round(bitrate),
      ...(local && reason && reason !== "none" ? { limitation: reason } : {}),
    },
    sample: { bytes, frames, at: now },
  };
}

/**
 * Polls WebRTC stats for the stream being sent (host) or received (viewer):
 * actual resolution, frame rate and bitrate. This is what the quality badge shows
 * — measured values, not the requested preset.
 */
export function useVideoStats(room: MediaRoom, track: RoomTrack | undefined, intervalMs = 2000): VideoStats | null {
  const [state, setState] = useState<{ id: string; stats: VideoStats } | null>(null);
  const id = track?.id;
  const local = !!track?.isLocal;

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let last: Sample | null = null;

    const poll = async () => {
      try {
        const report = await room.getStats(id);
        if (!report || cancelled) return;
        const result = readVideoStats(report.values() as Iterable<RtpStats>, local, last, performance.now());
        if (!result) return;
        // The first sample has no rates yet; show it only once it does.
        if (last) setState({ id, stats: result.stats });
        last = result.sample;
      } catch {
        // stats are best-effort
      }
    };

    void poll();
    const first = setTimeout(poll, 500);
    const timer = setInterval(poll, intervalMs);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [room, id, local, intervalMs]);

  return state && state.id === id ? state.stats : null;
}

export function formatStats(stats: VideoStats): string {
  const mbps = stats.bitrate > 0 ? ` · ${(stats.bitrate / 1_000_000).toFixed(1)} Mbps` : "";
  return `${stats.height}p · ${stats.fps} fps${mbps}`;
}
