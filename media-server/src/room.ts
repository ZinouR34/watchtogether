import type { types as ms } from "mediasoup";
import {
  SOURCE_KIND,
  type ConsumerInfo,
  type Json,
  type KickReason,
  type MediaEvent,
  type MediaRequests,
  type MediaSource,
  type PeerInfo,
  type ProducerInfo,
  type TransportInfo,
  type VideoLayers,
} from "../../src/lib/media/protocol.ts";
import { maxWantedLayer } from "./layers.ts";
import { log } from "./log.ts";

/** A request the room refuses; `code` goes back to the browser. */
export class MediaError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/** How the room reaches one member's connection. */
export interface PeerLink {
  send(event: MediaEvent): void;
  kick(reason: KickReason): void;
}

type Direction = "send" | "recv";
type TransportData = { direction: Direction };
type ProducerData = { identity: string; source: MediaSource; layers?: VideoLayers };
type ConsumerState = { consumer: ms.Consumer; producerId: string; active: boolean; spatialLayer: number };

export type PeerInit = {
  identity: string;
  name: string;
  username: string;
  avatar: string;
  /** Sources the member's token allows them to publish. */
  allowed: ReadonlySet<MediaSource>;
  link: PeerLink;
};

/** One member connected to a voice channel, with their transports and tracks. */
export class Peer {
  readonly identity: string;
  readonly name: string;
  readonly username: string;
  readonly avatar: string;
  readonly allowed: ReadonlySet<MediaSource>;
  readonly link: PeerLink;
  readonly transports = new Map<string, ms.WebRtcTransport<TransportData>>();
  readonly producers = new Map<string, ms.Producer<ProducerData>>();
  readonly consumers = new Map<string, ConsumerState>();
  rtpCapabilities: ms.RtpCapabilities | null = null;

  constructor(init: PeerInit) {
    this.identity = init.identity;
    this.name = init.name;
    this.username = init.username;
    this.avatar = init.avatar;
    this.allowed = init.allowed;
    this.link = init.link;
  }

  transport(direction: Direction) {
    for (const transport of this.transports.values()) if (transport.appData.direction === direction) return transport;
    return null;
  }

  info(): PeerInfo {
    return {
      identity: this.identity,
      name: this.name,
      username: this.username,
      avatar: this.avatar,
      producers: [...this.producers.values()].map(producerInfo),
    };
  }
}

function producerInfo(producer: ms.Producer<ProducerData>): ProducerInfo {
  const { source, layers } = producer.appData;
  return { id: producer.id, source, kind: producer.kind, paused: producer.paused, ...(layers ? { layers } : {}) };
}

/**
 * Codecs every voice channel offers. Opus for voice and screen sound; VP8 (the
 * default, simulcast) and H.264 constrained baseline (what GPU encoders produce)
 * for screens. Browsers negotiate the subset they support.
 */
export const MEDIA_CODECS: ms.RouterRtpCodecCapability[] = [
  { kind: "audio", mimeType: "audio/opus", clockRate: 48000, channels: 2 },
  { kind: "video", mimeType: "video/VP8", clockRate: 90000, parameters: { "x-google-start-bitrate": 1000 } },
  {
    kind: "video",
    mimeType: "video/H264",
    clockRate: 90000,
    parameters: {
      "packetization-mode": 1,
      "profile-level-id": "42e01f",
      "level-asymmetry-allowed": 1,
      "x-google-start-bitrate": 1000,
    },
  },
];

/** Speaking = microphone louder than this (dBov, 0 = loudest), averaged over the interval. */
const SPEAKING_THRESHOLD_DB = -60;
const SPEAKING_INTERVAL_MS = 400;
/** Give viewers time to subscribe before deciding nobody watches a new video. */
const FIRST_LAYER_CHECK_MS = 3000;
const LAYER_CHECK_DEBOUNCE_MS = 250;

export type RoomOptions = {
  capacity: number;
  webRtcServer: ms.WebRtcServer;
  initialOutgoingBitrate: number;
  maxIncomingBitrate: number;
  /** Someone's connection to the room ended (left, dropped, kicked). */
  onPeerLeft: (roomId: string, identity: string) => void;
  onClosed: (room: Room) => void;
};

/**
 * One voice channel: a mediasoup router that receives each member's tracks once
 * and forwards them to everyone else (an SFU — nothing is decoded or re-encoded).
 */
export class Room {
  readonly id: string;
  private readonly router: ms.Router;
  private readonly observer: ms.AudioLevelObserver;
  private readonly options: RoomOptions;
  private readonly peers = new Map<string, Peer>();
  private speaking: string[] = [];
  /** Last "layers wanted" sent to each video's publisher. */
  private readonly wanted = new Map<string, number | null>();
  private readonly layerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  closed = false;

