import "server-only";
import { DataPacket_Kind, RoomServiceClient, TrackSource, TwirpError } from "livekit-server-sdk";
import { MAX_VIEWERS } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import {
  allowedPublishSources,
  liveKitRoomName,
  parseParticipantMetadata,
  type PublishPermissionInput,
  type RoomRole,
} from "./tokens";

export type MediaParticipant = {
  identity: string;
  name: string;
  role: RoomRole | null;
  joinedAt: Date;
  isPublishingScreen: boolean;
};

/**
 * Abstraction over the SFU control plane. The LiveKit implementation is used in
 * production; tests can inject an in-memory implementation.
 */
export interface MediaGateway {
  ensureRoom(roomId: string): Promise<void>;
  listParticipants(roomId: string): Promise<MediaParticipant[]>;
  countParticipants(roomIds: string[]): Promise<Map<string, number>>;
  removeParticipant(roomId: string, identity: string): Promise<void>;
  updatePublishPermissions(roomId: string, identity: string, input: PublishPermissionInput): Promise<void>;
  muteMicrophone(roomId: string, identity: string): Promise<void>;
  deleteRoom(roomId: string): Promise<void>;
  broadcast(roomId: string, topic: string, payload: unknown, destinationIdentities?: string[]): Promise<void>;
}

/**
 * "Room / participant does not exist (right now)". LiveKit answers 404 for unknown
 * rooms and participants, and 503 "no response from servers" when a room name is
 * valid but no node currently hosts it (nobody connected yet). Neither is an outage.
 */
function isNotFound(error: unknown): boolean {
  if (!(error instanceof TwirpError)) return false;
  if (error.status === 404 || error.code === "not_found") return true;
  return error.status === 503 && /no response from servers/i.test(error.message);
}

function wrap(error: unknown): never {
  if (error instanceof AppError) throw error;
  console.error("[livekit] request failed", error);
  throw new AppError("MEDIA_UNAVAILABLE");
}

export class LiveKitGateway implements MediaGateway {
  private readonly client: RoomServiceClient;
  private readonly encoder = new TextEncoder();

  constructor(url: string, apiKey: string, apiSecret: string) {
    this.client = new RoomServiceClient(url, apiKey, apiSecret, { requestTimeout: 8 });
  }

  async ensureRoom(roomId: string) {
    try {
      // createRoom is idempotent: it returns the existing room if present.
      await this.client.createRoom({
        name: liveKitRoomName(roomId),
        maxParticipants: MAX_VIEWERS + 1,
        emptyTimeout: 10 * 60,
        departureTimeout: 30,
      });
    } catch (error) {
      wrap(error);
    }
  }

  async listParticipants(roomId: string): Promise<MediaParticipant[]> {
    try {
      const participants = await this.client.listParticipants(liveKitRoomName(roomId));
      return participants.map((p) => ({
        identity: p.identity,
        name: p.name,
        role: parseParticipantMetadata(p.metadata)?.role ?? null,
        joinedAt: new Date(Number(p.joinedAt) * 1000),
        isPublishingScreen: p.tracks.some((t) => t.source === TrackSource.SCREEN_SHARE && !t.muted),
      }));
    } catch (error) {
      if (isNotFound(error)) return [];
      wrap(error);
    }
  }

  async countParticipants(roomIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (roomIds.length === 0) return counts;
    try {
      const rooms = await this.client.listRooms(roomIds.map(liveKitRoomName));
      for (const room of rooms) counts.set(room.name.replace(/^wt_/, ""), room.numParticipants);
    } catch (error) {
      wrap(error);
    }
    return counts;
  }

  async removeParticipant(roomId: string, identity: string) {
    try {
      await this.client.removeParticipant(liveKitRoomName(roomId), identity);
    } catch (error) {
      if (isNotFound(error)) return;
      wrap(error);
    }
  }

  async updatePublishPermissions(roomId: string, identity: string, input: PublishPermissionInput) {
    const sources = allowedPublishSources(input);
    try {
      await this.client.updateParticipant(liveKitRoomName(roomId), identity, {
        permission: {
          canSubscribe: true,
          canPublish: sources.length > 0,
          canPublishSources: sources,
          canPublishData: false,
          canUpdateMetadata: false,
        },
      });
    } catch (error) {
      if (isNotFound(error)) return;
      wrap(error);
    }
  }

  async muteMicrophone(roomId: string, identity: string) {
    try {
      const participant = await this.client.getParticipant(liveKitRoomName(roomId), identity);
      const mic = participant.tracks.find((t) => t.source === TrackSource.MICROPHONE && !t.muted);
      if (mic) await this.client.mutePublishedTrack(liveKitRoomName(roomId), identity, mic.sid, true);
    } catch (error) {
      if (isNotFound(error)) return;
      wrap(error);
    }
  }

  async deleteRoom(roomId: string) {
    try {
      await this.client.deleteRoom(liveKitRoomName(roomId));
    } catch (error) {
      if (isNotFound(error)) return;
      wrap(error);
    }
  }

  async broadcast(roomId: string, topic: string, payload: unknown, destinationIdentities?: string[]) {
    try {
      await this.client.sendData(
        liveKitRoomName(roomId),
        this.encoder.encode(JSON.stringify(payload)),
        DataPacket_Kind.RELIABLE,
        { topic, destinationIdentities },
      );
    } catch (error) {
      // Broadcasting to a room nobody is connected to is not an error.
      if (isNotFound(error)) return;
      wrap(error);
    }
  }
}

let override: MediaGateway | null = null;
let instance: LiveKitGateway | null = null;

export function getMediaGateway(): MediaGateway {
  if (override) return override;
  if (!instance) {
    const env = getEnv();
    instance = new LiveKitGateway(env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  }
  return instance;
}

/** Test hook: replace the media gateway (pass null to restore the real one). */
export function setMediaGatewayForTesting(gateway: MediaGateway | null) {
  override = gateway;
}
