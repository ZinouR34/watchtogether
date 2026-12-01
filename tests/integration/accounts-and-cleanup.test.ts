import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { runCleanup } from "@/lib/services/cleanup";
import { inviteFriend } from "@/lib/services/invites";
import { changePassword, registerUser, signOutEverywhere, updateProfile } from "@/lib/services/users";
import { makeFriends, makeGroup, makeUser } from "../helpers/factories";

const code = (c: string) => (e: unknown) => e instanceof AppError && e.code === c;

describe("accounts", () => {
  it("hashes passwords with bcrypt and never stores plaintext", async () => {
    const user = await registerUser({ name: "Alex", username: "alex", email: "alex@example.test", password: "secret123abc" }, null);
    const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).not.toContain("secret123abc");
    expect(row.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(await bcrypt.compare("secret123abc", row.passwordHash)).toBe(true);
    expect(row.username).toBe("alex");
  });

  it("rejects duplicate emails and usernames with distinct errors", async () => {
    await registerUser({ name: "Alex", username: "alex", email: "dup@example.test", password: "secret123abc" }, null);
    await expect(
      registerUser({ name: "Other", username: "other", email: "dup@example.test", password: "secret123abc" }, null),
    ).rejects.toSatisfy(code("EMAIL_TAKEN"));
    await expect(
      registerUser({ name: "Other", username: "alex", email: "other@example.test", password: "secret123abc" }, null),
    ).rejects.toSatisfy(code("USERNAME_TAKEN"));
  });

  it("rate-limits sign-ups per IP", async () => {
    for (let i = 0; i < 10; i++) {
      await registerUser({ name: "Bot", username: `bot${i}`, email: `bot${i}@example.test`, password: "secret123abc" }, "203.0.113.9");
    }
    await expect(
      registerUser({ name: "Bot", username: "bot99", email: "bot99@example.test", password: "secret123abc" }, "203.0.113.9"),
    ).rejects.toSatisfy(code("RATE_LIMITED"));
  });

  it("changing the password requires the current one and revokes sessions", async () => {
    const user = await makeUser("Alex");
    await expect(changePassword(user.id, { currentPassword: "wrong-pass1", newPassword: "newsecret456" })).rejects.toSatisfy(
      code("INVALID_PASSWORD"),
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
  it("withdraws month-old unanswered invites and prunes stale rate-limit buckets", async () => {
    const owner = await makeUser("Owner");
    const friend = await makeUser("Friend");
    const other = await makeUser("Other");
    await makeFriends(owner, friend);
    await makeFriends(owner, other);
    const group = await makeGroup(owner);
    await inviteFriend(owner, group.id, friend.id);
    await inviteFriend(owner, group.id, other.id);
    await db.groupInvite.updateMany({ where: { inviteeId: friend.id }, data: { createdAt: new Date(Date.now() - 31 * 24 * 3600_000) } });
    await db.rateLimitBucket.create({ data: { key: "old", count: 1, resetAt: new Date(Date.now() - 2 * 3600_000) } });

    const result = await runCleanup();
    expect(result).toEqual({ staleInvites: 1, rateLimitBuckets: 1 });
    expect(await db.groupInvite.findMany({ select: { inviteeId: true } })).toEqual([{ inviteeId: other.id }]);
    expect(await runCleanup()).toEqual({ staleInvites: 0, rateLimitBuckets: 0 });
  });
});
