"use client";

/**
 * The exact H.264 format WebRTC negotiates (constrained baseline, as offered by
 * LiveKit). Capability queries must use this string: browsers only report the
 * hardware encoder for the fmtp they would really use.
 */
const WEBRTC_H264 = "video/H264;level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f";

let cached: Promise<boolean> | null = null;

/**
 * Whether this browser encodes WebRTC H.264 on the GPU (Intel Quick Sync, NVIDIA
 * NVENC, AMD VCN). True in the desktop app on most PCs; often false in a plain
 * browser, where H.264 falls back to the slow OpenH264 software encoder.
 */
export function detectHardwareH264(): Promise<boolean> {
  if (!cached) {
    cached = (async () => {
      try {
        if (typeof navigator === "undefined" || !navigator.mediaCapabilities?.encodingInfo) return false;
        const info = await navigator.mediaCapabilities.encodingInfo({
          type: "webrtc",
          video: { contentType: WEBRTC_H264, width: 1920, height: 1080, bitrate: 8_000_000, framerate: 60 },
        });
        return info.supported && info.powerEfficient;
      } catch {
        return false;
      }
    })();
  }
  return cached;
}
