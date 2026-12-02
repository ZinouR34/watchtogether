import type { types as msc } from "mediasoup-client";
import type { PublishOptions } from "@/lib/media/client/room";
import { SCREEN_AUDIO_BITRATE, usesSimulcast, type QualityPreset, type VideoCodecId } from "./presets";

/** Below this, a "lower" layer is too close to the top one to be worth encoding. */
const MIN_LAYER_SCALE = 1.2;

/**
 * How the host's screen track is published to our media server. One track goes
 * up; the server forwards it to every viewer (no mesh). With simulcast the browser
 * also encodes a lighter copy, so the server can give viewers on a weak connection
 * or with a small window that layer without the host re-encoding anything; layers
 * nobody watches are switched off. High-frame-rate H.264 is published as a single
 * layer so it stays on the GPU encoder (see `usesSimulcast`).
 *
 * `capture` is the size actually captured (a window can be smaller than the preset):
 * layers are scaled from it.
 */
export function screenVideoPublishOptions(
  preset: QualityPreset,
  codec: VideoCodecId,
  capture: { width: number; height: number },
): PublishOptions {
  // No per-layer `priority`: Chromium rejects simulcast layers whose priorities differ
  // ("unimplemented parameter"), and the screen is the only video we send anyway.
  const top: msc.RtpEncodingParameters = { scaleResolutionDownBy: 1, maxBitrate: preset.maxBitrate, maxFramerate: preset.fps };
  const lower: msc.RtpEncodingParameters[] = usesSimulcast(preset, codec)
    ? [...preset.simulcastLayers]
        .sort((a, b) => a.height - b.height)
        .map((layer) => ({ scaleResolutionDownBy: capture.height / layer.height, maxBitrate: layer.maxBitrate, maxFramerate: layer.fps }))
        .filter((layer) => (layer.scaleResolutionDownBy ?? 1) >= MIN_LAYER_SCALE)
    : [];
  const encodings = [...lower, top];
  return {
    encodings,
    codecMimeType: codec === "h264" ? "video/H264" : "video/VP8",
    // Start the bandwidth estimate at 1 Mbps instead of WebRTC's 300 kbps: a share
    // that starts after the microphone ramps up to full quality much faster.
    codecOptions: { videoGoogleStartBitrate: 1000 },
    layers: { width: capture.width, height: capture.height, scales: encodings.map((e) => e.scaleResolutionDownBy ?? 1) },
    degradationPreference: degradationFor(preset),
    // Pausing stops sending but keeps the host's own preview running.
    disableTrackOnPause: false,
  };
}

/**
 * What WebRTC sacrifices when bandwidth or encoder time runs short.
 *
 * - 30 fps: keep motion smooth, let resolution drop first (film default).
 * - 60/120 fps: keep the resolution and let the frame rate float. Measured: with
 *   "maintain-framerate" a 120 fps stream collapses to ~320×180 while bandwidth
 *   estimation ramps up and climbs back very slowly; "balanced" was worse
 *   (180p at 10 fps). Keeping resolution gives a sharp 1080p that gets smoother
 *   as the connection allows.
 */
export function degradationFor(preset: QualityPreset): RTCDegradationPreference {
  return preset.fps > 30 ? "maintain-resolution" : "maintain-framerate";
}

/** Stereo, high-bitrate Opus without DTX — this is film audio, not speech. */
export const screenAudioPublishOptions: PublishOptions = {
  codecOptions: { opusStereo: true, opusDtx: false, opusFec: true, opusMaxAverageBitrate: SCREEN_AUDIO_BITRATE },
  disableTrackOnPause: false,
};
