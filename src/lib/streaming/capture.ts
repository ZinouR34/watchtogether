"use client";

import { displayVideoConstraints, type PreferredSurface, type QualityPreset } from "./presets";

export type CaptureSupport = { ok: true } | { ok: false; reason: "insecure" | "unsupported" };

export function checkScreenCaptureSupport(): CaptureSupport {
  if (typeof window === "undefined") return { ok: false, reason: "unsupported" };
  if (!window.isSecureContext) return { ok: false, reason: "insecure" };
  if (!navigator.mediaDevices?.getDisplayMedia) return { ok: false, reason: "unsupported" };
  return { ok: true };
}

export type CapturedScreen = {
  stream: MediaStream;
  video: MediaStreamTrack;
  audio: MediaStreamTrack | null;
  surface: string | undefined;
};

/**
 * Prompt the host to pick a screen, window or tab via the browser's native picker.
 *
 * - `displaySurface` only *pre-selects* a picker tab; the user always chooses.
 * - System/tab audio is requested when `withAudio` is set. Browsers only provide it
 *   for some surfaces (Chrome/Edge: tabs everywhere, entire screen on Windows &
 *   ChromeOS). Callers must handle `audio === null`.
 * - `restrictOwnAudio` (where supported) keeps our own tab's playback — i.e. the
 *   voice chat — out of the captured system audio, preventing echo for viewers.
 * - DRM-protected video is blacked out by the browser; we never try to bypass it.
 */
export async function captureScreen(
  preset: QualityPreset,
  surface: PreferredSurface,
  withAudio: boolean,
): Promise<CapturedScreen> {
  const options = {
    video: displayVideoConstraints(preset, surface),
    audio: withAudio
      ? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
          sampleRate: 48_000,
          suppressLocalAudioPlayback: false,
          restrictOwnAudio: true,
        }
      : false,
    systemAudio: withAudio ? "include" : "exclude",
    surfaceSwitching: "include",
    selfBrowserSurface: "exclude",
    monitorTypeSurfaces: "include",
    preferCurrentTab: false,
  } as DisplayMediaStreamOptions;

  const stream = await navigator.mediaDevices.getDisplayMedia(options);
  const [video] = stream.getVideoTracks();
  if (!video) {
    stream.getTracks().forEach((t) => t.stop());
    throw new DOMException("No video track captured", "NotFoundError");
  }
  // Optimise the encoder for moving pictures (films) rather than static text.
  video.contentHint = "motion";
  const audio = stream.getAudioTracks()[0] ?? null;
  if (audio) audio.contentHint = "music";

  return { stream, video, audio, surface: (video.getSettings() as { displaySurface?: string }).displaySurface };
}
