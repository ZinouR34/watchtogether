import { z } from "zod";

/**
 * Media server settings, from environment variables.
 *
 * Ports (defaults):
 *   7880/tcp  signalling WebSocket (wss://<media domain>/rtc via the reverse proxy)
 *   7879/tcp  control API for the app server — keep it on the private network
 *   7882/udp  WebRTC media
 *   7881/tcp  WebRTC media over TCP (networks that block UDP)
 */
const port = (fallback: number) => z.coerce.number().int().min(1).max(65535).default(fallback);

const schema = z.object({
  MEDIA_SECRET: z.string().min(32, "MEDIA_SECRET must be at least 32 characters (same value as the app's)"),
  MEDIA_SIGNAL_PORT: port(7880),
  MEDIA_API_PORT: port(7879),
  MEDIA_RTC_UDP_PORT: port(7882),
  MEDIA_RTC_TCP_PORT: port(7881),
  /** Local address the WebRTC ports bind to. */
  MEDIA_LISTEN_IP: z.string().default("0.0.0.0"),
  /**
   * Address browsers send media to (the server's public IP). Empty = ask a STUN
   * server once at start-up, which is right for a cloud VM behind 1:1 NAT.
   */
  MEDIA_ANNOUNCED_ADDRESS: z.string().default(""),
  /**
   * With a discovered address: check it again every N seconds and restart the media
   * server when it changed (home internet connections get a new IP from time to time).
   * 0 = never (servers with a fixed IP).
   */
  MEDIA_ADDRESS_RECHECK_SECONDS: z.coerce.number().int().min(0).max(86_400).default(0),
  /** STUN servers used to discover the public address, "host:port" comma-separated. */
  MEDIA_STUN_SERVERS: z.string().default("stun.cloudflare.com:3478,stun.l.google.com:19302"),
  /** People in one voice channel (VOICE_CHANNEL_CAPACITY in the app). */
  MEDIA_ROOM_CAPACITY: z.coerce.number().int().min(2).max(200).default(25),
  /** Where "someone's connection ended" is reported (the app's /api/media/webhook). Empty = off. */
  MEDIA_WEBHOOK_URL: z.union([z.url(), z.literal("")]).default(""),
  /** Upload cap per member (all their tracks), bits/s. 1080p @ 120 fps + audio ≈ 14 Mbps. */
  MEDIA_MAX_INCOMING_BITRATE: z.coerce.number().int().min(100_000).default(20_000_000),
  /** Bandwidth estimate a viewer's connection starts from before probing upwards, bits/s. */
  MEDIA_INITIAL_OUTGOING_BITRATE: z.coerce.number().int().min(100_000).default(2_000_000),
  MEDIA_LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Config = {
  secret: string;
  signalPort: number;
  apiPort: number;
  rtcUdpPort: number;
  rtcTcpPort: number;
  listenIp: string;
  announcedAddress: string | null;
  /** Seconds between public-address checks; 0 = off. */
  addressRecheckSeconds: number;
  stunServers: Array<{ host: string; port: number }>;
  roomCapacity: number;
  webhookUrl: string | null;
  maxIncomingBitrate: number;
  initialOutgoingBitrate: number;
  logLevel: "debug" | "info" | "warn" | "error";
};

export function parseStunServers(value: string): Array<{ host: string; port: number }> {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const at = entry.lastIndexOf(":");
      const host = at > 0 ? entry.slice(0, at) : entry;
      const portNumber = at > 0 ? Number(entry.slice(at + 1)) : 3478;
      if (!host || !Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
        throw new Error(`Invalid STUN server "${entry}" (expected host:port)`);
      }
      return { host, port: portNumber };
    });
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid media server configuration:\n${z.prettifyError(parsed.error)}`);
  const e = parsed.data;
  if (e.MEDIA_RTC_UDP_PORT === e.MEDIA_SIGNAL_PORT || e.MEDIA_RTC_TCP_PORT === e.MEDIA_SIGNAL_PORT || e.MEDIA_API_PORT === e.MEDIA_SIGNAL_PORT) {
    throw new Error("Invalid media server configuration: the signalling, API and media ports must differ");
  }
  return {
    secret: e.MEDIA_SECRET,
    signalPort: e.MEDIA_SIGNAL_PORT,
    apiPort: e.MEDIA_API_PORT,
    rtcUdpPort: e.MEDIA_RTC_UDP_PORT,
    rtcTcpPort: e.MEDIA_RTC_TCP_PORT,
    listenIp: e.MEDIA_LISTEN_IP,
    announcedAddress: e.MEDIA_ANNOUNCED_ADDRESS.trim() || null,
    addressRecheckSeconds: e.MEDIA_ADDRESS_RECHECK_SECONDS,
    stunServers: parseStunServers(e.MEDIA_STUN_SERVERS),
    roomCapacity: e.MEDIA_ROOM_CAPACITY,
    webhookUrl: e.MEDIA_WEBHOOK_URL || null,
    maxIncomingBitrate: e.MEDIA_MAX_INCOMING_BITRATE,
    initialOutgoingBitrate: e.MEDIA_INITIAL_OUTGOING_BITRATE,
    logLevel: e.MEDIA_LOG_LEVEL,
  };
}