  static async create(id: string, worker: ms.Worker, options: RoomOptions): Promise<Room> {
    const router = await worker.createRouter({ mediaCodecs: MEDIA_CODECS, appData: { room: id } });
    const observer = await router.createAudioLevelObserver({
      maxEntries: options.capacity,
      threshold: SPEAKING_THRESHOLD_DB,
      interval: SPEAKING_INTERVAL_MS,
    });
    return new Room(id, router, observer, options);
  }

  private constructor(id: string, router: ms.Router, observer: ms.AudioLevelObserver, options: RoomOptions) {
    this.id = id;
    this.router = router;
    this.observer = observer;
    this.options = options;
    observer.on("volumes", (volumes) => {
      this.setSpeaking(volumes.map((v) => (v.producer.appData as ProducerData).identity));
    });
    observer.on("silence", () => this.setSpeaking([]));
  }

  get size() {
    return this.peers.size;
  }

  identities(): string[] {
    return [...this.peers.keys()];
  }

  // ---- membership --------------------------------------------------------------

  /** Add a member. The same person joining again (another device, a reload) replaces their old connection. */
  join(peer: Peer): MediaRequests["join"]["result"] {
    if (this.closed) throw new MediaError("room_closed");
    const existing = this.peers.get(peer.identity);
    if (!existing && this.peers.size >= this.options.capacity) throw new MediaError("room_full");
    if (existing) this.detach(existing);
    // Register the new connection before kicking the old one: the kick runs the old
    // session's cleanup right away, which must not see (and close) an empty room.
    this.peers.set(peer.identity, peer);
    if (existing) existing.link.kick("duplicate");
    this.broadcast({ type: "peerJoined", peer: peer.info() }, peer);
    return {
      self: peer.info(),
      routerRtpCapabilities: this.router.rtpCapabilities as Json,
      peers: [...this.peers.values()].filter((p) => p !== peer).map((p) => p.info()),
      speaking: [...this.speaking],
    };
  }

  /** A member's connection ended. */
  leave(peer: Peer) {
    this.detach(peer);
    // Replaced by a newer connection, already removed, or the whole room is closing.
    if (this.closed || this.peers.get(peer.identity) !== peer) return;
    this.peers.delete(peer.identity);
    this.broadcast({ type: "peerLeft", identity: peer.identity });
    if (this.speaking.includes(peer.identity)) this.setSpeaking(this.speaking.filter((id) => id !== peer.identity));
    this.options.onPeerLeft(this.id, peer.identity);
    this.closeIfEmpty();
  }

  /** Disconnect one member (removed from the group, channel deleted…). */
  kick(identity: string, reason: KickReason): boolean {
    const peer = this.peers.get(identity);
    if (!peer) return false;
    this.leave(peer);
    peer.link.kick(reason);
    return true;
  }

  closeIfEmpty() {
    if (this.peers.size === 0) this.close();
  }

  close(reason?: KickReason) {
    if (this.closed) return;
    this.closed = true;
    for (const peer of this.peers.values()) {
      this.detach(peer);
      if (reason) peer.link.kick(reason);
    }
    this.peers.clear();
    for (const timer of this.layerTimers.values()) clearTimeout(timer);
    this.layerTimers.clear();
    this.router.close();
    this.options.onClosed(this);
  }

  /** Close everything a member has; others learn their tracks are gone. Idempotent. */
  private detach(peer: Peer) {
    for (const producer of peer.producers.values()) {
      this.broadcast({ type: "producerClosed", identity: peer.identity, producerId: producer.id }, peer);
      this.forgetProducer(producer.id);
    }
    const watched = new Set([...peer.consumers.values()].map((c) => c.producerId));
    // Closing a transport closes its producers (and everyone's consumers of them) and its consumers.
    for (const transport of peer.transports.values()) transport.close();
    peer.transports.clear();
    peer.producers.clear();
    peer.consumers.clear();
    for (const producerId of watched) this.scheduleLayers(producerId);
  }

  // ---- transports --------------------------------------------------------------

  async createTransport(peer: Peer, direction: Direction): Promise<TransportInfo> {
    this.assertMember(peer);
    if (peer.transport(direction)) throw new MediaError("transport_exists");
    const transport = await this.router.createWebRtcTransport<TransportData>({
      webRtcServer: this.options.webRtcServer,
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
      initialAvailableOutgoingBitrate: this.options.initialOutgoingBitrate,
      appData: { direction },
    });
    if (!this.isMember(peer)) {
      transport.close();
      throw new MediaError("not_joined");
    }
    if (direction === "send") {
      await transport.setMaxIncomingBitrate(this.options.maxIncomingBitrate).catch((error) => log.warn("setMaxIncomingBitrate failed", error));
    }
    peer.transports.set(transport.id, transport);
    transport.on("dtlsstatechange", (state) => {
      if (state === "failed") log.info(`room ${this.id}: ${peer.identity} ${direction} transport DTLS failed`);
    });
    return {
      id: transport.id,
      iceParameters: transport.iceParameters as Json,
      iceCandidates: transport.iceCandidates as Json[],
      dtlsParameters: transport.dtlsParameters as Json,
    };
  }

