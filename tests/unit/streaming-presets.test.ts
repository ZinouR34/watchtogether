import { describe, expect, it } from "vitest";
import {
  DEFAULT_FRAME_RATE,
  displayVideoConstraints,
  estimatedUploadMbps,
  FRAME_RATES,
  isCodecPreference,
  isFrameRate,
  isQualityId,
  QUALITY_ORDER,
  QUALITY_PRESETS,
  rescaleConstraints,
  resolveCodec,
  resolvePreset,
  usesSimulcast,
} from "@/lib/streaming/presets";
import { degradationFor, screenVideoPublishOptions } from "@/lib/streaming/publish-options";

describe("quality presets", () => {
  it("define 480p, 720p and 1080p at 30 fps", () => {
    expect(QUALITY_ORDER).toEqual(["480p", "720p", "1080p"]);
    expect(QUALITY_PRESETS["1080p"]).toMatchObject({ width: 1920, height: 1080, fps: 30 });
    expect(QUALITY_PRESETS["720p"]).toMatchObject({ width: 1280, height: 720, fps: 30 });
    expect(QUALITY_PRESETS["480p"]).toMatchObject({ height: 480, fps: 30 });
  });

  it("use simulcast for adaptive bitrate on 720p/1080p with lower layers only", () => {
    for (const id of ["720p", "1080p"] as const) {
      const preset = QUALITY_PRESETS[id];
      expect(preset.simulcastLayers.length).toBeGreaterThan(0);
      for (const layer of preset.simulcastLayers) {
        expect(layer.height).toBeLessThan(preset.height);
        expect(layer.maxBitrate).toBeLessThan(preset.maxBitrate);
      }
    }
  });

  it("estimates host upload including layers, audio and overhead", () => {
    expect(estimatedUploadMbps(QUALITY_PRESETS["1080p"])).toBeCloseTo(7.3, 1);
    expect(estimatedUploadMbps(QUALITY_PRESETS["480p"], false)).toBeCloseTo(1.4, 1);
    const ordered = QUALITY_ORDER.map((id) => estimatedUploadMbps(QUALITY_PRESETS[id]));
    expect([...ordered].sort((a, b) => a - b)).toEqual(ordered);
  });

  it("caps capture constraints at the preset (never upscales)", () => {
    const c = displayVideoConstraints(QUALITY_PRESETS["1080p"], "monitor") as Record<string, unknown>;
    expect(c.width).toEqual({ ideal: 1920, max: 1920 });
    expect(c.frameRate).toEqual({ ideal: 30, max: 30 });
    expect(c.displaySurface).toBe("monitor");
    expect(rescaleConstraints(QUALITY_PRESETS["720p"]).height).toEqual({ ideal: 720, max: 720 });
  });

  it("validates ids", () => {
    expect(isQualityId("720p")).toBe(true);
    expect(isQualityId("4k")).toBe(false);
  });
});

describe("frame rates", () => {
  it("offers 30, 60 and 120 fps and defaults to 60", () => {
    expect(FRAME_RATES).toEqual([30, 60, 120]);
    expect(DEFAULT_FRAME_RATE).toBe(60);
    expect(isFrameRate(120)).toBe(true);
    expect(isFrameRate(144)).toBe(false);
    expect(isFrameRate("60")).toBe(false);
  });

  it("scales the top-layer bitrate with fps and keeps lower layers at ≤30 fps", () => {
    expect(resolvePreset("1080p", 30)).toEqual(QUALITY_PRESETS["1080p"]);
    expect(resolvePreset("1080p", 60).maxBitrate).toBe(8_000_000);
    expect(resolvePreset("1080p", 120).maxBitrate).toBe(12_000_000);
    const high = resolvePreset("720p", 120);
    expect(high.fps).toBe(120);
    expect(high.simulcastLayers.every((l) => l.fps === 30)).toBe(true);
    // the base table is never mutated
    expect(QUALITY_PRESETS["720p"].fps).toBe(30);
  });

  it("requests the chosen fps from the capture", () => {
    expect(displayVideoConstraints(resolvePreset("1080p", 120), "browser").frameRate).toEqual({ ideal: 120, max: 120 });
  });

  it("auto is VP8; explicit choices are kept", () => {
    expect(resolveCodec("auto")).toBe("vp8");
    expect(resolveCodec("vp8")).toBe("vp8");
    expect(resolveCodec("h264")).toBe("h264");
    expect(isCodecPreference("auto")).toBe(true);
    expect(isCodecPreference("av1")).toBe(false);
  });
});

describe("publish options", () => {
  it("keeps simulcast except for high-frame-rate H.264 (single layer stays on the GPU encoder)", () => {
    expect(usesSimulcast(resolvePreset("1080p", 30), "h264")).toBe(true);
    expect(usesSimulcast(resolvePreset("1080p", 120), "vp8")).toBe(true);
    expect(usesSimulcast(resolvePreset("1080p", 60), "h264")).toBe(false);
    expect(usesSimulcast(resolvePreset("480p", 30), "vp8")).toBe(false); // 480p has no lower layer
    const single = screenVideoPublishOptions(resolvePreset("1080p", 120), "h264", { width: 1920, height: 1080 });
    expect(single.codecMimeType).toBe("video/H264");
    expect(single.encodings).toHaveLength(1);
    expect(single.encodings?.[0]).toMatchObject({ scaleResolutionDownBy: 1, maxBitrate: 12_000_000, maxFramerate: 120 });
    expect(single.layers).toEqual({ width: 1920, height: 1080, scales: [1] });
  });

  it("scales simulcast layers from the captured size, lowest first", () => {
    const vp8 = screenVideoPublishOptions(resolvePreset("1080p", 60), "vp8", { width: 1920, height: 1080 });
    expect(vp8.codecMimeType).toBe("video/VP8");
    expect(vp8.encodings).toEqual([
      expect.objectContaining({ scaleResolutionDownBy: 2, maxBitrate: 1_200_000, maxFramerate: 30 }),
      expect.objectContaining({ scaleResolutionDownBy: 1, maxBitrate: 8_000_000, maxFramerate: 60 }),
    ]);
    expect(vp8.layers?.scales).toEqual([2, 1]);
    // A small window: the "lower" layer would be nearly the same size, so it is not sent.
    const small = screenVideoPublishOptions(resolvePreset("1080p", 60), "vp8", { width: 1000, height: 600 });
    expect(small.encodings).toHaveLength(1);
  });

  it("keeps resolution at high frame rates and frame rate at 30 fps", () => {
    expect(degradationFor(resolvePreset("1080p", 30))).toBe("maintain-framerate");
    expect(degradationFor(resolvePreset("1080p", 60))).toBe("maintain-resolution");
    expect(screenVideoPublishOptions(resolvePreset("720p", 120), "vp8", { width: 1280, height: 720 }).degradationPreference).toBe(
      "maintain-resolution",
    );
  });

  it("estimates upload without the simulcast layer when it is not sent", () => {
    const p = resolvePreset("1080p", 120);
    expect(estimatedUploadMbps(p, true, false)).toBeLessThan(estimatedUploadMbps(p));
  });
});
