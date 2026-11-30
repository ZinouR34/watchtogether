import { TokenVerifier } from "livekit-server-sdk";
import { describe, expect, it } from "vitest";
import { MAX_ACTIVE_ROOMS_PER_HOST } from "@/lib/constants";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import {
  closeRoom,
  getInvitePreview,
  getRoomDetails,
  issueMediaToken,
  joinRoom,
  leaveRoom,
  listParticipants,
  listRoomsForUser,
  regenerateInvite,
  removeParticipant,
  setParticipantMicrophone,
  updateRoomSettings,
} from "@/lib/services/rooms";
import { makeRoom, makeUser } from "../helpers/factories";
import { media } from "../helpers/media-instance";

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

async function verify(token: string) {
  return new TokenVerifier(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!).verify(token);
}

describe("room creation", () => {
  it("creates a private room with the creator as HOST and an unguessable invite", async () => {
    const host = await makeUser("Host");
    const room = await makeRoom(host, { name: "  Friday   film  " });

    expect(room.name).toBe("Friday film");
    expect(room.status).toBe("ACTIVE");
    expect(room.me.role).toBe("HOST");
    expect(room.inviteCode).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(room.inviteUrl).toBe(`http://localhost:3000/join/${room.inviteCode}`);
    expect(new Date(room.expiresAt).getTime() - Date.now()).toBeGreaterThan(3.9 * 3600_000);

    const membership = await db.roomParticipant.findUniqueOrThrow({
      where: { roomId_userId: { roomId: room.id, userId: host.id } },
    });
    expect(membership.role).toBe("HOST");
  });

  it(`limits a host to ${MAX_ACTIVE_ROOMS_PER_HOST} active rooms`, async () => {
    const host = await makeUser("Host");
    for (let i = 0; i < MAX_ACTIVE_ROOMS_PER_HOST; i++) await makeRoom(host);
    await expectCode(makeRoom(host), "ROOM_LIMIT_REACHED");
  });

  it("lists hosted and joined rooms for the dashboard", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });
    media.connect(room.id, host.id, "HOST");

    const hostRooms = await listRoomsForUser(host.id);
    const guestRooms = await listRoomsForUser(guest.id);
    expect(hostRooms).toHaveLength(1);
    expect(hostRooms[0]).toMatchObject({ id: room.id, role: "HOST", onlineCount: 1 });
    expect(guestRooms[0]).toMatchObject({ id: room.id, role: "VIEWER" });
    expect(guestRooms[0]).not.toHaveProperty("inviteCode");
  });
});

