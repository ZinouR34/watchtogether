import { z } from "zod";
import { AVATAR_KEYS } from "@/lib/avatar";
import { CHANNEL_NAME_MAX_LENGTH, GROUP_NAME_MAX_LENGTH, MESSAGE_MAX_LENGTH } from "@/lib/constants";
import { sanitizeDisplayText, usernameSchema } from "./auth";

/** Prisma cuid() ids: lowercase alphanumerics. Rejects anything path-like or oversized. */
export const idSchema = z.string().regex(/^[a-z0-9]{20,32}$/, "Invalid id.");

export const groupNameSchema = z
  .string()
  .transform(sanitizeDisplayText)
  .pipe(
    z
      .string()
      .min(1, "Group name is required.")
      .max(GROUP_NAME_MAX_LENGTH, `Group name must be at most ${GROUP_NAME_MAX_LENGTH} characters.`),
  );

export const createGroupSchema = z.object({ name: groupNameSchema, icon: z.enum(AVATAR_KEYS).optional() });
export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const updateGroupSchema = z
  .object({ name: groupNameSchema.optional(), icon: z.enum(AVATAR_KEYS).optional() })
  .refine((v) => v.name !== undefined || v.icon !== undefined, "Nothing to update.");
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;

export const channelTypeSchema = z.enum(["TEXT", "VOICE"]);

/**
 * Text channels are "kebab-case" handles (#movie-night); voice channels keep the
 * name as typed (🔊 Movie Night).
 */
export function normaliseChannelName(name: string, type: "TEXT" | "VOICE"): string {
  const clean = sanitizeDisplayText(name);
  if (type === "VOICE") return clean;
  return clean
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
}

const channelNameText = z.string().max(200);

export const createChannelSchema = z
  .object({ name: channelNameText, type: channelTypeSchema })
  .transform((v) => ({ type: v.type, name: normaliseChannelName(v.name, v.type) }))
  .pipe(
    z.object({
      type: channelTypeSchema,
      name: z
        .string()
        .min(1, "Channel name is required.")
        .max(CHANNEL_NAME_MAX_LENGTH, `Channel name must be at most ${CHANNEL_NAME_MAX_LENGTH} characters.`),
    }),
  );
export type CreateChannelInput = z.infer<typeof createChannelSchema>;

export const renameChannelSchema = z.object({ name: channelNameText });

/**
 * Message text: keep line breaks (up to two in a row), strip control and
 * zero-width characters, trim.
 */
export function sanitizeMessageText(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F​-‏‪-‮⁠-⁯﻿]/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const messageSchema = z.object({
  content: z
    .string()
    .transform(sanitizeMessageText)
    .pipe(
      z
        .string()
        .min(1, "Message can't be empty.")
        .max(MESSAGE_MAX_LENGTH, `Messages can be at most ${MESSAGE_MAX_LENGTH} characters.`),
    ),
});

export const messagesQuerySchema = z.object({ before: idSchema.optional() });

export const friendRequestSchema = z.object({
  /** Accepts "name" or "@name". */
  username: z.string().transform((v) => v.trim().replace(/^@/, "")).pipe(usernameSchema),
});

export const inviteSchema = z.object({ userId: idSchema });

export const voiceTokenSchema = z.object({ channelId: idSchema });

export const voiceStateSchema = z.object({
  channelId: idSchema.nullable(),
  muted: z.boolean().default(false),
  deafened: z.boolean().default(false),
  sharing: z.boolean().default(false),
});
export type VoiceStateInput = z.infer<typeof voiceStateSchema>;
