import { AudioPresets, Track, VideoPreset, type TrackPublishOptions } from "livekit-client";
import type { QualityPreset, VideoCodecId } from "./presets";

/**
 * LiveKit publish options for the host's screen track. One track goes to the SFU,
 * which forwards it to every viewer (no mesh). Simulcast layers let the SFU pick
 * a lower layer per viewer when their bandwidth drops (adaptive bitrate), while
 * dynacast pauses layers nobody is watching.
 */
export function screenVideoPublishOptions(preset: QualityPreset, codec: VideoCodecId): TrackPublishOptions {
  const layers = preset.simulcastLayers.map((l) => new VideoPreset(l.width, l.height, l.maxBitrate, l.fps, "medium"));
  return {
    source: Track.Source.ScreenShare,
    name: "screen",
    videoCodec: codec,
    simulcast: layers.length > 0,
    screenShareEncoding: { maxBitrate: preset.maxBitrate, maxFramerate: preset.fps, priority: "high" },
    screenShareSimulcastLayers: layers,
    // Films: keep motion smooth and let resolution drop first under pressure.
    degradationPreference: "maintain-framerate",
  };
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
