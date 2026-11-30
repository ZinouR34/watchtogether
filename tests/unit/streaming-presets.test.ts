import { describe, expect, it } from "vitest";
import {
  displayVideoConstraints,
  estimatedUploadMbps,
  isQualityId,
  QUALITY_ORDER,
  QUALITY_PRESETS,
  rescaleConstraints,
} from "@/lib/streaming/presets";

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
