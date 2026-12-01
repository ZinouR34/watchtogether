import { AudioPresets, Track, VideoPreset, type TrackPublishOptions } from "livekit-client";
import { usesSimulcast, type QualityPreset, type VideoCodecId } from "./presets";

/**
 * LiveKit publish options for the host's screen track. One track goes to the SFU,
 * which forwards it to every viewer (no mesh). Simulcast layers let the SFU pick
 * a lower layer per viewer when their bandwidth drops (adaptive bitrate), while
 * dynacast pauses layers nobody is watching. High-frame-rate H.264 is published
 * as a single layer so it stays on the GPU encoder (see `usesSimulcast`).
 */
export function screenVideoPublishOptions(preset: QualityPreset, codec: VideoCodecId): TrackPublishOptions {
  const simulcast = usesSimulcast(preset, codec);
  const layers = simulcast
    ? preset.simulcastLayers.map((l) => new VideoPreset(l.width, l.height, l.maxBitrate, l.fps, "medium"))
    : [];
  return {
    source: Track.Source.ScreenShare,
    name: "screen",
    videoCodec: codec,
    simulcast,
    screenShareEncoding: { maxBitrate: preset.maxBitrate, maxFramerate: preset.fps, priority: "high" },
    screenShareSimulcastLayers: layers,
    degradationPreference: degradationFor(preset),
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

/** Stereo, high-bitrate Opus without DTX/noise processing — this is film audio, not speech. */
export const screenAudioPublishOptions: TrackPublishOptions = {
  source: Track.Source.ScreenShareAudio,
  name: "screen-audio",
  audioPreset: AudioPresets.musicHighQualityStereo,
  forceStereo: true,
  dtx: false,
  red: false,
};
