import { randomBytes } from "node:crypto";

/** 128-bit, URL-safe, unguessable invitation code. */
export function generateInviteCode(): string {
  return randomBytes(16).toString("base64url");
}
