import type { MediaGateway } from "@/lib/livekit/gateway";

/**
 * In-memory MediaGateway for integration tests: records every control-plane call
 * and lets tests simulate who is connected to a voice channel on the SFU.
 */
export class FakeMediaGateway implements MediaGateway {
  connected = new Map<string, string[]>();
  calls: Array<{ method: string; args: unknown[] }> = [];
  unavailable = false;

  reset() {
    this.connected.clear();
    this.calls = [];
    this.unavailable = false;
  }

  connect(channelId: string, identity: string) {
    this.connected.set(channelId, [...(this.connected.get(channelId) ?? []), identity]);
  }

  private record(method: string, ...args: unknown[]) {
    if (this.unavailable) throw new Error("media unavailable");
    this.calls.push({ method, args });
  }

  callsTo(method: string) {
    return this.calls.filter((c) => c.method === method);
  }

  async ensureRoom(channelId: string) {
    this.record("ensureRoom", channelId);
  }
  async listParticipants(channelId: string) {
    this.record("listParticipants", channelId);
    return [...(this.connected.get(channelId) ?? [])];
  }
  async removeParticipant(channelId: string, identity: string) {
    this.record("removeParticipant", channelId, identity);
    this.connected.set(channelId, (this.connected.get(channelId) ?? []).filter((id) => id !== identity));
  }
  async deleteRoom(channelId: string) {
    this.record("deleteRoom", channelId);
    this.connected.delete(channelId);
  }
}
