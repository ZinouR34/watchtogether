import { z } from "zod";
import type { MediaMethod, MediaRequests } from "../../src/lib/media/protocol.ts";

/**
 * Every message from a browser is untrusted: requests are validated here before
 * the room touches them. mediasoup then validates the RTP/DTLS objects in depth.
 */

/** mediasoup ids are UUIDs. */
const id = z.string().min(1).max(64);
const json = z.record(z.string(), z.unknown());
const source = z.enum(["mic", "screen", "screen-audio"]);
const layers = z.object({
  width: z.number().int().min(1).max(16_384),
  height: z.number().int().min(1).max(16_384),
  scales: z.array(z.number().min(1).max(32)).min(1).max(4),
});

export const requestSchemas = {
  join: z.object({ token: z.string().min(1).max(4096) }),
  setRtpCapabilities: z.object({ rtpCapabilities: json }),
  createTransport: z.object({ direction: z.enum(["send", "recv"]) }),
  connectTransport: z.object({ transportId: id, dtlsParameters: json }),
  restartIce: z.object({ transportId: id }),
  produce: z.object({
    transportId: id,
    kind: z.enum(["audio", "video"]),
    rtpParameters: json,
    source,
    paused: z.boolean(),
    layers: layers.optional(),
  }),
  closeProducer: z.object({ producerId: id }),
  pauseProducer: z.object({ producerId: id }),
  resumeProducer: z.object({ producerId: id }),
  consume: z.object({ producerId: id }),
  resumeConsumer: z.object({ consumerId: id }),
  pauseConsumer: z.object({ consumerId: id }),
  setConsumerLayer: z.object({ consumerId: id, spatialLayer: z.number().int().min(0).max(3) }),
} satisfies { [M in MediaMethod]: z.ZodType<MediaRequests[M]["params"]> };

export const clientMessageSchema = z.object({
  id: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  method: z.enum(Object.keys(requestSchemas) as [MediaMethod, ...MediaMethod[]]),
  params: z.unknown(),
});

export type ParsedRequest = { [M in MediaMethod]: { id: number; method: M; params: MediaRequests[M]["params"] } }[MediaMethod];

/** A parsed request, or why it was rejected (with the id when one could be read). */
export function parseClientMessage(raw: string): { ok: true; request: ParsedRequest } | { ok: false; id: number | null; error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, id: null, error: "invalid_json" };
  }
  const envelope = clientMessageSchema.safeParse(data);
  if (!envelope.success) {
    const maybeId = (data as { id?: unknown } | null)?.id;
    return { ok: false, id: typeof maybeId === "number" ? maybeId : null, error: "invalid_request" };
  }
  const { id: requestId, method } = envelope.data;
  const params = requestSchemas[method].safeParse(envelope.data.params ?? {});
  if (!params.success) return { ok: false, id: requestId, error: "invalid_params" };
  return { ok: true, request: { id: requestId, method, params: params.data } as ParsedRequest };
}
