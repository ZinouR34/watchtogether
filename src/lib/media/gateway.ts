import "server-only";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { mediaApiKey } from "./keys";

/**
 * The app server's side of the media server's control API (one room per voice
 * channel). The HTTP implementation is used in production; tests inject a fake.
 */
export interface MediaGateway {
  /** Identities currently connected to a voice channel. */
  listParticipants(channelId: string): Promise<string[]>;
  removeParticipant(channelId: string, identity: string): Promise<void>;
  deleteRoom(channelId: string): Promise<void>;
}

export class HttpMediaGateway implements MediaGateway {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(baseUrl: string, secret: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.apiKey = mediaApiKey(secret);
  }

  private async call<T>(method: "GET" | "DELETE", path: string): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: { authorization: `Bearer ${this.apiKey}` },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
    } catch (error) {
      console.error("[media] request failed", error);
      throw new AppError("MEDIA_UNAVAILABLE");
    }
    if (!res.ok) {
      console.error(`[media] ${method} ${path} → ${res.status}`);
      throw new AppError("MEDIA_UNAVAILABLE");
    }
    return (await res.json()) as T;
  }

  async listParticipants(channelId: string): Promise<string[]> {
    const { identities } = await this.call<{ identities: string[] }>("GET", `/rooms/${encodeURIComponent(channelId)}/participants`);
    return identities;
  }

  async removeParticipant(channelId: string, identity: string) {
    await this.call("DELETE", `/rooms/${encodeURIComponent(channelId)}/participants/${encodeURIComponent(identity)}`);
  }

  async deleteRoom(channelId: string) {
    await this.call("DELETE", `/rooms/${encodeURIComponent(channelId)}`);
  }
}

let override: MediaGateway | null = null;
let instance: HttpMediaGateway | null = null;

export function getMediaGateway(): MediaGateway {
  if (override) return override;
  if (!instance) {
    const env = getEnv();
    instance = new HttpMediaGateway(env.MEDIA_API_URL, env.MEDIA_SECRET);
  }
  return instance;
}

/** Test hook: replace the media gateway (pass null to restore the real one). */
export function setMediaGatewayForTesting(gateway: MediaGateway | null) {
  override = gateway;
}
