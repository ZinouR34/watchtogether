import { AccessToken, TrackSource, type VideoGrant } from "livekit-server-sdk";
import { LIVEKIT_ROOM_PREFIX } from "@/lib/constants";

/** Every voice channel is one LiveKit room. */
export function voiceRoomName(channelId: string): string {
  return `${LIVEKIT_ROOM_PREFIX}${channelId}`;
}

export function channelIdFromRoomName(name: string): string | null {
  return name.startsWith(LIVEKIT_ROOM_PREFIX) ? name.slice(LIVEKIT_ROOM_PREFIX.length) : null;
}

/** What a member may publish in a voice channel: their voice and their screen (+ its sound). */
export const VOICE_PUBLISH_SOURCES: TrackSource[] = [
  TrackSource.MICROPHONE,
  TrackSource.SCREEN_SHARE,
  TrackSource.SCREEN_SHARE_AUDIO,
];

/**
 * The SFU enforces this grant: members can join exactly this room and publish
 * voice + screen share. Nobody may publish data packets (all text goes through
 * the server) or change their own name/metadata.
 */
export function buildVoiceGrant(roomName: string): VideoGrant {
  return {
    room: roomName,
    roomJoin: true,
    roomCreate: false,
    roomAdmin: false,
    roomList: false,
    canSubscribe: true,
    canPublish: true,
    canPublishSources: VOICE_PUBLISH_SOURCES,
    canPublishData: false,
    canUpdateOwnMetadata: false,
    hidden: false,
  };
}

export type ParticipantMetadata = { avatar: string; username: string };

export function parseParticipantMetadata(metadata: string | undefined | null): ParticipantMetadata | null {
  if (!metadata) return null;
  try {
    const value = JSON.parse(metadata) as Partial<ParticipantMetadata>;
    return {
      avatar: typeof value.avatar === "string" ? value.avatar : "violet",
      username: typeof value.username === "string" ? value.username : "",
    };
  } catch {
    return null;
  }
}

export type CreateVoiceTokenParams = {
  apiKey: string;
  apiSecret: string;
  channelId: string;
  identity: string;
  name: string;
  metadata: ParticipantMetadata;
  /** Token lifetime. Connected clients are refreshed by the SFU automatically. */
  ttlSeconds?: number;
};

export async function createVoiceToken(params: CreateVoiceTokenParams): Promise<string> {
  const token = new AccessToken(params.apiKey, params.apiSecret, {
    identity: params.identity,
    name: params.name,
    metadata: JSON.stringify(params.metadata),
    ttl: params.ttlSeconds ?? 60 * 60,
  });
  token.addGrant(buildVoiceGrant(voiceRoomName(params.channelId)));
  return token.toJwt();
}
