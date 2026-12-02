import { describe, expect, it } from "vitest";
import { readVideoStats } from "@/hooks/use-video-stats";
import { pickSpatialLayer } from "@/lib/media/client/layers";
import { signalingUrl } from "@/lib/media/client/signaling";

const hd = { width: 1920, height: 1080, scales: [2, 1] };

describe("simulcast layer choice", () => {
  it("gives thumbnails the light layer and big views the sharp one", () => {
    expect(pickSpatialLayer(hd, { width: 200, height: 112 })).toBe(0);
    expect(pickSpatialLayer(hd, { width: 960, height: 540 })).toBe(0);
    // Slightly taller than 540 px: the sharp layer (no upscaling of the light one).
    expect(pickSpatialLayer(hd, { width: 1100, height: 600 })).toBe(1);
    expect(pickSpatialLayer(hd, { width: 1280, height: 720 })).toBe(1);
    expect(pickSpatialLayer(hd, { width: 2560, height: 1300 })).toBe(1);
  });

  it("accounts for letterboxing and high-DPI screens", () => {
    // Very wide box: the 16:9 video is limited by the height.
    expect(pickSpatialLayer(hd, { width: 3000, height: 500 })).toBe(0);
    // Narrow box: limited by the width (600 px wide → 337 px tall).
    expect(pickSpatialLayer(hd, { width: 600, height: 1000 })).toBe(0);
    expect(pickSpatialLayer(hd, { width: 960, height: 540 }, 2)).toBe(1);
  });

  it("handles single-layer and hidden videos", () => {
    expect(pickSpatialLayer({ width: 1920, height: 1080, scales: [1] }, { width: 1920, height: 1080 })).toBe(0);
    expect(pickSpatialLayer(hd, { width: 0, height: 0 })).toBe(0);
  });
});

describe("video stats", () => {
  it("reports the largest sent layer and the total upload rate", () => {
    const report = [
      { type: "outbound-rtp", kind: "video", frameWidth: 960, frameHeight: 540, framesPerSecond: 30, bytesSent: 1_000_000 },
      { type: "outbound-rtp", kind: "video", frameWidth: 1920, frameHeight: 1080, framesPerSecond: 58, bytesSent: 4_000_000, qualityLimitationReason: "bandwidth" },
      { type: "outbound-rtp", kind: "audio", bytesSent: 99 },
    ];
    const first = readVideoStats(report, true, null, 0)!;
    const later = readVideoStats(
      report.map((s) => ({ ...s, bytesSent: (s.bytesSent ?? 0) + 1_250_000 })),
      true,
      first.sample,
      1000,
    )!;
    expect(later.stats).toEqual({ width: 1920, height: 1080, fps: 58, bitrate: 20_000_000, limitation: "bandwidth" });
  });

  it("computes the received frame rate from decoded frames", () => {
    const first = readVideoStats([{ type: "inbound-rtp", kind: "video", frameWidth: 1920, frameHeight: 1080, framesDecoded: 100, bytesReceived: 0 }], false, null, 0)!;
    const later = readVideoStats(
      [{ type: "inbound-rtp", kind: "video", frameWidth: 1920, frameHeight: 1080, framesDecoded: 220, bytesReceived: 1_000_000 }],
      false,
      first.sample,
      2000,
    )!;
    expect(later.stats).toEqual({ width: 1920, height: 1080, fps: 60, bitrate: 4_000_000 });
  });
});

describe("signalling URL", () => {
  it("adds the /rtc path to the configured media URL", () => {
    expect(signalingUrl("ws://localhost:7880")).toBe("ws://localhost:7880/rtc");
    expect(signalingUrl("wss://live.example.com/")).toBe("wss://live.example.com/rtc");
  });
});