describe("joining", () => {
  it("joins through a valid invitation and becomes a VIEWER member", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);

    const preview = await getInvitePreview(guest, room.inviteCode);
    expect(preview).toMatchObject({ roomId: room.id, isMember: false, status: "ACTIVE" });

    await expect(joinRoom(guest, { inviteCode: room.inviteCode })).resolves.toEqual({ roomId: room.id });
    const details = await getRoomDetails(guest, room.id);
    expect(details.me.role).toBe("VIEWER");
    expect(details.inviteUrl).toBeUndefined(); // only the host sees the invite link
    expect(media.broadcasts.some((b) => (b.payload as { type: string }).type === "participants.changed")).toBe(true);
  });

  it("rejects invalid and revoked invitations", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);
    await expectCode(joinRoom(guest, { inviteCode: "AAAAAAAAAAAAAAAAAAAAAA" }), "INVITE_INVALID");

    const { inviteUrl } = await regenerateInvite(host, room.id);
    await expectCode(joinRoom(guest, { inviteCode: room.inviteCode }), "INVITE_INVALID");
    const newCode = inviteUrl.split("/join/")[1];
    await expect(joinRoom(guest, { inviteCode: newCode })).resolves.toEqual({ roomId: room.id });
  });

  it("keeps private rooms invisible without the invite, but link rooms joinable by URL", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const privateRoom = await makeRoom(host);
    const linkRoom = await makeRoom(host, { isPrivate: false });

    await expectCode(getRoomDetails(guest, privateRoom.id), "NOT_FOUND");
    await expectCode(joinRoom(guest, { roomId: privateRoom.id }), "NOT_FOUND");
    await expectCode(getRoomDetails(guest, linkRoom.id), "FORBIDDEN");
    await expect(joinRoom(guest, { roomId: linkRoom.id })).resolves.toEqual({ roomId: linkRoom.id });
  });

  it("enforces capacity using live SFU presence", async () => {
    const host = await makeUser("Host");
    const room = await makeRoom(host, { maxParticipants: 2 });
    const [a, b, c] = [await makeUser("A"), await makeUser("B"), await makeUser("C")];

    media.connect(room.id, host.id, "HOST"); // the host never counts against capacity
    await joinRoom(a, { inviteCode: room.inviteCode });
    media.connect(room.id, a.id);
    await joinRoom(b, { inviteCode: room.inviteCode });
    media.connect(room.id, b.id);

    await expectCode(joinRoom(c, { inviteCode: room.inviteCode }), "ROOM_FULL");

    // A member re-requesting a token while already connected is not blocked by themselves.
    await expect(issueMediaToken(a, room.id)).resolves.toMatchObject({ role: "VIEWER" });

    // When someone leaves, the slot frees up.
    await leaveRoom(b, room.id);
    await expect(joinRoom(c, { inviteCode: room.inviteCode })).resolves.toEqual({ roomId: room.id });
  });

  it("blocks joining closed or expired rooms", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const closed = await makeRoom(host);
    await closeRoom(host, closed.id);
    await expectCode(joinRoom(guest, { inviteCode: closed.inviteCode }), "ROOM_CLOSED");

    const expired = await makeRoom(host);
    await db.room.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expectCode(joinRoom(guest, { inviteCode: expired.inviteCode }), "ROOM_EXPIRED");
    // Lazy expiry is persisted and the SFU room torn down.
    expect((await db.room.findUniqueOrThrow({ where: { id: expired.id } })).status).toBe("EXPIRED");
    expect(media.callsTo("deleteRoom").some((c) => c.args[0] === expired.id)).toBe(true);
  });
});

describe("media tokens", () => {
  it("grants the host screen-share publishing and viewers only microphone", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });

    const hostToken = await issueMediaToken(host, room.id);
    const guestToken = await issueMediaToken(guest, room.id);
    expect(hostToken.role).toBe("HOST");
    expect(guestToken.serverUrl).toBe(process.env.NEXT_PUBLIC_LIVEKIT_URL);

    const hostClaims = await verify(hostToken.token);
    const guestClaims = await verify(guestToken.token);
    expect(hostClaims.sub).toBe(host.id);
    expect(hostClaims.video?.room).toBe(`wt_${room.id}`);
    expect(hostClaims.video?.canPublishSources).toEqual(["screen_share", "screen_share_audio", "microphone"]);
    expect(guestClaims.video?.canPublishSources).toEqual(["microphone"]);
    expect(guestClaims.video?.canPublishData).toBe(false);
    expect(media.callsTo("ensureRoom")).toHaveLength(2);
  });

  it("refuses tokens to non-members and removed members", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const stranger = await makeUser("Stranger");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });

    await expectCode(issueMediaToken(stranger, room.id), "NOT_FOUND");
    await removeParticipant(host, room.id, guest.id);
    await expectCode(issueMediaToken(guest, room.id), "REMOVED_FROM_ROOM");
    await expectCode(joinRoom(guest, { inviteCode: room.inviteCode }), "REMOVED_FROM_ROOM");
  });

  it("refuses tokens when the room is full", async () => {
    const host = await makeUser("Host");
    const room = await makeRoom(host, { maxParticipants: 1 });
    const a = await makeUser("A");
    const b = await makeUser("B");
    await joinRoom(a, { inviteCode: room.inviteCode });
    await joinRoom(b, { inviteCode: room.inviteCode });
    media.connect(room.id, a.id);
    await expectCode(issueMediaToken(b, room.id), "ROOM_FULL");
    // The host can always get in.
    await expect(issueMediaToken(host, room.id)).resolves.toMatchObject({ role: "HOST" });
  });

  it("reflects host microphone revocation in new tokens and live permissions", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });

    await setParticipantMicrophone(host, room.id, guest.id, false);
    const claims = await verify((await issueMediaToken(guest, room.id)).token);
    expect(claims.video?.canPublish).toBe(false);
    expect(claims.video?.canPublishSources ?? []).toEqual([]);
    expect(media.callsTo("updatePublishPermissions")[0].args).toEqual([
      room.id,
      guest.id,
      { role: "VIEWER", canSpeak: false, allowViewerMic: true },
    ]);
    expect(media.callsTo("muteMicrophone")).toHaveLength(1);
  });
});

