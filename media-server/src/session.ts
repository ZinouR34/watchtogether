import type { RawData, WebSocket } from "ws";
import { verifyMediaToken } from "../../src/lib/media/keys.ts";
import type { KickReason, MediaEvent, MediaRequests, ServerMessage } from "../../src/lib/media/protocol.ts";
import { log } from "./log.ts";
import { MediaError, Peer, type PeerLink, type Room } from "./room.ts";
import type { RoomRegistry } from "./rooms.ts";
import { parseClientMessage, type ParsedRequest } from "./validation.ts";

/** A socket must join within this time. */
const JOIN_TIMEOUT_MS = 10_000;
/** Generous for real use (a join is ~8 requests, a quality change ~3), tight for abuse. */
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_MESSAGES = 300;

/** WebSocket close codes (4000–4999 are ours). */
export const CLOSE = {
  kicked: 4000,
  unauthorized: 4001,
  joinTimeout: 4002,
  rateLimited: 4008,
} as const;

export type SessionDeps = { secret: string; rooms: RoomRegistry };

/**
 * One browser's signalling connection. Requests are handled one at a time, in
 * order (closing an old screen track before publishing the new one, say).
 */
export class Session implements PeerLink {
  private readonly ws: WebSocket;
  private readonly deps: SessionDeps;
  private readonly label: string;
  private peer: Peer | null = null;
  private room: Room | null = null;
  private closed = false;
  private queue: Promise<void> = Promise.resolve();
  private readonly joinTimer: ReturnType<typeof setTimeout>;
  private windowStart = Date.now();
  private messages = 0;
  /** Heartbeat: set by every pong, cleared by every ping. */
  alive = true;

  constructor(ws: WebSocket, deps: SessionDeps, remote: string) {
    this.ws = ws;
    this.deps = deps;
    this.label = remote;
    this.joinTimer = setTimeout(() => this.terminate(CLOSE.joinTimeout, "join timeout"), JOIN_TIMEOUT_MS);
    ws.on("message", (data, isBinary) => this.onMessage(data, isBinary));
    ws.on("pong", () => {
      this.alive = true;
    });
    ws.on("close", () => this.cleanup());
    ws.on("error", (error) => log.debug(`[${this.label}] socket error`, error));
  }

  heartbeat() {
    if (!this.alive) {
      this.ws.terminate();
      return;
    }
    this.alive = false;
    this.ws.ping();
  }

  // ---- PeerLink -----------------------------------------------------------------

  send(event: MediaEvent) {
    this.write({ event });
  }

  kick(reason: KickReason) {
    if (this.closed) return;
    this.send({ type: "kicked", reason });
    this.terminate(CLOSE.kicked, reason);
  }

  // ---- messages -----------------------------------------------------------------

  private onMessage(data: RawData, isBinary: boolean) {
    if (this.closed) return;
    if (isBinary) return this.terminate(1003, "text only");
    const now = Date.now();
    if (now - this.windowStart > RATE_WINDOW_MS) {
      this.windowStart = now;
      this.messages = 0;
    }
    if (++this.messages > RATE_MAX_MESSAGES) return this.terminate(CLOSE.rateLimited, "too many messages");

    const parsed = parseClientMessage(data.toString());
    if (!parsed.ok) {
      if (parsed.id === null) return this.terminate(1008, parsed.error);
      this.write({ id: parsed.id, ok: false, error: parsed.error });
      return;
    }
    this.queue = this.queue.then(() => this.handle(parsed.request));
  }

  private async handle(request: ParsedRequest) {
    if (this.closed) return;
    try {
      const result = await this.dispatch(request);
      this.write({ id: request.id, ok: true, result });
    } catch (error) {
      const code = error instanceof MediaError ? error.code : "failed";
      if (!(error instanceof MediaError)) log.warn(`[${this.label}] ${request.method} failed`, error);
      this.write({ id: request.id, ok: false, error: code });
      if (request.method === "join") this.terminate(code === "unauthorized" ? CLOSE.unauthorized : 1000, code);
    }
  }

  private async dispatch(request: ParsedRequest): Promise<unknown> {
    if (request.method === "join") return this.join(request.params);
    const { peer, room } = this;
    if (!peer || !room) throw new MediaError("not_joined");
    const empty = {};
    switch (request.method) {
      case "setRtpCapabilities":
        room.setRtpCapabilities(peer, request.params.rtpCapabilities);
        return empty;
      case "createTransport":
        return room.createTransport(peer, request.params.direction);
      case "connectTransport":
        await room.connectTransport(peer, request.params.transportId, request.params.dtlsParameters);
        return empty;
      case "restartIce":
        return room.restartIce(peer, request.params.transportId);
      case "produce":
        return room.produce(peer, request.params);
      case "closeProducer":
        room.closeProducer(peer, request.params.producerId);
        return empty;
      case "pauseProducer":
      case "resumeProducer":
        await room.setProducerPaused(peer, request.params.producerId, request.method === "pauseProducer");
        return empty;
      case "consume":
        return room.consume(peer, request.params.producerId);
      case "resumeConsumer":
      case "pauseConsumer":
        await room.setConsumerActive(peer, request.params.consumerId, request.method === "resumeConsumer");
        return empty;
      case "setConsumerLayer":
        await room.setConsumerLayer(peer, request.params.consumerId, request.params.spatialLayer);
        return empty;
    }
  }

  private async join({ token }: MediaRequests["join"]["params"]): Promise<MediaRequests["join"]["result"]> {
    if (this.peer) throw new MediaError("already_joined");
    const claims = verifyMediaToken(this.deps.secret, token);
    if (!claims) throw new MediaError("unauthorized");
    clearTimeout(this.joinTimer);

    const peer = new Peer({
      identity: claims.sub,
      name: claims.name,
      username: claims.username,
      avatar: claims.avatar,
      allowed: new Set(claims.publish),
      link: this,
    });
    let room = await this.deps.rooms.open(claims.room);
    if (room.closed) room = await this.deps.rooms.open(claims.room); // the last member left meanwhile
    if (this.closed) {
      room.closeIfEmpty();
      throw new MediaError("closed");
    }
    try {
      const result = room.join(peer);
      this.peer = peer;
      this.room = room;
      log.info(`room ${room.id}: ${peer.identity} joined (${room.size} connected)`);
      return result;
    } catch (error) {
      room.closeIfEmpty();
      throw error;
    }
  }

  // ---- lifecycle ----------------------------------------------------------------

  private write(message: ServerMessage) {
    if (this.closed || this.ws.readyState !== this.ws.OPEN) return;
    this.ws.send(JSON.stringify(message));
  }

  private terminate(code: number, reason: string) {
    if (this.ws.readyState === this.ws.OPEN || this.ws.readyState === this.ws.CONNECTING) this.ws.close(code, reason);
    this.cleanup();
  }

  private cleanup() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.joinTimer);
    const { peer, room } = this;
    this.peer = null;
    this.room = null;
    if (peer && room) {
      room.leave(peer);
      log.info(`room ${room.id}: ${peer.identity} left (${room.size} connected)`);
    }
  }
}
