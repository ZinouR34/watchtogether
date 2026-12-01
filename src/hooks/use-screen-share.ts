"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LocalAudioTrack, LocalVideoTrack, RoomEvent, type Room } from "livekit-client";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { captureScreen, checkScreenCaptureSupport, type CapturedScreen } from "@/lib/streaming/capture";
import { classifyMediaError, screenShareErrorMessage } from "@/lib/streaming/media-errors";
import {
  DEFAULT_CODEC,
  DEFAULT_QUALITY,
  DEFAULT_SURFACE,
  isQualityId,
  QUALITY_PRESETS,
  rescaleConstraints,
  type PreferredSurface,
  type QualityId,
  type VideoCodecId,
} from "@/lib/streaming/presets";
import { screenAudioPublishOptions, screenVideoPublishOptions } from "@/lib/streaming/publish-options";
import { useLocalStorageState } from "./use-local-storage-state";

export type ShareStatus = "idle" | "starting" | "live" | "paused";

const isCodec = (v: unknown): v is VideoCodecId => v === "vp8" || v === "h264";
const isSurface = (v: unknown): v is PreferredSurface => v === "monitor" || v === "window" || v === "browser";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";

type Active = { capture: CapturedScreen; video: LocalVideoTrack; audio: LocalAudioTrack | null };

/**
 * Host-side screen sharing controller: capture via getDisplayMedia, publish one
 * screen (+ optional system audio) track to the SFU, pause/resume, live quality
 * and codec switching, and full cleanup on stop / browser "Stop sharing" / disconnect.
 */
