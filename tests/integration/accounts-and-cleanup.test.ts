import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { cleanupRooms } from "@/lib/services/cleanup";
import { joinRoom } from "@/lib/services/rooms";
import { changePassword, registerUser, signOutEverywhere, updateProfile } from "@/lib/services/users";
import { makeRoom, makeUser } from "../helpers/factories";
import { media } from "../helpers/media-instance";

describe("accounts", () => {
  it("hashes passwords with bcrypt and never stores plaintext", async () => {
    const user = await registerUser({ name: "Alex", email: "alex@example.test", password: "secret123abc" }, null);
    const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).not.toContain("secret123abc");
    expect(row.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(await bcrypt.compare("secret123abc", row.passwordHash)).toBe(true);
  });

  it("rejects duplicate emails", async () => {
    await registerUser({ name: "Alex", email: "dup@example.test", password: "secret123abc" }, null);
    await expect(
      registerUser({ name: "Other", email: "dup@example.test", password: "secret123abc" }, null),
    ).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === "EMAIL_TAKEN");
  });

  it("rate-limits sign-ups per IP", async () => {
    for (let i = 0; i < 10; i++) {
      await registerUser({ name: "Bot", email: `bot${i}@example.test`, password: "secret123abc" }, "203.0.113.9");
    }
    await expect(
      registerUser({ name: "Bot", email: "bot99@example.test", password: "secret123abc" }, "203.0.113.9"),
    ).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === "RATE_LIMITED");
  });

  it("changing the password requires the current one and revokes sessions", async () => {
    const user = await makeUser("Alex");
    await expect(changePassword(user.id, { currentPassword: "wrong-pass1", newPassword: "newsecret456" })).rejects.toSatisfy(
      (e: unknown) => e instanceof AppError && e.code === "INVALID_PASSWORD",
    );
    await changePassword(user.id, { currentPassword: "secret123abc", newPassword: "newsecret456" });
    const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.sessionVersion).toBe(1);
    expect(await bcrypt.compare("newsecret456", row.passwordHash)).toBe(true);

    await signOutEverywhere(user.id);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).sessionVersion).toBe(2);
  });

  it("updates the profile", async () => {
    const user = await makeUser("Alex");
    const updated = await updateProfile(user.id, { name: "Alexandra", avatar: "rose" });
    expect(updated).toMatchObject({ name: "Alexandra", avatar: "rose" });
  });
});

describe("rate limiter", () => {
  it("counts within a window and resets afterwards", async () => {
    const key = `test:${Date.now()}`;
    expect((await rateLimit(key, 2, 200)).success).toBe(true);
    expect((await rateLimit(key, 2, 200)).success).toBe(true);
    expect((await rateLimit(key, 2, 200)).success).toBe(false);
    await new Promise((r) => setTimeout(r, 250));
    const after = await rateLimit(key, 2, 200);
    expect(after).toMatchObject({ success: true, count: 1 });
  });

  it("is atomic under concurrency", async () => {
    const key = `concurrent:${Date.now()}`;
    const results = await Promise.all(Array.from({ length: 20 }, () => rateLimit(key, 5, 10_000)));
    expect(results.filter((r) => r.success)).toHaveLength(5);
  });
});

describe("cleanup", () => {
  it("expires overdue rooms, notifies viewers and deletes the SFU room", async () => {
    const host = await makeUser("Host");
    const guest = await makeUser("Guest");
    const live = await makeRoom(host);
    const overdue = await makeRoom(host);
    await joinRoom(guest, { inviteCode: overdue.inviteCode });
    await db.room.update({ where: { id: overdue.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });

    const result = await cleanupRooms();
    expect(result.expired).toBe(1);
    expect((await db.room.findUniqueOrThrow({ where: { id: overdue.id } })).status).toBe("EXPIRED");
    expect((await db.room.findUniqueOrThrow({ where: { id: live.id } })).status).toBe("ACTIVE");
    expect(media.broadcasts).toContainEqual(
      expect.objectContaining({ roomId: overdue.id, payload: { type: "room.ended", reason: "expired" } }),
    );
    expect(media.callsTo("deleteRoom").map((c) => c.args[0])).toEqual([overdue.id]);

    // Running again is a no-op.
    expect((await cleanupRooms()).expired).toBe(0);
  });

  it("purges ended rooms (with their chat history) after the retention period", async () => {
    const host = await makeUser("Host");
    const old = await makeRoom(host);
    await db.room.update({
      where: { id: old.id },
      data: { status: "CLOSED", closedAt: new Date(Date.now() - 31 * 24 * 3600_000) },
    });
    await db.roomMessage.create({ data: { roomId: old.id, senderId: host.id, content: "bye" } });

    const result = await cleanupRooms();
    expect(result.purged).toBe(1);
    expect(await db.room.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await db.roomMessage.count({ where: { roomId: old.id } })).toBe(0);
  });
});
