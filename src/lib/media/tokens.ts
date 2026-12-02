import "server-only";
import { MEDIA_TOKEN_TTL_SECONDS, signMediaToken } from "./keys";
import { MEDIA_SOURCES, type MediaSource } from "./protocol";

/** What a member may publish in a voice channel: their voice and their screen (+ its sound). */
export const VOICE_PUBLISH_SOURCES: readonly MediaSource[] = MEDIA_SOURCES;

export type CreateVoiceTokenParams = {
  secret: string;
  /** The voice channel; the media server uses its id as the room. */
  channelId: string;
  identity: string;
  name: string;
  username: string;
  avatar: string;
  /** Only needs to outlive the join itself; a connected session does not expire. */
  ttlSeconds?: number;
};

/**
 * Join token for exactly one voice channel. The media server enforces it: the
 * holder joins that room as `identity` and may publish only the listed sources.
 * Names and avatars come from here, so nobody can pose as someone else.
 */
export function createVoiceToken(params: CreateVoiceTokenParams): string {
  return signMediaToken(
    params.secret,
    {
      sub: params.identity,
      room: params.channelId,
      name: params.name,
      username: params.username,
      avatar: params.avatar,
      publish: [...VOICE_PUBLISH_SOURCES],
    },
    params.ttlSeconds ?? MEDIA_TOKEN_TTL_SECONDS,
  );
}
