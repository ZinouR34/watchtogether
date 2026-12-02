import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer } from "ws";
import { isValidApiKey } from "../../src/lib/media/keys.ts";
import { MEDIA_SIGNAL_PATH } from "../../src/lib/media/protocol.ts";
import { log } from "./log.ts";
import type { RoomRegistry } from "./rooms.ts";
import { Session } from "./session.ts";

const HEARTBEAT_MS = 15_000;
/** Join requests carry RTP capabilities (~10 KB); nothing legitimate comes close to this. */
const MAX_MESSAGE_BYTES = 256 * 1024;

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function clientAddress(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "unknown";
}

/**
 * Public signalling server: browsers open a WebSocket on /rtc (behind the HTTPS
 * reverse proxy in production). Anything else only answers a health check.
 */
export function createSignalServer(secret: string, rooms: RoomRegistry) {
  const http = createServer((req, res) => {
    if (req.method === "GET" && (req.url === "/" || req.url === "/health")) return json(res, 200, { ok: true });
    json(res, 404, { error: "not_found" });
  });
  const wss = new WebSocketServer({ server: http, path: MEDIA_SIGNAL_PATH, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });
  const sessions = new Set<Session>();

  wss.on("connection", (ws, req) => {
    const session = new Session(ws, { secret, rooms }, clientAddress(req));
    sessions.add(session);
    ws.on("close", () => sessions.delete(session));
  });

  // Drop connections that stopped answering pings (laptop lid closed, network gone).
  const heartbeat = setInterval(() => sessions.forEach((s) => s.heartbeat()), HEARTBEAT_MS);
  heartbeat.unref();
  http.on("close", () => clearInterval(heartbeat));
  return { http, wss };
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Private control API for the app server (bearer key derived from MEDIA_SECRET):
 *
 *   GET    /health                                  liveness (no key needed)
 *   GET    /rooms/:room/participants                who is connected
 *   DELETE /rooms/:room/participants/:identity      disconnect someone
 *   DELETE /rooms/:room                             disconnect everyone (channel deleted)
 */
export function createApiServer(secret: string, rooms: RoomRegistry) {
  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://media");
    if (req.method === "GET" && url.pathname === "/health") return json(res, 200, { ok: true, ...rooms.stats() });

    const auth = req.headers.authorization;
    if (!isValidApiKey(secret, auth?.startsWith("Bearer ") ? auth.slice(7) : null)) return json(res, 401, { error: "unauthorized" });

    const match = /^\/rooms\/([^/]+)(?:\/participants(?:\/([^/]+))?)?$/.exec(url.pathname);
    const roomId = match?.[1];
    const identity = match?.[2];
    if (!match || !roomId || !SAFE_ID.test(roomId) || (identity !== undefined && !SAFE_ID.test(identity))) {
      return json(res, 404, { error: "not_found" });
    }
    const room = rooms.get(roomId);
    const listing = url.pathname.endsWith("/participants");

    if (req.method === "GET" && listing) return json(res, 200, { identities: room?.identities() ?? [] });
    if (req.method === "DELETE" && identity) {
      const removed = room?.kick(identity, "removed") ?? false;
      if (removed) log.info(`room ${roomId}: ${identity} removed by the app`);
      return json(res, 200, { removed });
    }
    if (req.method === "DELETE" && !listing) {
      if (room) {
        log.info(`room ${roomId}: closed by the app`);
        room.close("room_closed");
      }
      return json(res, 200, { closed: !!room });
    }
    json(res, 405, { error: "method_not_allowed" });
  });
}
