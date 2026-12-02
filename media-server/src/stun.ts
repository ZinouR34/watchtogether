import { createSocket } from "node:dgram";
import { randomBytes } from "node:crypto";
import { isIP } from "node:net";

/**
 * A tiny STUN client (RFC 5389 "Binding" request) to learn this server's public
 * IP address. A cloud VM only knows its private address; browsers must be told
 * the public one, so we ask a STUN server what address our packets come from.
 */

const MAGIC_COOKIE = 0x2112a442;
const BINDING_REQUEST = 0x0001;
const BINDING_SUCCESS = 0x0101;
const ATTR_MAPPED_ADDRESS = 0x0001;
const ATTR_XOR_MAPPED_ADDRESS = 0x0020;

export function buildBindingRequest(transactionId: Buffer): Buffer {
  if (transactionId.length !== 12) throw new Error("STUN transaction id must be 12 bytes");
  const message = Buffer.alloc(20);
  message.writeUInt16BE(BINDING_REQUEST, 0);
  message.writeUInt16BE(0, 2); // no attributes
  message.writeUInt32BE(MAGIC_COOKIE, 4);
  transactionId.copy(message, 8);
  return message;
}

/** The IPv4 address in a Binding success response for `transactionId`, or null. */
export function parseBindingResponse(message: Buffer, transactionId: Buffer): string | null {
  if (message.length < 20) return null;
  if (message.readUInt16BE(0) !== BINDING_SUCCESS) return null;
  if (message.readUInt32BE(4) !== MAGIC_COOKIE) return null;
  if (!message.subarray(8, 20).equals(transactionId)) return null;
  const end = Math.min(message.length, 20 + message.readUInt16BE(2));

  let mapped: string | null = null;
  for (let offset = 20; offset + 4 <= end; ) {
    const type = message.readUInt16BE(offset);
    const length = message.readUInt16BE(offset + 2);
    const value = offset + 4;
    if (value + length > end) break;
    // Value: 1 reserved byte, family (0x01 = IPv4), port, address.
    if ((type === ATTR_XOR_MAPPED_ADDRESS || type === ATTR_MAPPED_ADDRESS) && length >= 8 && message[value + 1] === 0x01) {
      let address = message.readUInt32BE(value + 4);
      if (type === ATTR_XOR_MAPPED_ADDRESS) address = (address ^ MAGIC_COOKIE) >>> 0;
      const ip = [address >>> 24, (address >>> 16) & 0xff, (address >>> 8) & 0xff, address & 0xff].join(".");
      if (type === ATTR_XOR_MAPPED_ADDRESS) return ip;
      mapped = ip;
    }
    offset = value + length + ((4 - (length % 4)) % 4); // attributes are padded to 4 bytes
  }
  return mapped;
}

/** Ask one STUN server for our public IPv4 address. */
export function queryPublicAddress(host: string, port: number, timeoutMs = 3000): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = createSocket("udp4");
    const transactionId = randomBytes(12);
    const request = buildBindingRequest(transactionId);
    let attempts = 0;
    let done = false;
    const finish = (error: Error | null, ip?: string) => {
      if (done) return;
      done = true;
      clearInterval(retry);
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve(ip!);
    };
    const send = () => {
      attempts += 1;
      socket.send(request, port, host, (error) => error && finish(error));
    };
    // UDP may drop the request: resend a few times within the timeout.
    const retry = setInterval(() => attempts < 3 && send(), timeoutMs / 3);
    const timer = setTimeout(() => finish(new Error(`STUN ${host}:${port} did not answer`)), timeoutMs);
    socket.on("message", (message) => {
      const ip = parseBindingResponse(message, transactionId);
      if (ip && isIP(ip) === 4) finish(null, ip);
    });
    socket.on("error", (error) => finish(error));
    send();
  });
}

/** First answer from a list of STUN servers. */
export async function discoverPublicAddress(servers: Array<{ host: string; port: number }>): Promise<string> {
  const errors: string[] = [];
  for (const server of servers) {
    try {
      return await queryPublicAddress(server.host, server.port);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error(`Could not discover the public IP address (${errors.join("; ") || "no STUN servers"}). Set MEDIA_ANNOUNCED_ADDRESS.`);
}

/**
 * Re-asks for the public address every `intervalMs` and calls `onChange` once when
 * it differs from `current`. For home connections, whose IP changes from time to
 * time: browsers would keep sending media to the old address. A failed check (no
 * internet for a moment) is ignored. Returns a function that stops watching.
 */
export function watchPublicAddress(options: {
  current: string;
  intervalMs: number;
  discover: () => Promise<string>;
  onChange: (address: string) => void;
}): () => void {
  let stopped = false;
  let checking = false;
  const timer = setInterval(async () => {
    if (checking || stopped) return;
    checking = true;
    try {
      const address = await options.discover();
      if (!stopped && address !== options.current) {
        stopped = true;
        clearInterval(timer);
        options.onChange(address);
      }
    } catch {
      // Try again at the next interval.
    } finally {
      checking = false;
    }
  }, options.intervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
