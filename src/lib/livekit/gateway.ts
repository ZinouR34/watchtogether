import "server-only";
import { RoomServiceClient, TwirpError } from "livekit-server-sdk";
import { VOICE_CHANNEL_CAPACITY } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { voiceRoomName } from "./tokens";

/**
 * Abstraction over the SFU control plane (one LiveKit room per voice channel).
 * The LiveKit implementation is used in production; tests inject a fake.
 */
export interface MediaGateway {
  ensureRoom(channelId: string): Promise<void>;
  /** Identities currently connected to a voice channel. */
  listParticipants(channelId: string): Promise<string[]>;
  removeParticipant(channelId: string, identity: string): Promise<void>;
  deleteRoom(channelId: string): Promise<void>;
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

  constructor(url: string, apiKey: string, apiSecret: string) {
    this.client = new RoomServiceClient(url, apiKey, apiSecret, { requestTimeout: 8 });
  }

  async ensureRoom(channelId: string) {
    try {
      // createRoom is idempotent: it returns the existing room if present.
      await this.client.createRoom({
        name: voiceRoomName(channelId),
        maxParticipants: VOICE_CHANNEL_CAPACITY,
        emptyTimeout: 5 * 60,
        departureTimeout: 20,
      });
    } catch (error) {
      wrap(error);
    }
  }

  async listParticipants(channelId: string): Promise<string[]> {
    try {
      const participants = await this.client.listParticipants(voiceRoomName(channelId));
      return participants.map((p) => p.identity);
    } catch (error) {
      if (isNotFound(error)) return [];
      wrap(error);
    }
  }

  async removeParticipant(channelId: string, identity: string) {
    try {
      await this.client.removeParticipant(voiceRoomName(channelId), identity);
    } catch (error) {
      if (isNotFound(error)) return;
      wrap(error);
    }
  }

  async deleteRoom(channelId: string) {
    try {
      await this.client.deleteRoom(voiceRoomName(channelId));
    } catch (error) {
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
