import { Device, type types as msc } from "mediasoup-client";
import type { Json, KickReason, MediaEvent, MediaKind, MediaSource, PeerInfo, ProducerInfo, VideoLayers } from "../protocol";
import { pickSpatialLayer } from "./layers";
import { Signaling, signalingUrl } from "./signaling";

/**
 * Browser side of a voice channel, talking to our media server (media-server/).
 *
 *  - joins a room with the token from POST /api/voice/token
 *  - publishes the microphone and the screen (+ its sound) on a "send" transport
 *  - receives everyone else's tracks on a "recv" transport: audio right away,
 *    video only while it is on screen, at the simulcast layer that fits its size
 *  - follows who is speaking, who is muted / paused, who joined or left
 *  - restarts ICE when the network path breaks, reports why it disconnected
 *
 * React reads it through `subscribe` / `getSnapshot` (useSyncExternalStore).
 * The RTP/SDP details are mediasoup-client's job; everything else is here.
 */

export type ConnectionState = "disconnected" | "connecting" | "connected";
/** "client" = we left; "network" = the connection dropped; the rest come from the server. */
export type DisconnectReason = KickReason | "client" | "network";

export type RoomParticipant = { identity: string; name: string; username: string; avatar: string; isLocal: boolean };

export type RoomTrack = {
  /** The server-side producer id. */
  id: string;
  identity: string;
  isLocal: boolean;
  source: MediaSource;
  kind: MediaKind;
  /** Muted microphone / paused screen share. */
  paused: boolean;
  /** Null while a remote track is still being subscribed to. */
  track: MediaStreamTrack | null;
  layers?: VideoLayers;
};

export type RoomSnapshot = {
  state: ConnectionState;
  localIdentity: string | null;
  /** You first, then everyone else in the order they joined. */
  participants: RoomParticipant[];
  tracks: RoomTrack[];
  speaking: ReadonlySet<string>;
};

export type PublishOptions = {
  /** Simulcast layers, lowest first (video only). */
  encodings?: msc.RtpEncodingParameters[];
  codecOptions?: msc.ProducerCodecOptions;
  /** e.g. "video/VP8"; the browser's choice if unset. */
  codecMimeType?: string;
  layers?: VideoLayers;
  degradationPreference?: RTCDegradationPreference;
  /** Keep the track enabled while paused (screen preview), or disable it (microphone). */
  disableTrackOnPause?: boolean;
};

type RemoteProducer = ProducerInfo & { identity: string };
type RemoteConsumer = {
  consumer: msc.Consumer;
  producerId: string;
  kind: MediaKind;
  /** Receiving (true) or paused on the server because nobody looks at it (video). */
  active: boolean;
  layer: number | null;
};
type LocalPublication = {
  producer: msc.Producer;
  source: MediaSource;
  layers?: VideoLayers;
  paused: boolean;
  /** Highest layer anyone watches (null = nobody); see media-server/src/layers.ts. */
  maxLayer: number | null;
};

const EMPTY: RoomSnapshot = { state: "disconnected", localIdentity: null, participants: [], tracks: [], speaking: new Set() };

/** Microphone: mono speech with echo cancellation, DTX (silence costs nothing) and FEC (loss recovery). */
export const MICROPHONE_CODEC_OPTIONS: msc.ProducerCodecOptions = { opusStereo: false, opusDtx: true, opusFec: true, opusMaxAverageBitrate: 40_000 };

const ICE_RESTART_DELAY_MS = 2_000;
const ICE_GIVE_UP_MS = 30_000;
const LAYER_DEBOUNCE_MS = 200;

export class MediaRoom {
  private snapshot: RoomSnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly disconnectListeners = new Set<(reason: DisconnectReason) => void>();

  private state: ConnectionState = "disconnected";
  /** Bumped on every connect/disconnect so late async results from an old session are dropped. */
  private session = 0;
  private signaling: Signaling | null = null;
  private device: Device | null = null;
  private sendTransport: msc.Transport | null = null;
  private sendTransportPending: Promise<msc.Transport> | null = null;
  private recvTransport: msc.Transport | null = null;
  private kickReason: KickReason | null = null;
  private iceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private iceBrokenSince = new Map<string, number>();