  async connectTransport(peer: Peer, transportId: string, dtlsParameters: Json) {
    await this.ownTransport(peer, transportId).connect({ dtlsParameters: dtlsParameters as unknown as ms.DtlsParameters });
  }

  async restartIce(peer: Peer, transportId: string): Promise<{ iceParameters: Json }> {
    return { iceParameters: (await this.ownTransport(peer, transportId).restartIce()) as Json };
  }

  setRtpCapabilities(peer: Peer, rtpCapabilities: Json) {
    this.assertMember(peer);
    peer.rtpCapabilities = rtpCapabilities as unknown as ms.RtpCapabilities;
  }

  // ---- publishing ----------------------------------------------------------------

  async produce(peer: Peer, params: MediaRequests["produce"]["params"]): Promise<{ id: string }> {
    this.assertMember(peer);
    const transport = this.ownTransport(peer, params.transportId);
    if (transport.appData.direction !== "send") throw new MediaError("wrong_transport");
    if (!peer.allowed.has(params.source)) throw new MediaError("not_allowed");
    if (SOURCE_KIND[params.source] !== params.kind) throw new MediaError("wrong_kind");
    for (const producer of peer.producers.values()) {
      if (producer.appData.source === params.source) throw new MediaError("already_publishing");
    }

    const producer = await transport.produce<ProducerData>({
      kind: params.kind,
      rtpParameters: params.rtpParameters as unknown as ms.RtpParameters,
      paused: params.paused,
      appData: { identity: peer.identity, source: params.source },
    });
    if (!this.isMember(peer) || transport.closed) {
      producer.close();
      throw new MediaError("not_joined");
    }
    // Trust the layer layout only if it matches what the browser really sends.
    const encodings = producer.rtpParameters.encodings?.length ?? 1;
    if (producer.kind === "video" && params.layers && params.layers.scales.length === encodings) {
      producer.appData.layers = params.layers;
    }

    peer.producers.set(producer.id, producer);
    producer.on("transportclose", () => peer.producers.delete(producer.id));
    if (params.source === "mic") {
      await this.observer.addProducer({ producerId: producer.id }).catch((error) => log.warn("audio level observer", error));
    }
    if (producer.kind === "video") {
      this.wanted.set(producer.id, encodings - 1);
      this.scheduleLayers(producer.id, FIRST_LAYER_CHECK_MS);
    }
    this.broadcast({ type: "producerAdded", identity: peer.identity, producer: producerInfo(producer) }, peer);
    return { id: producer.id };
  }

  closeProducer(peer: Peer, producerId: string) {
    const producer = this.ownProducer(peer, producerId);
    producer.close();
    peer.producers.delete(producerId);
    this.forgetProducer(producerId);
    this.broadcast({ type: "producerClosed", identity: peer.identity, producerId }, peer);
    if (producer.appData.source === "mic") this.setSpeaking(this.speaking.filter((id) => id !== peer.identity));
  }

  async setProducerPaused(peer: Peer, producerId: string, paused: boolean) {
    const producer = this.ownProducer(peer, producerId);
    if (paused) await producer.pause();
    else await producer.resume();
    this.broadcast({ type: "producerPaused", identity: peer.identity, producerId, paused }, peer);
    if (paused && producer.appData.source === "mic") this.setSpeaking(this.speaking.filter((id) => id !== peer.identity));
  }

  // ---- receiving -----------------------------------------------------------------

