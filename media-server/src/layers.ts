/**
 * "Dynacast": a sharer only encodes the video layers someone is actually watching.
 *
 * Each viewer's consumer is either active (the video is on their screen) or not,
 * and asks for a highest layer that fits their window. The publisher then keeps
 * layers 0…max running and turns the rest off — or stops encoding entirely when
 * nobody is looking (everyone is reading a text channel, say). The lowest layer
 * always stays on while anyone watches: the server falls back to it when a
 * viewer's bandwidth drops.
 */
export type ViewerLayer = { active: boolean; spatialLayer: number };

export function maxWantedLayer(viewers: Iterable<ViewerLayer>, layerCount: number): number | null {
  const top = Math.max(0, layerCount - 1);
  let max: number | null = null;
  for (const viewer of viewers) {
    if (!viewer.active) continue;
    const layer = Math.min(Math.max(0, viewer.spatialLayer), top);
    max = max === null ? layer : Math.max(max, layer);
  }
  return max;
}
