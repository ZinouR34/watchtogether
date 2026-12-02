"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useDesktopBridge } from "@/lib/desktop/bridge";
import { useT } from "@/lib/i18n/client";
import type { MediaRoom } from "@/lib/media/client/room";
import { captureScreen, checkScreenCaptureSupport, type CapturedScreen } from "@/lib/streaming/capture";
import { classifyMediaError, screenShareErrorMessage } from "@/lib/streaming/media-errors";
import {
  DEFAULT_CODEC,
  DEFAULT_FRAME_RATE,
  DEFAULT_QUALITY,
  DEFAULT_SURFACE,
  isCodecPreference,
  isFrameRate,
  isQualityId,
  rescaleConstraints,
  resolveCodec,
  resolvePreset,
  type CodecPreference,
  type FrameRate,
  type PreferredSurface,
  type QualityId,
} from "@/lib/streaming/presets";
import { screenAudioPublishOptions, screenVideoPublishOptions } from "@/lib/streaming/publish-options";
import { useLocalStorageState } from "./use-local-storage-state";

export type ShareStatus = "idle" | "starting" | "live" | "paused";

/** What the host picked in the desktop app's share picker. */
export type DesktopShareChoice = { kind: "source"; sourceId: string; sourceKind: "screen" | "window" } | { kind: "theater" };

const isSurface = (v: unknown): v is PreferredSurface => v === "monitor" || v === "window" || v === "browser";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";

type Active = { capture: CapturedScreen };

/** The size actually captured (a window can be smaller than the preset asked for). */
function capturedSize(track: MediaStreamTrack, fallback: { width: number; height: number }) {
  const { width, height } = track.getSettings();
  return width && height ? { width, height } : fallback;
}

/**
 * Host-side screen sharing controller: capture via getDisplayMedia, publish one
 * screen (+ optional system audio) track to the SFU, pause/resume, live quality,
 * frame-rate and codec switching, and full cleanup on stop / "Stop sharing" /
 * disconnect.
 *
 * In a browser the browser's own picker chooses the source. In the desktop app
 * (`desktop` bridge present) `start()` opens the app's picker instead; the
 * choice is armed in the desktop shell, then the same getDisplayMedia() call runs.
 */
