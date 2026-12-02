/**
 * WatchTogether media protocol, shared by the browser (lib/media/client), the app
 * server (tokens, webhook) and the media server (media-server/).
 *
 * Types only, plus a few constants — no imports — so the media server can load
 * this file directly with Node's TypeScript support.
 *
 *  app ──POST /api/voice/token──▶ signed media token (see keys.ts)
 *  app ══WebSocket /rtc══════════▶ media server   requests ⇄ responses, events ◀
 *  app ──WebRTC (UDP 7882 / TCP 7881)──▶ media server ──▶ every other member
 *
 * mediasoup's own RTP/ICE/DTLS parameter objects travel as opaque JSON (`Json`):
 * mediasoup validates them on the server, mediasoup-client builds them in the browser.
 */

/** What a voice-channel member may publish: their voice, their screen and its sound. */
export type MediaSource = "mic" | "screen" | "screen-audio";
export const MEDIA_SOURCES: readonly MediaSource[] = ["mic", "screen", "screen-audio"];
export type MediaKind = "audio" | "video";

/** The kind of track each source must be. */
export const SOURCE_KIND: Readonly<Record<MediaSource, MediaKind>> = { mic: "audio", screen: "video", "screen-audio": "audio" };

export type Json = Record<string, unknown>;

/**
 * Simulcast layout of a published video: the captured size and, per layer from
 * lowest to highest, how much it is scaled down (2 = half the width and height).
 * Viewers use it to ask for the layer that fits their window.
 */
export type VideoLayers = { width: number; height: number; scales: number[] };

export type ProducerInfo = {
  id: string;
  source: MediaSource;
  kind: MediaKind;
  /** Paused by its publisher: a muted microphone or a paused screen share. */
  paused: boolean;
  layers?: VideoLayers;
};

export type PeerInfo = {
  identity: string;
  name: string;
  username: string;
  avatar: string;
  producers: ProducerInfo[];
};

export type TransportInfo = { id: string; iceParameters: Json; iceCandidates: Json[]; dtlsParameters: Json };

export type ConsumerInfo = { id: string; producerId: string; kind: MediaKind; rtpParameters: Json };

/** Request name → its parameters and its result. */
export type MediaRequests = {
  /** First message on a new socket. */
  join: {
    params: { token: string };
    /** `self` is how others see us (from the token); `peers` are everyone else already here. */
    result: { self: PeerInfo; routerRtpCapabilities: Json; peers: PeerInfo[]; speaking: string[] };
  };
  setRtpCapabilities: { params: { rtpCapabilities: Json }; result: Record<string, never> };
  createTransport: { params: { direction: "send" | "recv" }; result: TransportInfo };
  connectTransport: { params: { transportId: string; dtlsParameters: Json }; result: Record<string, never> };
  restartIce: { params: { transportId: string }; result: { iceParameters: Json } };
  produce: {
    params: { transportId: string; kind: MediaKind; rtpParameters: Json; source: MediaSource; paused: boolean; layers?: VideoLayers };
    result: { id: string };
  };
  closeProducer: { params: { producerId: string }; result: Record<string, never> };
  pauseProducer: { params: { producerId: string }; result: Record<string, never> };
  resumeProducer: { params: { producerId: string }; result: Record<string, never> };
  consume: { params: { producerId: string }; result: ConsumerInfo };
  /** Start (visible) / stop (hidden) receiving a consumer. */
  resumeConsumer: { params: { consumerId: string }; result: Record<string, never> };
  pauseConsumer: { params: { consumerId: string }; result: Record<string, never> };
  /** Highest simulcast layer this viewer needs (0 = lowest). */
  setConsumerLayer: { params: { consumerId: string; spatialLayer: number }; result: Record<string, never> };
};

export type MediaMethod = keyof MediaRequests;

/** Why the media server ended a session. */
export type KickReason = "removed" | "duplicate" | "room_closed" | "room_full" | "server_shutdown";

/** Server → client events. */
export type MediaEvent =
  | { type: "peerJoined"; peer: PeerInfo }
  | { type: "peerLeft"; identity: string }
  | { type: "producerAdded"; identity: string; producer: ProducerInfo }
  | { type: "producerClosed"; identity: string; producerId: string }
  | { type: "producerPaused"; identity: string; producerId: string; paused: boolean }
  /** One of our consumers ended on the server (its producer or transport closed). */
  | { type: "consumerClosed"; consumerId: string }
  /** Everyone whose microphone is currently loud enough to count as speaking. */
  | { type: "speaking"; identities: string[] }
  /**
   * Publisher only: the highest layer anyone is watching of one of our videos
   * (null = nobody is watching, stop encoding it).
   */
  | { type: "layersWanted"; producerId: string; maxSpatialLayer: number | null }
  | { type: "kicked"; reason: KickReason };

/** Wire format. Requests carry an id; the response echoes it. Events carry none. */
export type ClientMessage = { id: number; method: MediaMethod; params: unknown };
export type ServerMessage =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string }
  | { event: MediaEvent };

/** Body of the media server's webhook to the app (signed, see keys.ts). */
export type MediaWebhookEvent = { event: "participant_left"; room: string; identity: string; at: number };

/** Signalling path on the media server (wss://<media host>/rtc). */
export const MEDIA_SIGNAL_PATH = "/rtc";
