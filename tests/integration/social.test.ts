import { describe, expect, it } from "vitest";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { POST as mediaWebhook } from "@/app/api/media/webhook/route";
import { signWebhook, verifyMediaToken } from "@/lib/media/keys";
import { hub } from "@/lib/realtime/hub";
import { getAppBootstrap } from "@/lib/services/bootstrap";
import { acceptFriendRequest, areFriends, listFriends, removeFriendship, sendFriendRequest } from "@/lib/services/friends";
import {
  createChannel,
  deleteChannel,
  deleteGroup,
  getGroupDetails,
  leaveGroup,
  listGroupsFor,
  removeMember,
  renameChannel,
  updateGroup,
} from "@/lib/services/groups";
import { acceptInvite, deleteInvite, inviteFriend, listInvites } from "@/lib/services/invites";
import { listChannelMessages, postChannelMessage } from "@/lib/services/messages";
import { issueVoiceToken, onVoiceParticipantLeft, setVoiceState } from "@/lib/services/voice";
import { createChannelSchema } from "@/lib/validation/social";
import type { AppEventDto } from "@/types/api";
import { makeFriends, makeGroup, makeUser, type TestUser } from "../helpers/factories";
import { media } from "../helpers/media-instance";

const code = (c: string) => (e: unknown) => e instanceof AppError && e.code === c;

/** Open a fake app connection for a user and collect the events it receives. */
function listen(user: { id: string }) {
  const events: AppEventDto[] = [];
  hub.connect(user.id, (e) => events.push(e), () => undefined);
  return {
    events,
    types: () => events.map((e) => e.type),
    clear: () => events.splice(0),
  };
}

async function groupWithMember() {
  const owner = await makeUser("Owner");
  const member = await makeUser("Member");
  await makeFriends(owner, member);
  const group = await makeGroup(owner);
  await inviteFriend(owner, group.id, member.id);
  const [invite] = await listInvites(member.id);
  await acceptInvite(member, invite.id);
  const text = group.channels.find((c) => c.type === "TEXT")!;
  const voice = group.channels.find((c) => c.type === "VOICE")!;
  return { owner, member, group, text, voice };
}

describe("friends", () => {
  it("sends a request by username, shows it to both sides, and accepting makes them friends", async () => {
    const alex = await makeUser("Alex");
    const sam = await makeUser("Sam");
    const alexApp = listen(alex);
    const samApp = listen(sam);

    expect(await sendFriendRequest(alex, sam.username)).toEqual({ status: "sent" });
    expect(alexApp.types()).toContain("friends.changed");
    expect(samApp.types()).toContain("friends.changed");

    const samView = await listFriends(sam.id);
    expect(samView.friends).toEqual([]);
    expect(samView.requests).toEqual([expect.objectContaining({ direction: "incoming", user: expect.objectContaining({ username: alex.username }) })]);
    expect((await listFriends(alex.id)).requests[0].direction).toBe("outgoing");

    await acceptFriendRequest(sam, samView.requests[0].id);
    expect(await areFriends(alex.id, sam.id)).toBe(true);
    const alexView = await listFriends(alex.id);
    expect(alexView.friends.map((f) => f.user.id)).toEqual([sam.id]);
    expect(alexView.online).toEqual([sam.id]); // Sam's app is connected
  });

  it("adding someone who already asked you accepts their request", async () => {
    const alex = await makeUser("Alex");
    const sam = await makeUser("Sam");
    await sendFriendRequest(alex, sam.username);
    expect(await sendFriendRequest(sam, alex.username)).toEqual({ status: "accepted" });
    expect(await areFriends(alex.id, sam.id)).toBe(true);
    expect(await db.friendship.count()).toBe(1);
  });

  it("rejects unknown users, yourself, duplicates and existing friends", async () => {
    const alex = await makeUser("Alex");
    const sam = await makeUser("Sam");
    await expect(sendFriendRequest(alex, "nobody_here")).rejects.toSatisfy(code("USER_NOT_FOUND"));
    await expect(sendFriendRequest(alex, alex.username)).rejects.toSatisfy(code("CANNOT_FRIEND_SELF"));
    await sendFriendRequest(alex, sam.username);
    await expect(sendFriendRequest(alex, sam.username)).rejects.toSatisfy(code("REQUEST_ALREADY_SENT"));
    await sendFriendRequest(sam, alex.username);
    await expect(sendFriendRequest(alex, sam.username)).rejects.toSatisfy(code("ALREADY_FRIENDS"));
  });

  it("only the two people involved can decline, cancel or unfriend", async () => {
    const alex = await makeUser("Alex");
    const sam = await makeUser("Sam");
    const eve = await makeUser("Eve");
    await makeFriends(alex, sam);
    const row = await db.friendship.findFirstOrThrow();
    await expect(removeFriendship(eve, row.id)).rejects.toSatisfy(code("NOT_FOUND"));
    await expect(acceptFriendRequest(alex, row.id)).rejects.toSatisfy(code("NOT_FOUND")); // requester can't accept
    await removeFriendship(sam, row.id);
    expect(await areFriends(alex.id, sam.id)).toBe(false);
  });
});

