/** DTOs shared between route handlers and client components. Dates are ISO strings. */

export type RoomStatusDto = "ACTIVE" | "CLOSED" | "EXPIRED";
export type RoleDto = "HOST" | "VIEWER";

export type UserSummaryDto = {
  id: string;
  name: string;
  avatar: string;
};

export type RoomSettingsDto = {
  id: string;
  name: string;
  isPrivate: boolean;
  maxParticipants: number;
  allowChat: boolean;
  allowViewerMic: boolean;
  status: RoomStatusDto;
  expiresAt: string;
  createdAt: string;
};

export type RoomListItemDto = RoomSettingsDto & {
  role: RoleDto;
  host: UserSummaryDto;
  onlineCount: number | null;
};

export type RoomDetailsDto = RoomSettingsDto & {
  host: UserSummaryDto;
  /** Only present for the host. */
  inviteUrl?: string;
  me: { id: string; role: RoleDto; canSpeak: boolean };
};

export type JoinPreviewDto = {
  roomId: string;
  name: string;
  host: UserSummaryDto;
  status: RoomStatusDto;
  maxParticipants: number;
  /** null when live presence is unavailable. */
  onlineViewers: number | null;
  isMember: boolean;
  isHost: boolean;
  isRemoved: boolean;
};

export type ParticipantDto = {
  userId: string;
  name: string;
  avatar: string;
  role: RoleDto;
  canSpeak: boolean;
  online: boolean;
  joinedAt: string;
};

export type ChatMessageDto = {
  id: string;
  content: string;
  createdAt: string;
  sender: UserSummaryDto;
};

export type TokenResponseDto = {
  token: string;
  serverUrl: string;
  identity: string;
  role: RoleDto;
};

/** Payloads the server broadcasts over LiveKit data channels. */
export type RoomEventDto =
  | { type: "room.updated"; room: RoomSettingsDto }
  | { type: "room.ended"; reason: "closed" | "expired" }
  | { type: "participant.updated"; userId: string; canSpeak: boolean }
  | { type: "participant.removed"; userId: string }
  | { type: "participants.changed" };

export type ChatEventDto = { type: "chat.message"; message: ChatMessageDto };