describe("host-only actions", () => {
  it("rejects viewers performing host actions", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const other = await makeUser("Other");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });
    await joinRoom(other, { inviteCode: room.inviteCode });

    await expectCode(updateRoomSettings(guest, room.id, { allowChat: false }), "HOST_ONLY");
    await expectCode(regenerateInvite(guest, room.id), "HOST_ONLY");
    await expectCode(closeRoom(guest, room.id), "HOST_ONLY");
    await expectCode(removeParticipant(guest, room.id, other.id), "HOST_ONLY");
    await expectCode(setParticipantMicrophone(guest, room.id, other.id, false), "HOST_ONLY");
  });

  it("does not reveal private rooms to strangers attempting host actions", async () => {
    const host = await makeUser("Host");
    const stranger = await makeUser("Stranger");
    const room = await makeRoom(host);
    await expectCode(closeRoom(stranger, room.id), "NOT_FOUND");
  });

  it("cannot remove or mute the host", async () => {
    const host = await makeUser("Host");
    const room = await makeRoom(host);
    await expectCode(removeParticipant(host, room.id, host.id), "FORBIDDEN");
  });

  it("updates settings, syncs viewer mic permissions and notifies the room", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });
    media.connect(room.id, guest.id);

    const updated = await updateRoomSettings(host, room.id, { allowViewerMic: false, maxParticipants: 3, name: "Late show" });
    expect(updated).toMatchObject({ allowViewerMic: false, maxParticipants: 3, name: "Late show" });
    expect(media.callsTo("updatePublishPermissions")[0].args[2]).toEqual({
      role: "VIEWER",
      canSpeak: true,
      allowViewerMic: false,
    });
    expect(media.callsTo("muteMicrophone")[0].args).toEqual([room.id, guest.id]);
    expect(media.broadcasts.at(-1)?.payload).toMatchObject({ type: "room.updated", room: { name: "Late show" } });
  });

  it("closing a room ends it for everyone and tears down the SFU room", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });

    await closeRoom(host, room.id);
    const row = await db.room.findUniqueOrThrow({ where: { id: room.id } });
    expect(row.status).toBe("CLOSED");
    expect(row.closedAt).not.toBeNull();
    expect(media.broadcasts.at(-1)?.payload).toEqual({ type: "room.ended", reason: "closed" });
    expect(media.callsTo("deleteRoom")[0].args).toEqual([room.id]);
    await expectCode(getRoomDetails(guest, room.id), "ROOM_CLOSED");
  });

  it("removing a participant disconnects them and lists them no more", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });
    media.connect(room.id, guest.id);

    await removeParticipant(host, room.id, guest.id);
    expect(media.callsTo("removeParticipant")[0].args).toEqual([room.id, guest.id]);
    const people = await listParticipants(host, room.id);
    expect(people.map((p) => p.userId)).toEqual([host.id]);
  });
});

describe("leaving", () => {
  it("marks the membership as left and removes the user from the SFU", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const room = await makeRoom(host);
    await joinRoom(guest, { inviteCode: room.inviteCode });

    await leaveRoom(guest, room.id);
    const m = await db.roomParticipant.findUniqueOrThrow({ where: { roomId_userId: { roomId: room.id, userId: guest.id } } });
    expect(m.leftAt).not.toBeNull();
    expect(media.callsTo("removeParticipant")[0].args).toEqual([room.id, guest.id]);
    // Members can come back while the room is active.
    await expect(issueMediaToken(guest, room.id)).resolves.toMatchObject({ role: "VIEWER" });
    const after = await db.roomParticipant.findUniqueOrThrow({ where: { roomId_userId: { roomId: room.id, userId: guest.id } } });
    expect(after.leftAt).toBeNull();
  });

  it("rejects leaving a room you never joined", async () => {
    const host = await makeUser("Host");
    const stranger = await makeUser("Stranger");
    const room = await makeRoom(host);
    await expectCode(leaveRoom(stranger, room.id), "NOT_FOUND");
  });
});
