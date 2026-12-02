import * as mediasoup from "mediasoup";
import { loadConfig } from "./config.ts";
import { log, setLogLevel } from "./log.ts";
import { RoomRegistry } from "./rooms.ts";
import { createApiServer, createSignalServer } from "./servers.ts";
import { discoverPublicAddress } from "./stun.ts";
import { createWebhook } from "./webhook.ts";

/**
 * WatchTogether media server — our own SFU for voice channels and screen shares.
 *
 *   browser ──WebSocket /rtc──▶ signalling (rooms, members, tracks; session.ts / room.ts)
 *   browser ══WebRTC UDP/TCP══▶ mediasoup worker: receives each track once, forwards
 *                                it to every other member (never decodes or re-encodes)
 *   app     ──HTTP (private)──▶ control API: disconnect someone, close a room
 *   app     ◀──webhook────────── "someone's connection ended"
 */
const config = loadConfig();
setLogLevel(config.logLevel);

const announcedAddress = config.announcedAddress ?? (await discoverPublicAddress(config.stunServers));

const worker = await mediasoup.createWorker({ logLevel: "warn" });
worker.on("died", (error) => {
  // Every room on it is gone; let the container restart us cleanly.
  log.error("mediasoup worker died — exiting", error);
  process.exit(1);
});

// All media for every room flows through these two ports.
const webRtcServer = await worker.createWebRtcServer({
  listenInfos: [
    { protocol: "udp", ip: config.listenIp, announcedAddress, port: config.rtcUdpPort },
    { protocol: "tcp", ip: config.listenIp, announcedAddress, port: config.rtcTcpPort },
  ],
});

const rooms = new RoomRegistry(worker, {
  capacity: config.roomCapacity,
  webRtcServer,
  initialOutgoingBitrate: config.initialOutgoingBitrate,
  maxIncomingBitrate: config.maxIncomingBitrate,
  onPeerLeft: createWebhook(config.webhookUrl, config.secret),
});

const signal = createSignalServer(config.secret, rooms);
const api = createApiServer(config.secret, rooms);
signal.http.listen(config.signalPort);
api.listen(config.apiPort);

log.info(
  `media server ready (mediasoup ${mediasoup.version}) — signalling :${config.signalPort}, API :${config.apiPort}, ` +
    `media ${announcedAddress} udp/${config.rtcUdpPort} tcp/${config.rtcTcpPort}`,
);

let stopping = false;
function shutdown(signalName: string) {
  if (stopping) return;
  stopping = true;
  log.info(`${signalName}: closing rooms`);
  rooms.closeAll("server_shutdown");
  signal.wss.close();
  signal.http.close();
  api.close();
  // Let the "kicked" messages go out before the process ends.
  setTimeout(() => {
    worker.close();
    process.exit(0);
  }, 300);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
