"use client";

import { useEffect, useEffectEvent } from "react";
import { RoomEvent, type RemoteParticipant, type Room } from "livekit-client";
import { DATA_TOPIC } from "@/lib/constants";
import type { ChatEventDto, RoomEventDto } from "@/types/api";

const decoder = new TextDecoder();

/**
 * Subscribe to events the *server* publishes over the LiveKit data channel.
 * Packets from participants are ignored: viewers and hosts are issued tokens
 * without `canPublishData`, and anything with a sender identity is untrusted.
 */
export function useServerEvents(
  room: Room,
  handlers: { onRoomEvent: (event: RoomEventDto) => void; onChatEvent: (event: ChatEventDto) => void },
) {
  const onRoomEvent = useEffectEvent(handlers.onRoomEvent);
  const onChatEvent = useEffectEvent(handlers.onChatEvent);

  useEffect(() => {
    const onData = (payload: Uint8Array, participant?: RemoteParticipant, _kind?: unknown, topic?: string) => {
      if (participant) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(decoder.decode(payload));
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== "object" || !("type" in parsed)) return;
      if (topic === DATA_TOPIC.chat) onChatEvent(parsed as ChatEventDto);
      else if (topic === DATA_TOPIC.room) onRoomEvent(parsed as RoomEventDto);
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [room]);
}