export function useScreenShare(room: Room) {
  const t = useT();
  const [quality, setQualityPref] = useLocalStorageState<QualityId>("wt.quality", DEFAULT_QUALITY, isQualityId);
  const [codec, setCodecPref] = useLocalStorageState<VideoCodecId>("wt.codec", DEFAULT_CODEC, isCodec);
  const [surface, setSurface] = useLocalStorageState<PreferredSurface>("wt.surface", DEFAULT_SURFACE, isSurface);
  const [shareAudio, setShareAudio] = useLocalStorageState<boolean>("wt.shareAudio", true, isBool);
  const [status, setStatusState] = useState<ShareStatus>("idle");
  const [switching, setSwitching] = useState(false);
  const [hasAudio, setHasAudio] = useState(false);
  /** What the host actually picked in the browser's picker ("browser" | "window" | "monitor"). */
  const [capturedSurface, setCapturedSurface] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef<Active | null>(null);
  const busyRef = useRef(false);
  const statusRef = useRef<ShareStatus>("idle");
  const startRef = useRef<(surfaceOverride?: PreferredSurface) => Promise<void>>(async () => undefined);
  const setStatus = useCallback((next: ShareStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const releaseCapture = useCallback((active: Active) => {
    active.capture.stream.getTracks().forEach((track) => track.stop());
  }, []);

  const stop = useCallback(async () => {
    const active = activeRef.current;
    activeRef.current = null;
    if (!active) return;
    setStatus("idle");
    setHasAudio(false);
    setCapturedSurface(null);
    const lp = room.localParticipant;
    await Promise.allSettled([
      lp.unpublishTrack(active.video, true),
      active.audio ? lp.unpublishTrack(active.audio, true) : Promise.resolve(),
    ]);
    releaseCapture(active);
  }, [room, releaseCapture, setStatus]);

  /** Stop the current share and reopen the picker pre-set to another source type. */
  const switchSource = useCallback(
    async (next: PreferredSurface) => {
      await stop();
      setSurface(next);
      await startRef.current(next);
    },
    [setSurface, stop],
  );

  const start = useCallback(
    async (surfaceOverride?: PreferredSurface) => {
      if (busyRef.current || activeRef.current) return;
      setError(null);
      const support = checkScreenCaptureSupport();
      if (!support.ok) {
        setError(support.reason === "insecure" ? t.media.insecureContext : t.media.unsupportedBrowser);
        return;
      }

      busyRef.current = true;
      setStatus("starting");
      let capture: CapturedScreen;
      try {
        capture = await captureScreen(QUALITY_PRESETS[quality], surfaceOverride ?? surface, shareAudio);
      } catch (err) {
        busyRef.current = false;
        setStatus("idle");
        setError(screenShareErrorMessage(classifyMediaError(err), t));
        return;
      }

      const active: Active = {
        capture,
        video: new LocalVideoTrack(capture.video, undefined, true),
        audio: capture.audio ? new LocalAudioTrack(capture.audio, undefined, true) : null,
      };
      activeRef.current = active;
      // The browser's own "Stop sharing" button ends the capture track.
      capture.video.addEventListener("ended", () => void stop(), { once: true });

      try {
        await room.localParticipant.publishTrack(active.video, screenVideoPublishOptions(QUALITY_PRESETS[quality], codec));
        if (active.audio) await room.localParticipant.publishTrack(active.audio, screenAudioPublishOptions);
        setHasAudio(!!active.audio);
        setCapturedSurface(capture.surface ?? null);
        setStatus("live");
        if (capture.surface === "window") {
          // Window capture on Windows/macOS usually misses hardware-accelerated video
          // (frozen or black player, ~1 fps) and never carries audio.
          toast.warning(t.controls.windowShareWarning, {
            id: "window-share-warning",
            duration: 30_000,
            action: { label: t.controls.switchToTab, onClick: () => void switchSource("browser") },
          });
        } else if (shareAudio && !active.audio) {
          toast.warning(t.controls.noSystemAudio, { duration: 12_000 });
        }
      } catch (err) {
        console.error("[screen-share] publish failed", err);
        setError(t.media.publishFailed);
        await stop();
      } finally {
        busyRef.current = false;
      }
    },
    [codec, quality, room, setStatus, shareAudio, stop, surface, switchSource, t],
  );

  useEffect(() => {
    startRef.current = start;
  }, [start]);

  const pause = useCallback(async () => {
    const active = activeRef.current;
    if (!active || statusRef.current !== "live") return;
    await Promise.all([active.video.mute(), active.audio?.mute()]);
    setStatus("paused");
  }, [setStatus]);

  const resume = useCallback(async () => {
    const active = activeRef.current;
    if (!active || statusRef.current !== "paused") return;
    await Promise.all([active.video.unmute(), active.audio?.unmute()]);
    setStatus("live");
  }, [setStatus]);

  /** Re-scale the capture and republish the video track with the new encoding. */
  const republish = useCallback(
    async (nextQuality: QualityId, nextCodec: VideoCodecId) => {
      const active = activeRef.current;
      if (!active || busyRef.current) return;
      busyRef.current = true;
      setSwitching(true);
      const wasPaused = statusRef.current === "paused";
      try {
        const preset = QUALITY_PRESETS[nextQuality];
        await active.capture.video.applyConstraints(rescaleConstraints(preset)).catch(() => undefined);
        await room.localParticipant.unpublishTrack(active.video, false);
        const next = new LocalVideoTrack(active.capture.video, undefined, true);
        active.video = next;
        await room.localParticipant.publishTrack(next, screenVideoPublishOptions(preset, nextCodec));
        if (wasPaused) await next.mute();
      } catch (err) {
        console.error("[screen-share] quality switch failed", err);
        setError(t.media.publishFailed);
        await stop();
      } finally {
        busyRef.current = false;
        setSwitching(false);
      }
    },
    [room, stop, t],
  );

  const setQuality = useCallback(
    (next: QualityId) => {
      setQualityPref(next);
      if (activeRef.current) void republish(next, codec);
    },
    [codec, republish, setQualityPref],
  );

  const setCodec = useCallback(
    (next: VideoCodecId) => {
      setCodecPref(next);
      if (activeRef.current) void republish(quality, next);
    },
    [quality, republish, setCodecPref],
  );

  // If the room disconnects, LiveKit drops publications; release the capture too.
  useEffect(() => {
    const onDisconnected = () => {
      const active = activeRef.current;
      activeRef.current = null;
      if (active) releaseCapture(active);
      setStatus("idle");
      setHasAudio(false);
      setCapturedSurface(null);
    };
    room.on(RoomEvent.Disconnected, onDisconnected);
    return () => {
      room.off(RoomEvent.Disconnected, onDisconnected);
    };
  }, [room, releaseCapture, setStatus]);

  // Stop capturing when the component unmounts (e.g. navigating away).
  useEffect(() => {
    return () => {
      const active = activeRef.current;
      activeRef.current = null;
      if (active) releaseCapture(active);
    };
  }, [releaseCapture]);

  return {
    status,
    switching,
    quality,
    codec,
    surface,
    capturedSurface,
    shareAudio,
    hasAudio,
    error,
    clearError: () => setError(null),
    start: () => start(),
    stop,
    pause,
    resume,
    switchSource,
    setQuality,
    setCodec,
    setSurface,
    setShareAudio,
  };
}

export type ScreenShareController = ReturnType<typeof useScreenShare>;
