"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RoomEvent, type Room } from "livekit-client";
import { apiFetch } from "@/lib/api/client";
import type { ParticipantDto } from "@/types/api";

/**
 * Room membership (from the API), refreshed whenever someone connects or
 * disconnects. Live state (speaking, mic, quality) comes from LiveKit directly.
 */
export function useMembers(roomId: string, room: Room) {
  const [members, setMembers] = useState<ParticipantDto[]>([]);
  const [version, setVersion] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Debounced refetch (bursts of join/leave events collapse into one request). */
  const refresh = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setVersion((v) => v + 1), 400);
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ participants: ParticipantDto[] }>(`/api/rooms/${roomId}/participants`)
      .then((res) => {
        if (!cancelled) setMembers(res.participants);
      })
      .catch(() => undefined); // keep the previous list
    return () => {
      cancelled = true;
    };
  }, [roomId, version]);

  useEffect(() => {
    room.on(RoomEvent.ParticipantConnected, refresh);
    room.on(RoomEvent.ParticipantDisconnected, refresh);
    room.on(RoomEvent.Reconnected, refresh);
    return () => {
      room.off(RoomEvent.ParticipantConnected, refresh);
      room.off(RoomEvent.ParticipantDisconnected, refresh);
      room.off(RoomEvent.Reconnected, refresh);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [refresh, room]);

  return { members, refresh };
}
