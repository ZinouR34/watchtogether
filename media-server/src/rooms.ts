import type { types as ms } from "mediasoup";
import type { KickReason } from "../../src/lib/media/protocol.ts";
import { Room, type RoomOptions } from "./room.ts";

/** Voice channels with someone in them. A room is created on first join and closed when the last member leaves. */
export class RoomRegistry {
  private readonly worker: ms.Worker;
  private readonly options: Omit<RoomOptions, "onClosed">;
  private readonly rooms = new Map<string, Room>();
  private readonly pending = new Map<string, Promise<Room>>();

  constructor(worker: ms.Worker, options: Omit<RoomOptions, "onClosed">) {
    this.worker = worker;
    this.options = options;
  }

  /** The open room for a voice channel, created if needed (concurrent callers share one). */
  async open(id: string): Promise<Room> {
    const existing = this.rooms.get(id);
    if (existing && !existing.closed) return existing;
    const pending = this.pending.get(id);
    if (pending) return pending;
    const promise = Room.create(id, this.worker, {
      ...this.options,
      onClosed: (room) => {
        if (this.rooms.get(room.id) === room) this.rooms.delete(room.id);
      },
    })
      .then((room) => {
        this.rooms.set(id, room);
        return room;
      })
      .finally(() => this.pending.delete(id));
    this.pending.set(id, promise);
    return promise;
  }

  get(id: string): Room | undefined {
    return this.rooms.get(id);
  }

  closeAll(reason: KickReason) {
    for (const room of [...this.rooms.values()]) room.close(reason);
  }

  stats() {
    let peers = 0;
    for (const room of this.rooms.values()) peers += room.size;
    return { rooms: this.rooms.size, peers };
  }
}
