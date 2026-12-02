import type { VideoLayers } from "../protocol";

/**
 * Which simulcast layer a viewer should receive for a video drawn in a box of
 * `box` CSS pixels: the smallest layer at least as tall as the video really
 * appears on screen (never upscaled — shared screens carry text and films), so a
 * thumbnail gets the light layer and a big or fullscreen view the sharp one.
 * 0 = lowest layer.
 */
export function pickSpatialLayer(layers: VideoLayers, box: { width: number; height: number }, pixelRatio = 1): number {
  const top = layers.scales.length - 1;
  if (top <= 0 || box.width <= 0 || box.height <= 0) return 0;
  // object-fit: contain — the video is limited by the box's width or its height.
  const aspect = layers.width / layers.height;
  const shownHeight = Math.min(box.height, box.width / aspect) * pixelRatio;
  for (let i = 0; i <= top; i++) {
    if (layers.height / layers.scales[i] >= Math.round(shownHeight)) return i;
  }
  return top;
}