describe("groups, invites and channels", () => {
  it("a new group has its owner, a #general text channel and a General voice channel", async () => {
    const owner = await makeUser("Owner");
    const group = await makeGroup(owner, "  Movie   night ");
    expect(group).toMatchObject({ name: "Movie night", role: "OWNER", ownerId: owner.id });
    expect(group.channels.map((c) => [c.type, c.name])).toEqual([
      ["TEXT", "general"],
      ["VOICE", "General"],
    ]);
    expect((await listGroupsFor(owner.id)).map((g) => g.id)).toEqual([group.id]);
  });

  it("only friends can be invited; the invitee accepts and becomes a member", async () => {
    const owner = await makeUser("Owner");
    const friend = await makeUser("Friend");
    const stranger = await makeUser("Stranger");
    await makeFriends(owner, friend);
    const group = await makeGroup(owner);
    const friendApp = listen(friend);

    await expect(inviteFriend(owner, group.id, stranger.id)).rejects.toSatisfy(code("NOT_FRIENDS"));
    await inviteFriend(owner, group.id, friend.id);
    expect(friendApp.types()).toContain("invites.changed");
    await expect(inviteFriend(owner, group.id, friend.id)).rejects.toSatisfy(code("ALREADY_INVITED"));
    expect((await getGroupDetails(owner, group.id)).invitedUserIds).toEqual([friend.id]);

    const [invite] = await listInvites(friend.id);
    expect(invite).toMatchObject({ group: { id: group.id, memberCount: 1 }, inviter: { id: owner.id } });
    await expect(acceptInvite(stranger, invite.id)).rejects.toSatisfy(code("NOT_FOUND"));
    friendApp.clear();
    expect(await acceptInvite(friend, invite.id)).toEqual({ groupId: group.id });
    expect(friendApp.types()).toEqual(expect.arrayContaining(["groups.changed", "invites.changed"]));

    const details = await getGroupDetails(friend, group.id);
    expect(details.members.map((m) => [m.user.id, m.role])).toEqual([
      [owner.id, "OWNER"],
      [friend.id, "MEMBER"],
    ]);
    expect(details.invitedUserIds).toEqual([]);
    await expect(inviteFriend(owner, group.id, friend.id)).rejects.toSatisfy(code("ALREADY_MEMBER"));
  });

  it("members (not only the owner) can invite their own friends; invites can be declined", async () => {
    const { group, member } = await groupWithMember();
    const pal = await makeUser("Pal");
    await makeFriends(member, pal);
    await inviteFriend(member, group.id, pal.id);
    const [invite] = await listInvites(pal.id);
    await deleteInvite(pal, invite.id);
    expect(await listInvites(pal.id)).toEqual([]);
  });

  it("outsiders can't see a group; members can't manage it", async () => {
    const { owner, member, group, text } = await groupWithMember();
    const outsider = await makeUser("Outsider");
    await expect(getGroupDetails(outsider, group.id)).rejects.toSatisfy(code("NOT_FOUND"));
    await expect(updateGroup(member, group.id, { name: "Mine now" })).rejects.toSatisfy(code("OWNER_ONLY"));
    await expect(createChannel(member, group.id, createChannelSchema.parse({ name: "x", type: "TEXT" }))).rejects.toSatisfy(
      code("OWNER_ONLY"),
    );
    await expect(deleteChannel(member, text.id)).rejects.toSatisfy(code("OWNER_ONLY"));
    await expect(removeMember(member, group.id, owner.id)).rejects.toSatisfy(code("OWNER_ONLY"));
    await expect(deleteGroup(member, group.id)).rejects.toSatisfy(code("OWNER_ONLY"));
  });

  it("the owner manages channels; a group keeps at least one text channel", async () => {
    const { owner, member, group, text } = await groupWithMember();
    const memberApp = listen(member);
    const movies = await createChannel(owner, group.id, createChannelSchema.parse({ name: "Movie Talk!", type: "TEXT" }));
    expect(movies).toMatchObject({ name: "movie-talk", type: "TEXT", position: 1 });
    const cinema = await createChannel(owner, group.id, createChannelSchema.parse({ name: "Cinema Room", type: "VOICE" }));
    expect(cinema).toMatchObject({ name: "Cinema Room", type: "VOICE" });
    expect(memberApp.types().filter((t) => t === "groups.changed")).toHaveLength(2);

    await renameChannel(owner, movies.id, "Films");
    expect((await db.channel.findUniqueOrThrow({ where: { id: movies.id } })).name).toBe("films");

    await deleteChannel(owner, movies.id);
    await expect(deleteChannel(owner, text.id)).rejects.toSatisfy(code("LAST_TEXT_CHANNEL"));
  });

  it("leaving, removing members and deleting the group notify the right people", async () => {
    const { owner, member, group } = await groupWithMember();
    await expect(leaveGroup(owner, group.id)).rejects.toSatisfy(code("OWNER_CANNOT_LEAVE"));

    const memberApp = listen(member);
    const ownerApp = listen(owner);
    await removeMember(owner, group.id, member.id);
    expect(memberApp.events).toContainEqual({ type: "group.removed", groupId: group.id, reason: "kicked" });
    expect(ownerApp.events).toContainEqual({ type: "group.members.changed", groupId: group.id });
    expect(await listGroupsFor(member.id)).toEqual([]);

    const pal = await makeUser("Pal");
    await makeFriends(owner, pal);
    await inviteFriend(owner, group.id, pal.id);
    const palApp = listen(pal);
    await deleteGroup(owner, group.id);
    expect(ownerApp.events).toContainEqual({ type: "group.removed", groupId: group.id, reason: "deleted" });
    expect(palApp.types()).toContain("invites.changed");
    expect(await db.channel.count({ where: { groupId: group.id } })).toBe(0);
    expect(media.callsTo("deleteRoom")).toHaveLength(1);
  });
});