  private localIdentity: string | null = null;
  private readonly participants = new Map<string, RoomParticipant>();
  private readonly remoteProducers = new Map<string, RemoteProducer>();
  private readonly consumers = new Map<string, RemoteConsumer>();
  private readonly consuming = new Set<string>();
  private readonly local = new Map<MediaSource, LocalPublication>();
  private readonly videoViews = new Map<string, Set<HTMLElement>>();
  private readonly layerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private speaking: ReadonlySet<string> = new Set();
  private bufferedEvents: MediaEvent[] | null = null;

  private micTrack: MediaStreamTrack | null = null;
  private micDeviceId: string | undefined;
  private micQueue: Promise<unknown> = Promise.resolve();

  // ---- store ----------------------------------------------------------------------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  onDisconnected(listener: (reason: DisconnectReason) => void) {
    this.disconnectListeners.add(listener);
    return () => {
      this.disconnectListeners.delete(listener);
    };
  }

  get isConnected() {
    return this.state === "connected";
  }

  private emit() {
    const participants = [...this.participants.values()].sort((a, b) => Number(b.isLocal) - Number(a.isLocal));
    const tracks: RoomTrack[] = [];
    for (const pub of this.local.values()) {
      tracks.push({
        id: pub.producer.id,
        identity: this.localIdentity ?? "",
        isLocal: true,
        source: pub.source,
        kind: pub.producer.kind,
        paused: pub.paused,
        track: pub.producer.track,
        layers: pub.layers,
      });
    }
    for (const producer of this.remoteProducers.values()) {
      tracks.push({
        id: producer.id,
        identity: producer.identity,
        isLocal: false,
        source: producer.source,
        kind: producer.kind,
        paused: producer.paused,
        track: this.consumers.get(producer.id)?.consumer.track ?? null,
        layers: producer.layers,
      });
    }
    this.snapshot = { state: this.state, localIdentity: this.localIdentity, participants, tracks, speaking: this.speaking };
    for (const listener of this.listeners) listener();
  }

  // ---- connect / disconnect ---------------------------------------------------------

  async connect(serverUrl: string, token: string) {
    if (this.state !== "disconnected") throw new Error("already connected");
    const session = ++this.session;
    this.state = "connecting";
    this.kickReason = null;
    this.bufferedEvents = [];
    this.emit();
    const stale = () => session !== this.session;

    try {
      const signaling = await Signaling.connect(signalingUrl(serverUrl));
      if (stale()) {
        signaling.close();
        return;
      }
      this.signaling = signaling;
      signaling.onEvent = (event) => {
        if (this.bufferedEvents) this.bufferedEvents.push(event);
        else this.handleEvent(event);
      };
      signaling.onClose = () => {
        if (!stale()) this.drop(this.kickReason ?? "network");
      };

      const joined = await signaling.request("join", { token });
      const device = await Device.factory();
      await device.load({ routerRtpCapabilities: joined.routerRtpCapabilities as unknown as msc.RtpCapabilities });
      await signaling.request("setRtpCapabilities", { rtpCapabilities: device.rtpCapabilities as unknown as Json });
      if (stale()) return;
      this.device = device;
      this.recvTransport = await this.createTransport("recv");
      if (stale()) return;

      this.localIdentity = joined.self.identity;
      this.participants.set(joined.self.identity, { ...personOf(joined.self), isLocal: true });
      for (const peer of joined.peers) this.addPeer(peer);
      this.speaking = new Set(joined.speaking);
      this.state = "connected";
      const buffered = this.bufferedEvents ?? [];
      this.bufferedEvents = null;
      for (const event of buffered) this.handleEvent(event);
      this.emit();
      for (const producerId of this.remoteProducers.keys()) void this.consume(producerId);
    } catch (error) {
      if (!stale()) this.drop(null);
      throw error;
    }
  }

  /** Leave the voice channel. */
  async disconnect() {
    if (this.state === "disconnected") return;
    this.drop("client");
  }

  /** Tear everything down. `reason` null = a failed connect (the caller gets the error instead). */
  private drop(reason: DisconnectReason | null) {
    if (this.state === "disconnected" && !this.signaling) return;
    this.session += 1;
    const signaling = this.signaling;
    this.signaling = null;
    signaling?.close();
    for (const timer of [...this.iceTimers.values(), ...this.layerTimers.values()]) clearTimeout(timer);
    this.iceTimers.clear();
    this.iceBrokenSince.clear();
    this.layerTimers.clear();
    // Closing the transports closes every producer and consumer on them.
    this.sendTransport?.close();
    this.recvTransport?.close();
    this.sendTransport = null;
    this.sendTransportPending = null;
    this.recvTransport = null;
    this.device = null;
    this.micTrack?.stop();
    this.micTrack = null;
    this.local.clear();
    this.consumers.clear();
    this.consuming.clear();
    this.remoteProducers.clear();
    this.participants.clear();
    this.speaking = new Set();
    this.bufferedEvents = null;
    this.localIdentity = null;
    this.state = "disconnected";
    this.emit();
    if (reason) for (const listener of this.disconnectListeners) listener(reason);
  }

  // ---- events from the server -------------------------------------------------------

  private handleEvent(event: MediaEvent) {
    switch (event.type) {
      case "peerJoined":
        this.removePeer(event.peer.identity); // a reconnect replaces the old connection
        this.addPeer(event.peer);
        for (const producer of event.peer.producers) void this.consume(producer.id);
        break;
      case "peerLeft":
        this.removePeer(event.identity);
        break;
      case "producerAdded":
        this.remoteProducers.set(event.producer.id, { ...event.producer, identity: event.identity });
        void this.consume(event.producer.id);
        break;
      case "producerClosed":
        this.removeRemoteProducer(event.producerId);
        break;
      case "producerPaused": {
        const producer = this.remoteProducers.get(event.producerId);
        if (producer) this.remoteProducers.set(event.producerId, { ...producer, paused: event.paused });
        break;
      }
      case "consumerClosed":
        for (const [producerId, entry] of this.consumers) {
          if (entry.consumer.id !== event.consumerId) continue;
          entry.consumer.close();
          this.consumers.delete(producerId);
        }
        break;
      case "speaking":
        this.speaking = new Set(event.identities);
        break;
      case "layersWanted":
        for (const pub of this.local.values()) {
          if (pub.producer.id !== event.producerId) continue;
          pub.maxLayer = event.maxSpatialLayer;
          void applyActiveLayers(pub);
        }
        return; // nothing visible changed
      case "kicked":
        this.kickReason = event.reason;
        return;
    }
    this.emit();
  }

  private addPeer(peer: PeerInfo) {
    this.participants.set(peer.identity, { ...personOf(peer), isLocal: false });
    for (const producer of peer.producers) this.remoteProducers.set(producer.id, { ...producer, identity: peer.identity });
  }

  private removePeer(identity: string) {
    this.participants.delete(identity);
    for (const producer of [...this.remoteProducers.values()]) {
      if (producer.identity === identity) this.removeRemoteProducer(producer.id);
    }
    if (this.speaking.has(identity)) this.speaking = new Set([...this.speaking].filter((id) => id !== identity));
  }

  private removeRemoteProducer(producerId: string) {
    this.remoteProducers.delete(producerId);
    const entry = this.consumers.get(producerId);
    entry?.consumer.close();
    this.consumers.delete(producerId);
    clearTimeout(this.layerTimers.get(producerId));
    this.layerTimers.delete(producerId);
  }

  // ---- transports ---------------------------------------------------------------------

  private async createTransport(direction: "send" | "recv"): Promise<msc.Transport> {
    const { signaling, device } = this;
    if (!signaling || !device) throw new Error("not connected");
    const info = await signaling.request("createTransport", { direction });
    const options = info as unknown as msc.TransportOptions;
    const transport = direction === "send" ? device.createSendTransport(options) : device.createRecvTransport(options);

    transport.on("connect", ({ dtlsParameters }, callback, errback) => {
      signaling
        .request("connectTransport", { transportId: transport.id, dtlsParameters: dtlsParameters as unknown as Json })
        .then(() => callback(), errback);
    });
    if (direction === "send") {
      transport.on("produce", ({ kind, rtpParameters, appData }, callback, errback) => {
        const data = appData as { source: MediaSource; layers?: VideoLayers };
        signaling
          .request("produce", {
            transportId: transport.id,
            kind,
            rtpParameters: rtpParameters as unknown as Json,
            source: data.source,
            paused: false,
            ...(data.layers ? { layers: data.layers } : {}),
          })
          .then(({ id }) => callback({ id }), errback);
      });
    }
    transport.on("connectionstatechange", (state) => this.onTransportState(transport, state));
    return transport;
  }

  private ensureSendTransport(): Promise<msc.Transport> {
    if (this.sendTransport) return Promise.resolve(this.sendTransport);
    if (!this.sendTransportPending) {
      const session = this.session;
      this.sendTransportPending = this.createTransport("send").then(
        (transport) => {
          if (session !== this.session) {
            transport.close();
            throw new Error("disconnected");
          }
          this.sendTransport = transport;
          return transport;
        },
        (error: unknown) => {
          this.sendTransportPending = null;
          throw error;
        },
      );
    }
    return this.sendTransportPending;
  }

  /**
   * The network path broke (Wi-Fi switch, VPN, sleep): ask the server for fresh
   * ICE credentials and reconnect the transport without rebuilding anything. Give
   * up — and leave the channel — after ~30 s.
   */
  private onTransportState(transport: msc.Transport, state: msc.ConnectionState) {
    const id = transport.id;
    if (state === "connected") {
      clearTimeout(this.iceTimers.get(id));
      this.iceTimers.delete(id);
      this.iceBrokenSince.delete(id);
      return;
    }
    if (state !== "disconnected" && state !== "failed") return;
    if (!this.iceBrokenSince.has(id)) this.iceBrokenSince.set(id, Date.now());
    if (this.iceTimers.has(id)) return;
    const session = this.session;
    // A function, so each check reads the live state (it changes while we await).
    const stillBroken = () => session === this.session && !transport.closed && transport.connectionState !== "connected";
    const timer = setTimeout(async () => {
      this.iceTimers.delete(id);
      if (!stillBroken()) return;
      if (Date.now() - (this.iceBrokenSince.get(id) ?? Date.now()) > ICE_GIVE_UP_MS) {
        this.drop("network");
        return;
      }
      try {
        const { iceParameters } = await this.signaling!.request("restartIce", { transportId: id });
        await transport.restartIce({ iceParameters: iceParameters as unknown as msc.IceParameters });
      } catch {
        // retried below while the transport stays broken
      }
      if (stillBroken()) this.onTransportState(transport, "failed");
    }, ICE_RESTART_DELAY_MS);
    this.iceTimers.set(id, timer);
  }

  // ---- receiving --------------------------------------------------------------------

  private async consume(producerId: string) {
    const { signaling, recvTransport } = this;
    if (this.state !== "connected" || !signaling || !recvTransport) return;
    if (this.consumers.has(producerId) || this.consuming.has(producerId)) return;
    const producer = this.remoteProducers.get(producerId);
    if (!producer) return;
    const session = this.session;
    this.consuming.add(producerId);
    try {
      const info = await signaling.request("consume", { producerId });
      if (session !== this.session) return;
      const consumer = await recvTransport.consume({
        id: info.id,
        producerId,
        kind: info.kind,
        rtpParameters: info.rtpParameters as unknown as msc.RtpParameters,
        // Same stream id for a screen and its sound = the browser keeps them in sync.
        streamId: `${producer.identity}:${producer.source === "mic" ? "mic" : "screen"}`,
      });
      if (session !== this.session || !this.remoteProducers.has(producerId)) {
        consumer.close();
        return;
      }
      const entry: RemoteConsumer = { consumer, producerId, kind: info.kind, active: false, layer: null };
      this.consumers.set(producerId, entry);
      consumer.on("transportclose", () => this.consumers.delete(producerId));
      // Sound plays everywhere; video only once something shows it (attachVideo).
      if (info.kind === "audio") await this.setConsumerActive(entry, true);
      else this.updateVideoSubscription(producerId, true);
      this.emit();
    } catch (error) {
      if (session === this.session) console.warn("[media] could not receive a track", error);
    } finally {
      if (session === this.session) this.consuming.delete(producerId);
    }
  }

  private async setConsumerActive(entry: RemoteConsumer, active: boolean) {
    if (entry.active === active) return;
    entry.active = active;
    if (active) entry.consumer.resume();
    else entry.consumer.pause();
    await this.signaling?.request(active ? "resumeConsumer" : "pauseConsumer", { consumerId: entry.consumer.id }).catch(() => undefined);
  }

  /**
   * Show a remote video in `element`: while at least one element shows it, the
   * server sends it, at the layer that fits the largest one. Returns the detach
   * function. (The caller sets `srcObject` from the snapshot's track.)
   */
  attachVideo(producerId: string, element: HTMLElement): () => void {
    const views = this.videoViews.get(producerId) ?? new Set<HTMLElement>();
    views.add(element);
    this.videoViews.set(producerId, views);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.updateVideoSubscription(producerId));
    observer?.observe(element);
    this.updateVideoSubscription(producerId, true);
    return () => {
      observer?.disconnect();
      views.delete(element);
      if (views.size === 0) this.videoViews.delete(producerId);
      this.updateVideoSubscription(producerId);
    };
  }

  private updateVideoSubscription(producerId: string, immediate = false) {
    clearTimeout(this.layerTimers.get(producerId));
    const run = () => {
      this.layerTimers.delete(producerId);
      void this.applyVideoSubscription(producerId);
    };
    if (immediate) run();
    else this.layerTimers.set(producerId, setTimeout(run, LAYER_DEBOUNCE_MS));
  }

  private async applyVideoSubscription(producerId: string) {
    const entry = this.consumers.get(producerId);
    if (!entry || entry.kind !== "video") return;
    const views = [...(this.videoViews.get(producerId) ?? [])];
    const layers = this.remoteProducers.get(producerId)?.layers;
    if (views.length > 0 && layers) {
      const box = views.reduce((max, el) => ({ width: Math.max(max.width, el.clientWidth), height: Math.max(max.height, el.clientHeight) }), {
        width: 0,
        height: 0,
      });
      const layer = pickSpatialLayer(layers, box, window.devicePixelRatio || 1);
      if (layer !== entry.layer) {
        entry.layer = layer;
        // Sent before a resume so the first frames already come at the right size.
        await this.signaling?.request("setConsumerLayer", { consumerId: entry.consumer.id, spatialLayer: layer }).catch(() => undefined);
      }
    }
    await this.setConsumerActive(entry, views.length > 0);
  }

  // ---- publishing -------------------------------------------------------------------

  /** Publish a track as `source`. Returns the producer id. The caller keeps ownership of the track. */
  async publish(track: MediaStreamTrack, source: MediaSource, options: PublishOptions = {}): Promise<string> {
    if (this.state !== "connected" || !this.device) throw new Error("not connected");
    if (this.local.has(source)) throw new Error(`already publishing ${source}`);
    const session = this.session;
    const transport = await this.ensureSendTransport();
    const codec = options.codecMimeType
      ? this.device.rtpCapabilities.codecs?.find((c) => c.mimeType.toLowerCase() === options.codecMimeType!.toLowerCase())
      : undefined;
    if (options.codecMimeType && !codec) throw new Error(`${options.codecMimeType} is not supported here`);

    const producer = await transport.produce({
      track,
      encodings: options.encodings,
      codecOptions: options.codecOptions,
      codec,
      stopTracks: false,
      zeroRtpOnPause: true,
      disableTrackOnPause: options.disableTrackOnPause ?? true,
      appData: { source, layers: options.layers },
    });
    if (session !== this.session) {
      producer.close();
      throw new Error("disconnected");
    }
    const pub: LocalPublication = {
      producer,
      source,
      layers: options.layers,
      paused: false,
      maxLayer: Math.max(0, (options.encodings?.length ?? 1) - 1),
    };
    this.local.set(source, pub);
    producer.on("transportclose", () => {
      if (this.local.get(source) === pub) this.local.delete(source);
    });
    if (options.degradationPreference) await setDegradationPreference(producer, options.degradationPreference);
    this.emit();
    return producer.id;
  }

  async unpublish(source: MediaSource) {
    const pub = this.local.get(source);
    if (!pub) return;
    this.local.delete(source);
    pub.producer.close();
    if (source === "mic") {
      this.micTrack?.stop();
      this.micTrack = null;
    }
    this.emit();
    await this.signaling?.request("closeProducer", { producerId: pub.producer.id }).catch(() => undefined);
  }

  /** Mute/unmute the microphone or pause/resume the screen share, for everyone. */
  async setPaused(source: MediaSource, paused: boolean) {
    const pub = this.local.get(source);
    if (!pub || pub.paused === paused) return;
    pub.paused = paused;
    if (paused) pub.producer.pause();
    else pub.producer.resume();
    this.emit();
    await this.signaling?.request(paused ? "pauseProducer" : "resumeProducer", { producerId: pub.producer.id }).catch(() => undefined);
  }

  isPublishing(source: MediaSource) {
    return this.local.has(source);
  }

  /** Sender (own track) or receiver (remote track) statistics. */
  async getStats(producerId: string): Promise<RTCStatsReport | null> {
    for (const pub of this.local.values()) if (pub.producer.id === producerId) return pub.producer.getStats();
    const entry = this.consumers.get(producerId);
    return entry ? entry.consumer.getStats() : null;
  }

  // ---- microphone -------------------------------------------------------------------

  /** Open (first time), unmute or mute the microphone. Errors (permission denied…) reach the caller. */
  setMicrophoneEnabled(enabled: boolean): Promise<void> {
    return this.queueMic(async () => {
      const pub = this.local.get("mic");
      if (!enabled) {
        if (pub) await this.setPaused("mic", true);
        return;
      }
      if (pub) {
        await this.setPaused("mic", false);
        return;
      }
      const session = this.session;
      const track = await this.openMicrophone();
      if (session !== this.session || this.state !== "connected") {
        track.stop(); // left the channel while the permission prompt was open
        return;
      }
      try {
        await this.publish(track, "mic", { codecOptions: MICROPHONE_CODEC_OPTIONS, disableTrackOnPause: true });
        this.micTrack = track;
      } catch (error) {
        track.stop();
        throw error;
      }
    });
  }

  /** Switch microphones (undefined = the system default), live if it is open. */
  setMicrophoneDevice(deviceId: string | undefined): Promise<void> {
    this.micDeviceId = deviceId || undefined;
    return this.queueMic(async () => {
      const pub = this.local.get("mic");
      if (!pub) return;
      const track = await this.openMicrophone();
      await pub.producer.replaceTrack({ track });
      if (pub.paused) track.enabled = false;
      this.micTrack?.stop();
      this.micTrack = track;
      this.emit();
    });
  }

  private queueMic(task: () => Promise<void>): Promise<void> {
    const run = this.micQueue.then(task, task);
    this.micQueue = run.catch(() => undefined);
    return run;
  }

  private async openMicrophone(): Promise<MediaStreamTrack> {
    const constraints: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: this.micDeviceId ? { ...constraints, deviceId: { exact: this.micDeviceId } } : constraints,
      });
    } catch (error) {
      // The chosen microphone was unplugged: fall back to the default one.
      if (!this.micDeviceId || (error as Error).name !== "OverconstrainedError") throw error;
      stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
    }
    const [track] = stream.getAudioTracks();
    if (!track) throw new Error("no microphone track");
    return track;
  }
}

function personOf(peer: PeerInfo) {
  return { identity: peer.identity, name: peer.name, username: peer.username, avatar: peer.avatar };
}

/** Turn simulcast layers on/off to match what viewers watch (all off = encoder idle). */
async function applyActiveLayers(pub: LocalPublication) {
  const sender = pub.producer.rtpSender;
  if (!sender || pub.producer.closed) return;
  const params = sender.getParameters();
  if (!params.encodings?.length) return;
  let changed = false;
  params.encodings.forEach((encoding, i) => {
    const active = pub.maxLayer !== null && i <= pub.maxLayer;
    if (encoding.active !== active) {
      encoding.active = active;
      changed = true;
    }
  });
  if (changed) await sender.setParameters(params).catch((error) => console.warn("[media] layer switch failed", error));
}

/** What the encoder gives up first when bandwidth or CPU runs short (see streaming/publish-options). */
async function setDegradationPreference(producer: msc.Producer, preference: RTCDegradationPreference) {
  const sender = producer.rtpSender;
  if (!sender) return;
  try {
    const params = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: RTCDegradationPreference };
    params.degradationPreference = preference;
    await sender.setParameters(params);
  } catch {
    // Older engines: the track's contentHint (set by the caller) still steers it.
  }
}
