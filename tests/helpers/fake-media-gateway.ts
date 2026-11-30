import type { MediaGateway, MediaParticipant } from "@/lib/livekit/gateway";
import type { PublishPermissionInput } from "@/lib/livekit/tokens";

/**
 * In-memory MediaGateway for integration tests: records every control-plane call
 * and lets tests simulate who is connected to the SFU.
 */
export class FakeMediaGateway implements MediaGateway {
  connected = new Map<string, MediaParticipant[]>();
  calls: Array<{ method: string; args: unknown[] }> = [];
  broadcasts: Array<{ roomId: string; topic: string; payload: unknown }> = [];
  unavailable = false;

  reset() {
    this.connected.clear();
    this.calls = [];
    this.broadcasts = [];
    this.unavailable = false;
  }

  /** Simulate participants currently connected to a room. */
  connect(roomId: string, identity: string, role: "HOST" | "VIEWER" = "VIEWER") {
    const list = this.connected.get(roomId) ?? [];
    list.push({ identity, name: identity, role, joinedAt: new Date(), isPublishingScreen: false });
    this.connected.set(roomId, list);
  }

  private record(method: string, ...args: unknown[]) {
    if (this.unavailable) throw new Error("media unavailable");
    this.calls.push({ method, args });
  }

  callsTo(method: string) {
    return this.calls.filter((c) => c.method === method);
  }

  async ensureRoom(roomId: string) {
    this.record("ensureRoom", roomId);
  }
  async listParticipants(roomId: string) {
    this.record("listParticipants", roomId);
    return [...(this.connected.get(roomId) ?? [])];
  }
  async countParticipants(roomIds: string[]) {
    this.record("countParticipants", roomIds);
    return new Map(roomIds.map((id) => [id, this.connected.get(id)?.length ?? 0]));
  }
  async removeParticipant(roomId: string, identity: string) {
    this.record("removeParticipant", roomId, identity);
    this.connected.set(roomId, (this.connected.get(roomId) ?? []).filter((p) => p.identity !== identity));
  }
  async updatePublishPermissions(roomId: string, identity: string, input: PublishPermissionInput) {
    this.record("updatePublishPermissions", roomId, identity, input);
  }
  async muteMicrophone(roomId: string, identity: string) {
    this.record("muteMicrophone", roomId, identity);
  }
  async deleteRoom(roomId: string) {
    this.record("deleteRoom", roomId);
    this.connected.delete(roomId);
  }
  async broadcast(roomId: string, topic: string, payload: unknown) {
    this.record("broadcast", roomId, topic, payload);
    this.broadcasts.push({ roomId, topic, payload });
  }
}
