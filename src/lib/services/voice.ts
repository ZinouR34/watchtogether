import "server-only";
import { VOICE_CHANNEL_CAPACITY } from "@/lib/constants";
import { db } from "@/lib/db/client";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { getMediaGateway } from "@/lib/livekit/gateway";
import { createVoiceToken } from "@/lib/livekit/tokens";
import { enforceRateLimit, LIMITS } from "@/lib/rate-limit";
import { hub, type VoiceEntry } from "@/lib/realtime/hub";
import type { VoiceStateInput } from "@/lib/validation/social";
import type { VoiceTokenDto } from "@/types/api";
import { presenceAudience, publish, publishToGroup } from "./audience";
import { toUserDto } from "./users";

type Actor = { id: string; name: string; username: string; avatar: string | null };

async function loadVoiceChannel(channelId: string, userId: string) {
  const channel = await db.channel.findUnique({
    where: { id: channelId },
    select: {
      id: true,
      groupId: true,
      type: true,
      group: { select: { members: { where: { userId }, select: { role: true } } } },
    },
  });
  if (!channel || channel.group.members.length === 0) throw new AppError("NOT_FOUND");
  if (channel.type !== "VOICE") throw new AppError("WRONG_CHANNEL_TYPE");
  return channel;
}

/** Tell the group who is in this voice channel now. */
export async function broadcastVoiceChannel(groupId: string, channelId: string) {
  await publishToGroup(groupId, { type: "voice.state", state: hub.voiceChannelState(groupId, channelId) });
}

/**
 * Media token for one voice channel. Membership and capacity are checked here;
 * what the member may publish (voice + screen) is enforced by the SFU via the grant.
 */
export async function issueVoiceToken(actor: Actor, channelId: string): Promise<VoiceTokenDto> {
  await enforceRateLimit(`voice-token:${actor.id}`, LIMITS.voiceTokenPerUser.limit, LIMITS.voiceTokenPerUser.windowMs);
  const channel = await loadVoiceChannel(channelId, actor.id);
  const others = hub.voiceMembers(channelId).filter((e) => e.user.id !== actor.id).length;
  if (others >= VOICE_CHANNEL_CAPACITY) throw new AppError("VOICE_CHANNEL_FULL");

  await getMediaGateway().ensureRoom(channelId);
  const env = getEnv();
  const user = toUserDto(actor);
  const token = await createVoiceToken({
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
    channelId,
    identity: actor.id,
    name: actor.name,
    metadata: { avatar: user.avatar, username: actor.username },
  });
  return { token, serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL, identity: actor.id, channelId, groupId: channel.groupId };
}

/**
 * The app reports where its user is: which voice channel (or none), and whether
 * they are muted, deafened or sharing their screen. Everyone in the group sees it.
 */
export async function setVoiceState(actor: Actor, input: VoiceStateInput) {
  await enforceRateLimit(`voice-state:${actor.id}`, LIMITS.voiceStatePerUser.limit, LIMITS.voiceStatePerUser.windowMs);
  const previous = hub.getVoice(actor.id);

  if (!input.channelId) {
    if (previous) {
      hub.setVoice(actor.id, null);
      await broadcastVoiceChannel(previous.groupId, previous.channelId);
    }
    return;
  }

  const channel = await loadVoiceChannel(input.channelId, actor.id);
  hub.setVoice(actor.id, {
    user: toUserDto(actor),
    groupId: channel.groupId,
    channelId: channel.id,
    muted: input.muted,
    deafened: input.deafened,
    sharing: input.sharing,
    joinedAt: previous?.channelId === channel.id ? previous.joinedAt : new Date(),
  });
  if (previous && previous.channelId !== channel.id) await broadcastVoiceChannel(previous.groupId, previous.channelId);
  await broadcastVoiceChannel(channel.groupId, channel.id);
}

/**
 * Take people out of voice (left/removed from the group, channel or group
 * deleted): update everyone's sidebar and disconnect them from the SFU.
 */
export async function evictFromVoice(entries: VoiceEntry[], options: { notifyGroup: boolean }) {
  const gateway = getMediaGateway();
  await Promise.allSettled(entries.map((e) => gateway.removeParticipant(e.channelId, e.user.id)));
  if (!options.notifyGroup) return;
  const channels = new Map(entries.map((e) => [e.channelId, e.groupId]));
  await Promise.allSettled([...channels].map(([channelId, groupId]) => broadcastVoiceChannel(groupId, channelId)));
}

/** LiveKit webhook: someone's media connection ended (crash, network loss, kicked). */
export async function onVoiceParticipantLeft(channelId: string, userId: string) {
  const entry = hub.getVoice(userId);
  if (entry?.channelId !== channelId) return;
  hub.setVoice(userId, null);
  await broadcastVoiceChannel(entry.groupId, channelId);
}

/** Presence: friends and group co-members learn when someone opens/closes the app. */
export function registerRealtimeHandlers() {
  hub.onPresence((userId, online, voice) => {
    void (async () => {
      publish(await presenceAudience(userId), { type: "presence", userId, online });
      if (voice) await broadcastVoiceChannel(voice.groupId, voice.channelId);
    })().catch((error) => console.error("[realtime] presence update failed", error));
  });
}
