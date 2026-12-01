/** DTOs shared between route handlers and client components. Dates are ISO strings. */

export type UserDto = {
  id: string;
  name: string;
  username: string;
  avatar: string;
};

export type MeDto = UserDto & { email: string };

export type FriendDto = {
  friendshipId: string;
  user: UserDto;
  since: string;
};

export type FriendRequestDto = {
  id: string;
  user: UserDto;
  direction: "incoming" | "outgoing";
  createdAt: string;
};

export type FriendsStateDto = {
  friends: FriendDto[];
  requests: FriendRequestDto[];
  /** Ids of friends who are online right now. */
  online: string[];
};

export type ChannelTypeDto = "TEXT" | "VOICE";
export type GroupRoleDto = "OWNER" | "MEMBER";

export type ChannelDto = {
  id: string;
  groupId: string;
  name: string;
  type: ChannelTypeDto;
  position: number;
};

export type GroupSummaryDto = {
  id: string;
  name: string;
  icon: string;
  ownerId: string;
  role: GroupRoleDto;
  channels: ChannelDto[];
};

export type GroupMemberDto = {
  user: UserDto;
  role: GroupRoleDto;
  joinedAt: string;
};

export type GroupDetailsDto = GroupSummaryDto & {
  members: GroupMemberDto[];
  /** Friends who were invited and haven't answered yet. */
  invitedUserIds: string[];
  /** Ids of members who are online right now. */
  online: string[];
};

export type GroupInviteDto = {
  id: string;
  group: { id: string; name: string; icon: string; memberCount: number };
  inviter: UserDto;
  createdAt: string;
};

export type MessageDto = {
  id: string;
  channelId: string;
  content: string;
  createdAt: string;
  sender: UserDto;
};

export type MessagePageDto = { messages: MessageDto[]; hasMore: boolean };

export type VoiceMemberDto = {
  user: UserDto;
  muted: boolean;
  deafened: boolean;
  sharing: boolean;
  joinedAt: string;
};

export type VoiceChannelStateDto = {
  channelId: string;
  groupId: string;
  members: VoiceMemberDto[];
};

export type AppBootstrapDto = {
  me: MeDto;
  friends: FriendDto[];
  requests: FriendRequestDto[];
  groups: GroupSummaryDto[];
  invites: GroupInviteDto[];
  /** Ids of friends and group co-members who are online right now. */
  online: string[];
  /** Voice channels (of my groups) that have someone in them. */
  voice: VoiceChannelStateDto[];
};

export type VoiceTokenDto = {
  token: string;
  serverUrl: string;
  identity: string;
  channelId: string;
  groupId: string;
};

/**
 * Events pushed to a user's app over Server-Sent Events (GET /api/events).
 * Low-traffic changes say "refetch X"; high-traffic ones carry their payload.
 */
export type AppEventDto =
  | { type: "hello" }
  | { type: "friends.changed" }
  | { type: "presence"; userId: string; online: boolean }
  | { type: "groups.changed" }
  | { type: "group.members.changed"; groupId: string }
  | { type: "group.removed"; groupId: string; reason: "deleted" | "left" | "kicked" }
  | { type: "invites.changed" }
  | { type: "message.created"; message: MessageDto }
  | { type: "voice.state"; state: VoiceChannelStateDto };
