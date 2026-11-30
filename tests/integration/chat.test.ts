import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { DATA_TOPIC } from "@/lib/constants";
import { AppError } from "@/lib/errors";
import { listMessages, postMessage } from "@/lib/services/messages";
import { joinRoom, removeParticipant, updateRoomSettings } from "@/lib/services/rooms";
import { makeRoom, makeUser } from "../helpers/factories";
import { media } from "../helpers/media-instance";

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

async function setup() {
  const host = await makeUser("Host");
  const guest = await makeUser("Guest");
  const room = await makeRoom(host);
  await joinRoom(guest, { inviteCode: room.inviteCode });
  return { host, guest, room };
}

describe("chat", () => {
  it("persists, broadcasts from the server and lists messages in order", async () => {
    const { host, guest, room } = await setup();
    const first = await postMessage(guest, room.id, "  hello <b>world</b>  ");
    await postMessage(host, room.id, "welcome!");

    expect(first.content).toBe("hello <b>world</b>"); // stored as text; React escapes on render
    expect(first.sender).toMatchObject({ id: guest.id, name: guest.name });

    const chatBroadcasts = media.broadcasts.filter((b) => b.topic === DATA_TOPIC.chat);
    expect(chatBroadcasts).toHaveLength(2);
    expect(chatBroadcasts[0]).toMatchObject({ roomId: room.id, payload: { type: "chat.message", message: { id: first.id } } });

    const { messages, hasMore } = await listMessages(host, room.id);
    expect(hasMore).toBe(false);
    expect(messages.map((m) => m.content)).toEqual(["hello <b>world</b>", "welcome!"]);
  });

  it("scopes messages to members of the room", async () => {
    const { room } = await setup();
    const stranger = await makeUser("Stranger");
    await expectCode(listMessages(stranger, room.id), "NOT_FOUND");
    await expectCode(postMessage(stranger, room.id, "let me in"), "NOT_FOUND");
  });

  it("does not leak messages across rooms", async () => {
    const { host, guest, room } = await setup();
    const other = await makeRoom(host);
    await postMessage(host, room.id, "room one");
    await postMessage(host, other.id, "room two");
    const { messages } = await listMessages(guest, room.id);
    expect(messages.map((m) => m.content)).toEqual(["room one"]);
    await expectCode(listMessages(guest, other.id), "NOT_FOUND");
  });

  it("blocks removed members from reading or posting", async () => {
    const { host, guest, room } = await setup();
    await removeParticipant(host, room.id, guest.id);
    await expectCode(listMessages(guest, room.id), "REMOVED_FROM_ROOM");
    await expectCode(postMessage(guest, room.id, "still here?"), "REMOVED_FROM_ROOM");
  });

  it("lets the host disable chat for viewers", async () => {
    const { host, guest, room } = await setup();
    await updateRoomSettings(host, room.id, { allowChat: false });
    await expectCode(postMessage(guest, room.id, "hi"), "CHAT_DISABLED");
    await expect(postMessage(host, room.id, "host can still talk")).resolves.toBeTruthy();
  });

  it("validates length and emptiness", async () => {
    const { guest, room } = await setup();
    await expect(postMessage(guest, room.id, "x".repeat(501))).rejects.toBeInstanceOf(ZodError);
    await expect(postMessage(guest, room.id, "   ")).rejects.toBeInstanceOf(ZodError);
    await expect(postMessage(guest, room.id, { evil: true })).rejects.toBeInstanceOf(ZodError);
  });

  it("rejects duplicate spam and rate-limits bursts", async () => {
    const { guest, room } = await setup();
    await postMessage(guest, room.id, "same");
    await expectCode(postMessage(guest, room.id, "same"), "DUPLICATE_MESSAGE");

    for (let i = 0; i < 6; i++) await postMessage(guest, room.id, `msg ${i}`);
    // 8 messages allowed per 10s window (1 + 1 duplicate attempt + 6 = 8 counted)
    await expectCode(postMessage(guest, room.id, "one too many"), "RATE_LIMITED");
  });

  it("pages history with a cursor", async () => {
    const { host, room } = await setup();
    const { db } = await import("@/lib/db/client");
    await db.roomMessage.createMany({
      data: Array.from({ length: 60 }, (_, i) => ({
        roomId: room.id,
        senderId: host.id,
        content: `m${i}`,
        createdAt: new Date(Date.now() - (60 - i) * 1000),
      })),
    });
    const page1 = await listMessages(host, room.id);
    expect(page1.messages).toHaveLength(50);
    expect(page1.hasMore).toBe(true);
    expect(page1.messages.at(-1)?.content).toBe("m59");
    const page2 = await listMessages(host, room.id, page1.messages[0].id);
    expect(page2.messages).toHaveLength(10);
    expect(page2.messages[0].content).toBe("m0");
    expect(page2.hasMore).toBe(false);
  });
});
