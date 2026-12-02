import { createHmac, timingSafeEqual } from "node:crypto";
import type { MediaSource } from "./protocol";

/**
 * Everything the app server and the media server sign for each other, built on
 * one shared secret (MEDIA_SECRET). Server-side only (node:crypto), no imports
 * besides node — the media server loads this file directly.
 *
 * - media tokens: HS256 JSON Web Tokens the app gives a member to join one voice
 *   channel; the media server checks them on `join`.
 * - webhooks: the media server tells the app "X's connection ended"
 *   (HMAC over timestamp + body, 5-minute replay window).
 * - control API key: the app asks the media server to kick someone / close a room.
 *
 * Each use gets its own key derived from the secret, so a signature made for one
 * purpose is never valid for another.
 */

type Purpose = "token" | "webhook" | "api";

function subkey(secret: string, purpose: Purpose): Buffer {
  return createHmac("sha256", secret).update(`watchtogether-media/${purpose}`).digest();
}

function hmac(secret: string, purpose: Purpose, data: string): Buffer {
  return createHmac("sha256", subkey(secret, purpose)).update(data).digest();
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

const b64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

export const MEDIA_TOKEN_AUDIENCE = "watchtogether-media";
/** Tokens are only used to join; a connected session lives on without them. */
export const MEDIA_TOKEN_TTL_SECONDS = 10 * 60;
const CLOCK_SKEW_SECONDS = 60;

export type MediaTokenClaims = {
  /** User id (the participant identity). */
  sub: string;
  /** Voice channel id (the room). */
  room: string;
  name: string;
  username: string;
  avatar: string;
  /** Sources this member may publish. */
  publish: MediaSource[];
  aud: typeof MEDIA_TOKEN_AUDIENCE;
  iat: number;
  exp: number;
};

export type MediaTokenInput = Omit<MediaTokenClaims, "aud" | "iat" | "exp">;

const HEADER = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));

export function signMediaToken(secret: string, input: MediaTokenInput, ttlSeconds = MEDIA_TOKEN_TTL_SECONDS, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const claims: MediaTokenClaims = { ...input, aud: MEDIA_TOKEN_AUDIENCE, iat, exp: iat + ttlSeconds };
  const body = `${HEADER}.${b64url(JSON.stringify(claims))}`;
  return `${body}.${hmac(secret, "token", body).toString("base64url")}`;
}

const isString = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const SOURCES: readonly string[] = ["mic", "screen", "screen-audio"];

/** The token's claims, or null if it is malformed, forged, expired or not for us. */
export function verifyMediaToken(secret: string, token: unknown, now = Date.now()): MediaTokenClaims | null {
  if (typeof token !== "string" || token.length > 4096) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  // Exactly our header: no "alg":"none", no algorithm confusion.
  if (header !== HEADER) return null;
  if (!safeEqual(Buffer.from(signature, "base64url"), hmac(secret, "token", `${header}.${payload}`))) return null;

  let claims: Partial<MediaTokenClaims>;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<MediaTokenClaims>;
  } catch {
    return null;
  }
  const seconds = Math.floor(now / 1000);
  if (
    claims.aud !== MEDIA_TOKEN_AUDIENCE ||
    !isString(claims.sub, 64) ||
    !isString(claims.room, 64) ||
    !isString(claims.name) ||
    typeof claims.username !== "string" ||
    !isString(claims.avatar, 64) ||
    !Array.isArray(claims.publish) ||
    !claims.publish.every((s) => SOURCES.includes(s)) ||
    typeof claims.iat !== "number" ||
    typeof claims.exp !== "number" ||
    claims.exp <= seconds ||
    claims.iat > seconds + CLOCK_SKEW_SECONDS
  ) {
    return null;
  }
  return claims as MediaTokenClaims;
}

/** Headers carrying a webhook's signature. */
export const WEBHOOK_TIMESTAMP_HEADER = "x-media-timestamp";
export const WEBHOOK_SIGNATURE_HEADER = "x-media-signature";
const WEBHOOK_MAX_AGE_MS = 5 * 60_000;

export function signWebhook(secret: string, body: string, timestamp: number): string {
  return hmac(secret, "webhook", `${timestamp}.${body}`).toString("hex");
}

export function verifyWebhook(
  secret: string,
  body: string,
  timestamp: string | null,
  signature: string | null,
  now = Date.now(),
): boolean {
  if (!timestamp || !signature || !/^\d{1,16}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now - Number(timestamp)) > WEBHOOK_MAX_AGE_MS) return false;
  return safeEqual(Buffer.from(signature, "hex"), hmac(secret, "webhook", `${timestamp}.${body}`));
}

/** Bearer key for the media server's control API. */
export function mediaApiKey(secret: string): string {
  return subkey(secret, "api").toString("base64url");
}

export function isValidApiKey(secret: string, presented: string | null | undefined): boolean {
  if (!presented) return false;
  return safeEqual(Buffer.from(presented), Buffer.from(mediaApiKey(secret)));
}
