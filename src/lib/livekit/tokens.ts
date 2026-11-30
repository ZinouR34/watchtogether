import { AccessToken, TrackSource, type VideoGrant } from "livekit-server-sdk";
import { LIVEKIT_ROOM_PREFIX } from "@/lib/constants";

export type RoomRole = "HOST" | "VIEWER";

export function liveKitRoomName(roomId: string): string {
  return `${LIVEKIT_ROOM_PREFIX}${roomId}`;
}

export function roomIdFromLiveKitName(name: string): string | null {
  return name.startsWith(LIVEKIT_ROOM_PREFIX) ? name.slice(LIVEKIT_ROOM_PREFIX.length) : null;
}

export type PublishPermissionInput = {
  role: RoomRole;
  /** Per-participant mic permission (host-controlled). */
  canSpeak: boolean;
  /** Room-wide switch: may viewers use voice chat at all. */
  allowViewerMic: boolean;
};

/**
 * Which track sources a participant may publish. This is THE enforcement point
 * for "host-only streaming": viewers can never publish screen share tracks,
 * because the SFU rejects sources not listed in their token.
 */
export function allowedPublishSources(input: PublishPermissionInput): TrackSource[] {
  if (input.role === "HOST") {
    return [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO, TrackSource.MICROPHONE];
  }
  return input.canSpeak && input.allowViewerMic ? [TrackSource.MICROPHONE] : [];
}

export function buildVideoGrant(roomName: string, input: PublishPermissionInput): VideoGrant {
  const sources = allowedPublishSources(input);
  return {
    room: roomName,
    roomJoin: true,
    roomCreate: false,
    roomAdmin: false,
    roomList: false,
    canSubscribe: true,
    canPublish: sources.length > 0,
    canPublishSources: sources,
    // Only the server publishes data (chat, room events) so messages can't be spoofed.
    canPublishData: false,
    canUpdateOwnMetadata: false,
    hidden: false,
  };
}

export type ParticipantMetadata = {
  role: RoomRole;
  avatar: string;
};

export function parseParticipantMetadata(metadata: string | undefined | null): ParticipantMetadata | null {
  if (!metadata) return null;
  try {
    const value = JSON.parse(metadata) as Partial<ParticipantMetadata>;
    if (value.role !== "HOST" && value.role !== "VIEWER") return null;
    return { role: value.role, avatar: typeof value.avatar === "string" ? value.avatar : "violet" };
  } catch {
    return null;
  }
}

export type CreateTokenParams = {
  apiKey: string;
  apiSecret: string;
  roomId: string;
  identity: string;
  name: string;
  metadata: ParticipantMetadata;
  permissions: PublishPermissionInput;
  /** Token lifetime. Connected clients are refreshed by the SFU automatically. */
  ttlSeconds?: number;
};

export async function createParticipantToken(params: CreateTokenParams): Promise<string> {
  const token = new AccessToken(params.apiKey, params.apiSecret, {
    identity: params.identity,
    name: params.name,
    metadata: JSON.stringify(params.metadata),
    ttl: params.ttlSeconds ?? 60 * 60,
  });
  token.addGrant(buildVideoGrant(liveKitRoomName(params.roomId), params.permissions));
  return token.toJwt();
}
