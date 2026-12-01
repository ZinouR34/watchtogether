"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LocalAudioTrack, LocalVideoTrack, RoomEvent, type Room } from "livekit-client";
import { toast } from "sonner";
import { useDesktopBridge } from "@/lib/desktop/bridge";
import { useT } from "@/lib/i18n/client";
import { captureScreen, checkScreenCaptureSupport, type CapturedScreen } from "@/lib/streaming/capture";
import { detectHardwareH264 } from "@/lib/streaming/hardware";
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

type Active = { capture: CapturedScreen; video: LocalVideoTrack; audio: LocalAudioTrack | null };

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
export function useScreenShare(room: Room) {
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
  /** GPU H.264 encoder available? Decides what the "auto" codec picks above 30 fps. */
  const [hardwareH264, setHardwareH264] = useState(false);
  const activeRef = useRef<Active | null>(null);
  const busyRef = useRef(false);
  const statusRef = useRef<ShareStatus>("idle");
  const startRef = useRef<(surfaceOverride?: PreferredSurface) => Promise<void>>(async () => undefined);
  const setStatus = useCallback((next: ShareStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  useEffect(() => {
    let alive = true;
    void detectHardwareH264().then((supported) => alive && setHardwareH264(supported));
    return () => {
      alive = false;
    };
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

      const active: Active = {
        capture: captured,
        video: new LocalVideoTrack(captured.video, undefined, true),
        audio: captured.audio ? new LocalAudioTrack(captured.audio, undefined, true) : null,
      };
      activeRef.current = active;
      // The browser's "Stop sharing" button, or closing the desktop Theater, ends the capture.
      captured.video.addEventListener("ended", () => void stop(), { once: true });

      try {
        const preset = resolvePreset(quality, fps);
        await room.localParticipant.publishTrack(active.video, screenVideoPublishOptions(preset, resolveCodec(codec, fps, hardwareH264)));
        if (active.audio) await room.localParticipant.publishTrack(active.audio, screenAudioPublishOptions);
        setHasAudio(!!active.audio);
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
        } else if (shareAudio && !active.audio) {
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
    [codec, desktop, fps, hardwareH264, quality, room, setStatus, shareAudio, stop, switchSource, t],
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
    async (nextQuality: QualityId, nextFps: FrameRate, nextCodec: CodecPreference) => {
      const active = activeRef.current;
      if (!active || busyRef.current) return;
      busyRef.current = true;
      setSwitching(true);
      const wasPaused = statusRef.current === "paused";
      try {
        const preset = resolvePreset(nextQuality, nextFps);
        await active.capture.video.applyConstraints(rescaleConstraints(preset)).catch(() => undefined);
        await room.localParticipant.unpublishTrack(active.video, false);
        const next = new LocalVideoTrack(active.capture.video, undefined, true);
        active.video = next;
        await room.localParticipant.publishTrack(next, screenVideoPublishOptions(preset, resolveCodec(nextCodec, nextFps, hardwareH264)));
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
    [hardwareH264, room, stop, t],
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
    fps,
    codec,
    /** The codec actually used for `codec` at the current frame rate. */
    effectiveCodec: resolveCodec(codec, fps, hardwareH264),
    /** Whether H.264 is encoded on the GPU here (decides what "auto" picks). */
    hardwareH264,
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
