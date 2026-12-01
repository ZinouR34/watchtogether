/**
 * Screen-share quality presets. Pure data + math so it can be shared by the
 * landing page, the host controls and unit tests.
 *
 * A stream is a resolution preset (480p / 720p / 1080p) at a frame rate
 * (30 / 60 / 120 fps). Each publishes a primary layer plus (for 720p/1080p) a
 * lower simulcast layer capped at 30 fps, so the SFU can serve viewers on weaker
 * connections without asking the host to re-encode. Targets, not guarantees:
 * WebRTC congestion control lowers bitrate/resolution when the host's upload
 * can't keep up, and capture can't exceed the display's refresh rate.
 */
export type QualityId = "480p" | "720p" | "1080p";
export type VideoCodecId = "vp8" | "h264";
/** "auto" picks H.264 (hardware encoders) above 30 fps and VP8 otherwise. */
export type CodecPreference = "auto" | VideoCodecId;
export type FrameRate = 30 | 60 | 120;
export type PreferredSurface = "monitor" | "window" | "browser";

export type SimulcastLayer = { width: number; height: number; maxBitrate: number; fps: number };

export type QualityPreset = {
  id: QualityId;
  label: string;
  width: number;
  height: number;
  fps: number;
  /** Max bitrate of the top layer in bits/s (at the preset's fps). */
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
export const DEFAULT_CODEC: CodecPreference = "auto";

export const FRAME_RATES: readonly FrameRate[] = [30, 60, 120];
export const DEFAULT_FRAME_RATE: FrameRate = 60;
/**
 * Top-layer bitrate relative to 30 fps. More frames need more bits, but not
 * linearly: frames closer together are more alike, so inter-frame prediction
 * gets cheaper (1080p: 5 → 8 → 12 Mbps).
 */
const FPS_BITRATE_FACTOR: Record<FrameRate, number> = { 30: 1, 60: 1.6, 120: 2.4 };
/** Lower simulcast layers stay light and steady for viewers on weak links. */
const LOW_LAYER_MAX_FPS = 30;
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

export function isFrameRate(value: unknown): value is FrameRate {
  return value === 30 || value === 60 || value === 120;
}

export function isCodecPreference(value: unknown): value is CodecPreference {
  return value === "auto" || value === "vp8" || value === "h264";
}

/** The preset for a resolution at a frame rate (bitrates scaled to the fps). */
export function resolvePreset(quality: QualityId, fps: FrameRate): QualityPreset {
  const base = QUALITY_PRESETS[quality];
  return {
    ...base,
    fps,
    maxBitrate: Math.round((base.maxBitrate * FPS_BITRATE_FACTOR[fps]) / 100_000) * 100_000,
    simulcastLayers: base.simulcastLayers.map((layer) => ({ ...layer, fps: Math.min(fps, LOW_LAYER_MAX_FPS) })),
  };
}

/**
 * Concrete codec for a preference. Above 30 fps "auto" uses H.264 when the
 * browser encodes it on the GPU (Intel Quick Sync, NVIDIA NVENC, AMD VCN — see
 * `detectHardwareH264`), which keeps 1080p at 60–120 fps cheap. Without a
 * hardware encoder H.264 means OpenH264 (~30–40 ms per 1080p frame), so VP8 —
 * the faster software encoder — is used instead.
 */
export function resolveCodec(preference: CodecPreference, fps: FrameRate, hardwareH264 = false): VideoCodecId {
  if (preference !== "auto") return preference;
  return fps > 30 && hardwareH264 ? "h264" : "vp8";
}

/**
 * Whether a stream publishes its lower simulcast layer. Chromium encodes H.264
 * simulcast with one *software* encoder per layer (OpenH264: ~40 ms per 1080p
 * frame, i.e. stuck near 20 fps), but a single H.264 layer runs on the GPU
 * encoder. So above 30 fps H.264 goes out as one layer; VP8 keeps simulcast.
 */
export function usesSimulcast(preset: QualityPreset, codec: VideoCodecId): boolean {
  return preset.simulcastLayers.length > 0 && !(codec === "h264" && preset.fps > 30);
}

/**
 * Approximate host upload needed for a preset (all simulcast layers + stereo
 * audio + ~15% RTP/transport overhead), in Mbps rounded to one decimal.
 */
export function estimatedUploadMbps(preset: QualityPreset, withAudio = true, simulcast = true): number {
  const layers = simulcast ? preset.simulcastLayers : [];
  const video = preset.maxBitrate + layers.reduce((sum, l) => sum + l.maxBitrate, 0);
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
