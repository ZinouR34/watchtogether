"use client";

import { useSyncExternalStore } from "react";
import type { MediaRoom, RoomSnapshot } from "@/lib/media/client/room";

/** Live view of a voice room: who is here, their tracks, who is speaking. Re-renders on every change. */
export function useRoomSnapshot(room: MediaRoom): RoomSnapshot {
  return useSyncExternalStore(room.subscribe, room.getSnapshot, room.getSnapshot);
}