describe("messages", () => {
  it("members post and read; every member gets it live, outsiders get nothing", async () => {
    const { owner, member, text } = await groupWithMember();
    const outsider = await makeUser("Outsider");
    const memberApp = listen(member);
    const outsiderApp = listen(outsider);

    const message = await postChannelMessage(owner, text.id, "  Popcorn\r\n\n\n\nready? ");
    expect(message.content).toBe("Popcorn\n\nready?");
    expect(memberApp.events).toContainEqual({ type: "message.created", message });
    expect(outsiderApp.events).toEqual([]);

    const page = await listChannelMessages(member, text.id);
    expect(page).toEqual({ messages: [message], hasMore: false });
    await expect(listChannelMessages(outsider, text.id)).rejects.toSatisfy(code("NOT_FOUND"));
    await expect(postChannelMessage(outsider, text.id, "hi")).rejects.toSatisfy(code("NOT_FOUND"));
    await expect(postChannelMessage(owner, text.id, "Popcorn\n\nready?")).rejects.toSatisfy(code("DUPLICATE_MESSAGE"));
    await expect(postChannelMessage(owner, text.id, "   ")).rejects.toSatisfy((e: unknown) => (e as Error).name === "ZodError");
  });

  it("voice channels don't take text messages", async () => {
    const { owner, voice } = await groupWithMember();
    await expect(postChannelMessage(owner, voice.id, "hi")).rejects.toSatisfy(code("WRONG_CHANNEL_TYPE"));
  });

  it("pages history newest-first in chronological order", async () => {
    const { owner, text } = await groupWithMember();
    await db.channelMessage.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({
        channelId: text.id,
        senderId: owner.id,
        content: `m${i}`,
        createdAt: new Date(Date.now() - (55 - i) * 1000),
      })),
    });
    const first = await listChannelMessages(owner, text.id);
    expect(first.hasMore).toBe(true);
    expect(first.messages.at(-1)?.content).toBe("m54");
    const older = await listChannelMessages(owner, text.id, first.messages[0].id);
    expect(older).toMatchObject({ hasMore: false });
    expect(older.messages.map((m) => m.content)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
  });
});

