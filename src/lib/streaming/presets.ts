/**
 * Screen-share quality presets. Pure data + math so it can be shared by the
 * landing page, the host controls and unit tests.
 *
 * Each preset publishes a primary layer plus (for 720p/1080p) a lower simulcast
 * layer, so the SFU can serve viewers on weaker connections without asking the
 * host to re-encode. 1080p30 is a target, not a guarantee: WebRTC congestion
 * control lowers bitrate/resolution when the host's upload can't keep up.
 */
export type QualityId = "480p" | "720p" | "1080p";
export type VideoCodecId = "vp8" | "h264";
export type PreferredSurface = "monitor" | "window" | "browser";

export type SimulcastLayer = { width: number; height: number; maxBitrate: number; fps: number };

export type QualityPreset = {
  id: QualityId;
  label: string;
  width: number;
  height: number;
  fps: number;
  /** Max bitrate of the top layer in bits/s. */
  maxBitrate: number;
  simulcastLayers: SimulcastLayer[];
  bestFor: string;
};

export const SCREEN_AUDIO_BITRATE = 128_000;

export const QUALITY_PRESETS: Record<QualityId, QualityPreset> = {
  "480p": {
    id: "480p",
    label: "480p",
    width: 854,
    height: 480,
    fps: 30,
    maxBitrate: 1_200_000,
    simulcastLayers: [],
    bestFor: "Slow or shared connections",
  },
  "720p": {
    id: "720p",
    label: "720p HD",
    width: 1280,
    height: 720,
    fps: 30,
    maxBitrate: 2_500_000,
    simulcastLayers: [{ width: 640, height: 360, maxBitrate: 500_000, fps: 30 }],
    bestFor: "Most home connections",
  },
  "1080p": {
    id: "1080p",
    label: "1080p Full HD",
    width: 1920,
    height: 1080,
    fps: 30,
    maxBitrate: 5_000_000,
    simulcastLayers: [{ width: 960, height: 540, maxBitrate: 1_200_000, fps: 30 }],
    bestFor: "Fast upload, sharpest detail",
  },
};

export const QUALITY_ORDER: QualityId[] = ["480p", "720p", "1080p"];
export const DEFAULT_QUALITY: QualityId = "1080p";
export const DEFAULT_CODEC: VideoCodecId = "vp8";
/**
 * Pre-selected tab in the browser's share picker. A browser tab is the best source
 * for films: frames come straight from the compositor (smooth video, never a black
 * player) and Chrome/Edge/Brave can include the tab's audio on every OS. Window
 * capture often misses hardware-accelerated video and never includes audio.
 */
export const DEFAULT_SURFACE: PreferredSurface = "browser";

export function isQualityId(value: unknown): value is QualityId {
  return typeof value === "string" && value in QUALITY_PRESETS;
}

/**
 * Approximate host upload needed for a preset (all simulcast layers + stereo
 * audio + ~15% RTP/transport overhead), in Mbps rounded to one decimal.
 */
export function estimatedUploadMbps(preset: QualityPreset, withAudio = true): number {
  const video = preset.maxBitrate + preset.simulcastLayers.reduce((sum, l) => sum + l.maxBitrate, 0);
  const total = (video + (withAudio ? SCREEN_AUDIO_BITRATE : 0)) * 1.15;
  return Math.round(total / 100_000) / 10;
}

/** Constraints passed to getDisplayMedia for a preset (capture is capped, never upscaled). */
export function displayVideoConstraints(preset: QualityPreset, surface: PreferredSurface): MediaTrackConstraints {
  return {
    width: { ideal: preset.width, max: preset.width },
    height: { ideal: preset.height, max: preset.height },
    frameRate: { ideal: preset.fps, max: preset.fps },
    displaySurface: surface,
  } as MediaTrackConstraints;
}

/** Constraints used to re-scale an existing capture when switching quality live. */
export function rescaleConstraints(preset: QualityPreset): MediaTrackConstraints {
  return {
    width: { ideal: preset.width, max: preset.width },
    height: { ideal: preset.height, max: preset.height },
    frameRate: { ideal: preset.fps, max: preset.fps },
  };
}