export function useScreenShare(room: MediaRoom) {
  const t = useT();
  const desktop = useDesktopBridge();
  const [quality, setQualityPref] = useLocalStorageState<QualityId>("wt.quality", DEFAULT_QUALITY, isQualityId);
  const [fps, setFpsPref] = useLocalStorageState<FrameRate>("wt.fps", DEFAULT_FRAME_RATE, isFrameRate);
  const [codec, setCodecPref] = useLocalStorageState<CodecPreference>("wt.codec", DEFAULT_CODEC, isCodecPreference);
  const [surface, setSurface] = useLocalStorageState<PreferredSurface>("wt.surface", DEFAULT_SURFACE, isSurface);
  const [shareAudio, setShareAudio] = useLocalStorageState<boolean>("wt.shareAudio", true, isBool);
  const [status, setStatusState] = useState<ShareStatus>("idle");
  const [switching, setSwitching] = useState(false);
  const [hasAudio, setHasAudio] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** What the host actually captured ("browser" | "window" | "monitor"); the desktop Theater reports "browser". */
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
    await Promise.allSettled([room.unpublish("screen"), room.unpublish("screen-audio")]);
    releaseCapture(active);
  }, [room, releaseCapture, setStatus]);

  /** Stop the current share and pick another source (browser: pre-set to `next`). */
  const switchSource = useCallback(
    async (next: PreferredSurface) => {
      await stop();
      if (desktop) {
        setPickerOpen(true);
        return;
      }
      setSurface(next);
      await startRef.current(next);
    },
    [desktop, setSurface, stop],
  );

  /** Capture with `capture()`, then publish the tracks to the room. */
  const begin = useCallback(
    async (capture: () => Promise<CapturedScreen>) => {
      if (busyRef.current || activeRef.current) return;
      setError(null);
      const support = checkScreenCaptureSupport();
      if (!support.ok) {
        setError(support.reason === "insecure" ? t.media.insecureContext : t.media.unsupportedBrowser);
        return;
      }

      busyRef.current = true;
      setStatus("starting");
      let captured: CapturedScreen;
      try {
        captured = await capture();
      } catch (err) {
        busyRef.current = false;
        setStatus("idle");
        setError(screenShareErrorMessage(classifyMediaError(err), t));
        return;
      }

      const active: Active = { capture: captured };
      activeRef.current = active;
      // The browser's "Stop sharing" button, or closing the desktop Theater, ends the capture.
      captured.video.addEventListener("ended", () => void stop(), { once: true });

      try {
        const preset = resolvePreset(quality, fps);
        await room.publish(captured.video, "screen", screenVideoPublishOptions(preset, resolveCodec(codec), capturedSize(captured.video, preset)));
        if (captured.audio) await room.publish(captured.audio, "screen-audio", screenAudioPublishOptions);
        setHasAudio(!!captured.audio);
        setCapturedSurface(captured.surface ?? null);
        setStatus("live");
        if (captured.surface === "window") {
          // Window capture often misses hardware-accelerated video (frozen or black
          // player, ~1 fps) and, in browsers, never carries audio.
          toast.warning(desktop ? t.desktop.windowShareWarning : t.controls.windowShareWarning, {
            id: "window-share-warning",
            duration: 30_000,
            action: {
              label: desktop ? t.desktop.useTheater : t.controls.switchToTab,
              onClick: () => void switchSource("browser"),
            },
          });
        } else if (shareAudio && !captured.audio) {
          toast.warning(desktop ? t.desktop.shareSoundUnavailable : t.controls.noSystemAudio, { duration: 12_000 });
        }
      } catch (err) {
        console.error("[screen-share] publish failed", err);
        setError(t.media.publishFailed);
        await stop();
      } finally {
        busyRef.current = false;
      }
    },
    [codec, desktop, fps, quality, room, setStatus, shareAudio, stop, switchSource, t],
  );

  const start = useCallback(
    async (surfaceOverride?: PreferredSurface) => {
      if (desktop) {
        setError(null);
        setPickerOpen(true);
        return;
      }
      await begin(() => captureScreen(resolvePreset(quality, fps), surfaceOverride ?? surface, shareAudio));
    },
    [begin, desktop, fps, quality, shareAudio, surface],
  );

  /** Desktop app: share what the host picked in the app's own picker. */
  const startDesktop = useCallback(
    async (choice: DesktopShareChoice) => {
      if (!desktop) return;
      setPickerOpen(false);
      await begin(async () => {
        await desktop.selectCaptureSource(
          choice.kind === "theater"
            ? { kind: "theater", audio: shareAudio }
            : { kind: "source", sourceId: choice.sourceId, audio: shareAudio },
        );
        const hint: PreferredSurface = choice.kind === "theater" ? "browser" : choice.sourceKind === "window" ? "window" : "monitor";
        return captureScreen(resolvePreset(quality, fps), hint, shareAudio);
      });
    },
    [begin, desktop, fps, quality, shareAudio],
  );

  useEffect(() => {
    startRef.current = start;
  }, [start]);

  const pause = useCallback(async () => {
    if (!activeRef.current || statusRef.current !== "live") return;
    setStatus("paused");
    await Promise.all([room.setPaused("screen", true), room.setPaused("screen-audio", true)]);
  }, [room, setStatus]);

  const resume = useCallback(async () => {
    if (!activeRef.current || statusRef.current !== "paused") return;
    setStatus("live");
    await Promise.all([room.setPaused("screen", false), room.setPaused("screen-audio", false)]);
  }, [room, setStatus]);

  /** Re-scale the capture and republish the video track with the new encoding (new layers / codec). */
  const republish = useCallback(
    async (nextQuality: QualityId, nextFps: FrameRate, nextCodec: CodecPreference) => {
      const active = activeRef.current;
      if (!active || busyRef.current) return;
      busyRef.current = true;
      setSwitching(true);
      const wasPaused = statusRef.current === "paused";
      try {
        const preset = resolvePreset(nextQuality, nextFps);
        const video = active.capture.video;
        await video.applyConstraints(rescaleConstraints(preset)).catch(() => undefined);
        await room.unpublish("screen");
        await room.publish(video, "screen", screenVideoPublishOptions(preset, resolveCodec(nextCodec), capturedSize(video, preset)));
        if (wasPaused) await room.setPaused("screen", true);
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
      if (activeRef.current) void republish(next, fps, codec);
    },
    [codec, fps, republish, setQualityPref],
  );

  const setFps = useCallback(
    (next: FrameRate) => {
      setFpsPref(next);
      if (activeRef.current) void republish(quality, next, codec);
    },
    [codec, quality, republish, setFpsPref],
  );

  const setCodec = useCallback(
    (next: CodecPreference) => {
      setCodecPref(next);
      if (activeRef.current) void republish(quality, fps, next);
    },
    [fps, quality, republish, setCodecPref],
  );

  // If the room disconnects, its publications are gone; release the capture too.
  useEffect(
    () =>
      room.onDisconnected(() => {
        const active = activeRef.current;
        activeRef.current = null;
        if (active) releaseCapture(active);
        setStatus("idle");
        setHasAudio(false);
        setCapturedSurface(null);
      }),
    [room, releaseCapture, setStatus],
  );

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
    fps,
    codec,
    /** The codec actually used for `codec`. */
    effectiveCodec: resolveCodec(codec),
    surface,
    capturedSurface,
    shareAudio,
    hasAudio,
    error,
    /** Desktop app bridge (null in a browser). */
    desktop,
    pickerOpen,
    setPickerOpen,
    clearError: () => setError(null),
    start: () => start(),
    startDesktop,
    stop,
    pause,
    resume,
    switchSource,
    setQuality,
    setFps,
    setCodec,
    setSurface,
    setShareAudio,
  };
}

export type ScreenShareController = ReturnType<typeof useScreenShare>;