describe("voice", () => {
  it("members get a token for exactly that channel; outsiders and text channels are refused", async () => {
    const { member, voice, text } = await groupWithMember();
    const outsider = await makeUser("Outsider");
    const token = await issueVoiceToken(member, voice.id);
    expect(token).toMatchObject({ channelId: voice.id, identity: member.id, serverUrl: process.env.NEXT_PUBLIC_MEDIA_URL });
    const claims = verifyMediaToken(process.env.MEDIA_SECRET!, token.token);
    expect(claims).toMatchObject({ sub: member.id, room: voice.id, name: member.name, publish: ["mic", "screen", "screen-audio"] });
    expect(media.calls).toEqual([]); // rooms are created by the media server on first join

    await expect(issueVoiceToken(outsider, voice.id)).rejects.toSatisfy(code("NOT_FOUND"));
    await expect(issueVoiceToken(member, text.id)).rejects.toSatisfy(code("WRONG_CHANNEL_TYPE"));
  });

  it("voice state is shared with the group and follows people between channels", async () => {
    const { owner, member, group, voice } = await groupWithMember();
    const ownerApp = listen(owner);
    const second = await createChannel(owner, group.id, createChannelSchema.parse({ name: "Second", type: "VOICE" }));
    ownerApp.clear();

    await setVoiceState(member as TestUser, { channelId: voice.id, muted: true, deafened: false, sharing: false });
    const joined = ownerApp.events.find((e) => e.type === "voice.state");
    expect(joined).toMatchObject({
      state: { channelId: voice.id, groupId: group.id, members: [{ user: { id: member.id }, muted: true, sharing: false }] },
    });

    ownerApp.clear();
    await setVoiceState(member, { channelId: second.id, muted: false, deafened: false, sharing: true });
    const states = ownerApp.events.flatMap((e) => (e.type === "voice.state" ? [e.state] : []));
    expect(states).toEqual([
      expect.objectContaining({ channelId: voice.id, members: [] }),
      expect.objectContaining({ channelId: second.id, members: [expect.objectContaining({ sharing: true })] }),
    ]);
    expect((await getAppBootstrap({ ...owner, createdAt: new Date() })).voice).toHaveLength(1);

    await onVoiceParticipantLeft(second.id, member.id);
    expect((await getAppBootstrap({ ...owner, createdAt: new Date() })).voice).toEqual([]);
  });

  it("the media server's signed webhook takes someone out of voice; unsigned or forged calls are refused", async () => {
    const { member, voice } = await groupWithMember();
    await setVoiceState(member, { channelId: voice.id, muted: false, deafened: false, sharing: false });
    const body = JSON.stringify({ event: "participant_left", room: voice.id, identity: member.id, at: Date.now() });
    const call = (headers: Record<string, string>) =>
      mediaWebhook(new Request("http://localhost/api/media/webhook", { method: "POST", body, headers }));

    expect((await call({})).status).toBe(401);
    const now = Date.now();
    expect((await call({ "x-media-timestamp": String(now), "x-media-signature": signWebhook("x".repeat(40), body, now) })).status).toBe(401);
    expect(hub.getVoice(member.id)).not.toBeNull();

    const res = await call({ "x-media-timestamp": String(now), "x-media-signature": signWebhook(process.env.MEDIA_SECRET!, body, now) });
    expect(res.status).toBe(200);
    expect(hub.getVoice(member.id)).toBeNull();
  });

  it("removing someone from the group disconnects them from its voice channels", async () => {
    const { owner, member, group, voice } = await groupWithMember();
    await setVoiceState(member, { channelId: voice.id, muted: false, deafened: false, sharing: false });
    await removeMember(owner, group.id, member.id);
    expect(media.callsTo("removeParticipant").map((c) => c.args)).toEqual([[voice.id, member.id]]);
    expect(hub.getVoice(member.id)).toBeNull();
  });
});
