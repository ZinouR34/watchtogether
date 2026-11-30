import { z } from "zod";
import {
  CHAT_MESSAGE_MAX_LENGTH,
  DEFAULT_ROOM_DURATION_HOURS,
  MAX_VIEWERS,
  ROOM_DURATION_OPTIONS,
  ROOM_NAME_MAX_LENGTH,
} from "@/lib/constants";
import { sanitizeDisplayText } from "./auth";

/** Prisma cuid() ids: lowercase alphanumerics. Rejects anything path-like or oversized. */
export const idSchema = z.string().regex(/^[a-z0-9]{20,32}$/, "Invalid id.");

/** Invitation codes are 128-bit base64url tokens (22 chars); allow some headroom. */
export const INVITE_CODE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
export const inviteCodeSchema = z.string().regex(INVITE_CODE_PATTERN, "Invalid invitation code.");

export const roomNameSchema = z
  .string()
  .transform(sanitizeDisplayText)
  .pipe(
    z
      .string()
      .min(1, "Room name is required.")
      .max(ROOM_NAME_MAX_LENGTH, `Room name must be at most ${ROOM_NAME_MAX_LENGTH} characters.`),
  );

export const capacitySchema = z.coerce
  .number()
  .int()
  .min(1, "A room needs at least 1 viewer slot.")
  .max(MAX_VIEWERS, `Rooms support at most ${MAX_VIEWERS} viewers.`);

export const durationSchema = z.coerce
  .number()
  .refine((v) => (ROOM_DURATION_OPTIONS as readonly number[]).includes(v), "Invalid room lifetime.");

export const createRoomSchema = z.object({
  name: roomNameSchema,
  isPrivate: z.boolean().default(true),
  maxParticipants: capacitySchema.default(MAX_VIEWERS),
  durationHours: durationSchema.default(DEFAULT_ROOM_DURATION_HOURS),
});
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const updateRoomSchema = z
  .object({
    name: roomNameSchema.optional(),
    isPrivate: z.boolean().optional(),
    maxParticipants: capacitySchema.optional(),
    allowChat: z.boolean().optional(),
    allowViewerMic: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to update.");
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

/**
 * Accepts either a bare invitation code or a full invitation URL
 * (e.g. https://host/join/<code>) and returns the code, or null if invalid.
 */
export function extractInviteCode(input: string): string | null {
  const value = input.trim();
  if (INVITE_CODE_PATTERN.test(value)) return value;
  try {
    const url = new URL(value);
    const match = /\/join\/([^/?#]+)/.exec(url.pathname);
    if (match && INVITE_CODE_PATTERN.test(match[1])) return match[1];
  } catch {
    // not a URL
  }
  return null;
}

export const joinRoomSchema = z.object({
  invite: z
    .string()
    .max(2048)
    .transform((v, ctx) => {
      const code = extractInviteCode(v);
      if (!code) {
        ctx.addIssue({ code: "custom", message: "Enter a valid invitation link or code." });
        return z.NEVER;
      }
      return code;
    }),
});

export const tokenRequestSchema = z.object({ roomId: idSchema });

/** Strip control characters (keeping newlines), trim, and collapse long blank runs. */
export function sanitizeChatMessage(value: string): string {
  return value
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const chatMessageSchema = z.object({
  content: z
    .string()
    .max(CHAT_MESSAGE_MAX_LENGTH * 2, `Messages can be at most ${CHAT_MESSAGE_MAX_LENGTH} characters.`)
    .transform(sanitizeChatMessage)
    .pipe(
      z
        .string()
        .min(1, "Message cannot be empty.")
        .max(CHAT_MESSAGE_MAX_LENGTH, `Messages can be at most ${CHAT_MESSAGE_MAX_LENGTH} characters.`),
    ),
});

export const messagesQuerySchema = z.object({
  before: idSchema.optional(),
});

export const participantUpdateSchema = z.object({
  canSpeak: z.boolean(),
});
