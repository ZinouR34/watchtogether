import "server-only";
import type { AppEventDto, UserDto, VoiceChannelStateDto, VoiceMemberDto } from "@/types/api";

/**
 * In-process realtime hub:
 *  - the open Server-Sent-Events connections of every signed-in app (presence),
 *  - who is connected to which voice channel (voice state).
 *
 * Both are ephemeral by nature: after a server restart the apps reconnect and
 * re-announce their voice state. One hub per server process — running several
 * app instances would need a shared bus (Redis / Postgres LISTEN) behind
 * `publish`; see docs/ARCHITECTURE.md.
 */

type Connection = { id: number; userId: string; send: (event: AppEventDto) => void; close: () => void };

export type VoiceEntry = {
  user: UserDto;
  groupId: string;
  channelId: string;
  muted: boolean;
  deafened: boolean;
  sharing: boolean;
  joinedAt: Date;
};

/** A user whose last app connection dropped stays "online" this long (reconnects, reloads). */
const OFFLINE_GRACE_MS = 15_000;

type PresenceHandler = (userId: string, online: boolean, voice: VoiceEntry | null) => void;

export class RealtimeHub {
  private readonly connections = new Map<string, Set<Connection>>();
  private readonly voice = new Map<string, VoiceEntry>();
  private readonly offlineTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private nextId = 1;
  private presenceHandler: PresenceHandler | null = null;

  /** Called when a user comes online / goes offline (their voice state is cleared first). */
  onPresence(handler: PresenceHandler) {
    this.presenceHandler = handler;
  }

  connect(userId: string, send: Connection["send"], close: Connection["close"]): Connection {
    const pending = this.offlineTimers.get(userId);
    const wasOnline = this.isOnline(userId);
    if (pending) {
      clearTimeout(pending);
      this.offlineTimers.delete(userId);
    }
    const connection: Connection = { id: this.nextId++, userId, send, close };
    const set = this.connections.get(userId) ?? new Set<Connection>();
    set.add(connection);
    this.connections.set(userId, set);
    if (!wasOnline) this.presenceHandler?.(userId, true, null);
    return connection;
  }

  disconnect(connection: Connection) {
    const set = this.connections.get(connection.userId);
    if (!set?.delete(connection)) return;
    if (set.size > 0) return;
    this.connections.delete(connection.userId);
    const timer = setTimeout(() => {
      this.offlineTimers.delete(connection.userId);
      if (this.connections.has(connection.userId)) return;
      const voice = this.voice.get(connection.userId) ?? null;
      this.voice.delete(connection.userId);
      this.presenceHandler?.(connection.userId, false, voice);
    }, OFFLINE_GRACE_MS);
    timer.unref?.();
    this.offlineTimers.set(connection.userId, timer);
  }

  isOnline(userId: string): boolean {
    return this.connections.has(userId) || this.offlineTimers.has(userId);
  }

  /** Deliver an event to every open app of these users. */
  publish(userIds: Iterable<string>, event: AppEventDto) {
    for (const userId of new Set(userIds)) {
      for (const connection of this.connections.get(userId) ?? []) {
        try {
          connection.send(event);
        } catch {
          this.disconnect(connection);
        }
      }
    }
  }

  /** Close every app connection of a user (e.g. after "sign out everywhere"). */
  closeUser(userId: string) {
    for (const connection of [...(this.connections.get(userId) ?? [])]) {
      try {
        connection.close();
      } catch {
        // already closed
      }
      this.disconnect(connection);
    }
  }

  // --- voice state ---------------------------------------------------------------

  getVoice(userId: string): VoiceEntry | null {
    return this.voice.get(userId) ?? null;
  }

  /** Set or clear (entry = null) a user's voice state. Returns the previous entry. */
  setVoice(userId: string, entry: VoiceEntry | null): VoiceEntry | null {
    const previous = this.voice.get(userId) ?? null;
    if (entry) this.voice.set(userId, entry);
    else this.voice.delete(userId);
    return previous;
  }

  voiceMembers(channelId: string): VoiceEntry[] {
    return [...this.voice.values()]
      .filter((v) => v.channelId === channelId)
      .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
  }

  voiceChannelState(groupId: string, channelId: string): VoiceChannelStateDto {
    return { groupId, channelId, members: this.voiceMembers(channelId).map(toVoiceMemberDto) };
  }

  /** States of every occupied voice channel of these groups. */
  voiceStatesForGroups(groupIds: Iterable<string>): VoiceChannelStateDto[] {
    const groups = new Set(groupIds);
    const channels = new Map<string, string>();
    for (const entry of this.voice.values()) if (groups.has(entry.groupId)) channels.set(entry.channelId, entry.groupId);
    return [...channels].map(([channelId, groupId]) => this.voiceChannelState(groupId, channelId));
  }

  /** Remove everyone from voice channels matching the predicate; returns the removed entries. */
  clearVoiceWhere(predicate: (entry: VoiceEntry) => boolean): VoiceEntry[] {
    const removed: VoiceEntry[] = [];
    for (const [userId, entry] of this.voice) {
      if (predicate(entry)) {
        this.voice.delete(userId);
        removed.push(entry);
      }
    }
    return removed;
  }

  /** Test helper: forget everything. */
  reset() {
    for (const timer of this.offlineTimers.values()) clearTimeout(timer);
    this.offlineTimers.clear();
    this.connections.clear();
    this.voice.clear();
  }
}

export function toVoiceMemberDto(entry: VoiceEntry): VoiceMemberDto {
  return {
    user: entry.user,
    muted: entry.muted,
    deafened: entry.deafened,
    sharing: entry.sharing,
    joinedAt: entry.joinedAt.toISOString(),
  };
}

/** One hub per process; survives dev hot reloads. */
const globalForHub = globalThis as unknown as { __wtRealtimeHub?: RealtimeHub };
export const hub = (globalForHub.__wtRealtimeHub ??= new RealtimeHub());