  async consume(peer: Peer, producerId: string): Promise<ConsumerInfo> {
    this.assertMember(peer);
    if (!peer.rtpCapabilities) throw new MediaError("no_rtp_capabilities");
    const transport = peer.transport("recv");
    if (!transport) throw new MediaError("no_transport");
    const owner = this.findProducer(producerId);
    if (!owner || owner.peer === peer) throw new MediaError("producer_not_found");
    for (const state of peer.consumers.values()) {
      if (state.producerId === producerId) throw new MediaError("already_consuming");
    }
    if (!this.router.canConsume({ producerId, rtpCapabilities: peer.rtpCapabilities })) throw new MediaError("cannot_consume");

    // Start paused: the browser resumes it once it is ready to play (and, for video, on screen).
    const consumer = await transport.consume({ producerId, rtpCapabilities: peer.rtpCapabilities, paused: true });
    if (!this.isMember(peer) || transport.closed) {
      consumer.close();
      throw new MediaError("not_joined");
    }
    const layers = owner.producer.rtpParameters.encodings?.length ?? 1;
    peer.consumers.set(consumer.id, { consumer, producerId, active: false, spatialLayer: layers - 1 });
    consumer.on("producerclose", () => {
      if (peer.consumers.delete(consumer.id)) peer.link.send({ type: "consumerClosed", consumerId: consumer.id });
    });
    consumer.on("transportclose", () => peer.consumers.delete(consumer.id));
    return { id: consumer.id, producerId, kind: consumer.kind, rtpParameters: consumer.rtpParameters as unknown as Json };
  }

  /** The viewer started (on screen / ready) or stopped (hidden) receiving this track. */
  async setConsumerActive(peer: Peer, consumerId: string, active: boolean) {
    const state = this.ownConsumer(peer, consumerId);
    if (active) await state.consumer.resume();
    else await state.consumer.pause();
    state.active = active;
    if (state.consumer.kind === "video") this.scheduleLayers(state.producerId);
  }

  async setConsumerLayer(peer: Peer, consumerId: string, spatialLayer: number) {
    const state = this.ownConsumer(peer, consumerId);
    if (state.consumer.type === "simulcast" || state.consumer.type === "svc") {
      await state.consumer.setPreferredLayers({ spatialLayer });
    }
    state.spatialLayer = spatialLayer;
    this.scheduleLayers(state.producerId);
  }

  // ---- speaking & layers -------------------------------------------------------

  private setSpeaking(identities: string[]) {
    const next = [...new Set(identities)].sort();
    if (next.length === this.speaking.length && next.every((id, i) => id === this.speaking[i])) return;
    this.speaking = next;
    this.broadcast({ type: "speaking", identities: next });
  }

  private scheduleLayers(producerId: string, delayMs = LAYER_CHECK_DEBOUNCE_MS) {
    if (this.closed) return;
    clearTimeout(this.layerTimers.get(producerId));
    const timer = setTimeout(() => {
      this.layerTimers.delete(producerId);
      this.updateLayers(producerId);
    }, delayMs);
    timer.unref?.();
    this.layerTimers.set(producerId, timer);
  }

  /** Tell a video's publisher which layers anyone is watching (see layers.ts). */
  private updateLayers(producerId: string) {
    if (this.closed) return;
    const owner = this.findProducer(producerId);
    if (!owner || owner.producer.kind !== "video") return;
    const viewers = [...this.peers.values()].flatMap((p) => [...p.consumers.values()].filter((c) => c.producerId === producerId));
    const max = maxWantedLayer(viewers, owner.producer.rtpParameters.encodings?.length ?? 1);
    if (this.wanted.get(producerId) === max) return;
    this.wanted.set(producerId, max);
    owner.peer.link.send({ type: "layersWanted", producerId, maxSpatialLayer: max });
  }

  private forgetProducer(producerId: string) {
    this.wanted.delete(producerId);
    clearTimeout(this.layerTimers.get(producerId));
    this.layerTimers.delete(producerId);
  }

  // ---- helpers -------------------------------------------------------------------

  private broadcast(event: MediaEvent, except?: Peer) {
    for (const peer of this.peers.values()) if (peer !== except) peer.link.send(event);
  }

  private isMember(peer: Peer) {
    return !this.closed && this.peers.get(peer.identity) === peer;
  }

  private assertMember(peer: Peer) {
    if (this.closed) throw new MediaError("room_closed");
    if (this.peers.get(peer.identity) !== peer) throw new MediaError("not_joined");
  }

  private ownTransport(peer: Peer, transportId: string) {
    this.assertMember(peer);
    const transport = peer.transports.get(transportId);
    if (!transport) throw new MediaError("transport_not_found");
    return transport;
  }

  private ownProducer(peer: Peer, producerId: string) {
    this.assertMember(peer);
    const producer = peer.producers.get(producerId);
    if (!producer) throw new MediaError("producer_not_found");
    return producer;
  }

  private ownConsumer(peer: Peer, consumerId: string) {
    this.assertMember(peer);
    const state = peer.consumers.get(consumerId);
    if (!state) throw new MediaError("consumer_not_found");
    return state;
  }

  private findProducer(producerId: string): { peer: Peer; producer: ms.Producer<ProducerData> } | null {
    for (const peer of this.peers.values()) {
      const producer = peer.producers.get(producerId);
      if (producer) return { peer, producer };
    }
    return null;
  }
}
