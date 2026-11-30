import { describe, expect, it } from "vitest";
import { CHAT_MESSAGE_MAX_LENGTH, MAX_VIEWERS } from "@/lib/constants";
import { changePasswordSchema, loginSchema, registerSchema, sanitizeDisplayText, updateProfileSchema } from "@/lib/validation/auth";
import {
  chatMessageSchema,
  createRoomSchema,
  extractInviteCode,
  idSchema,
  joinRoomSchema,
  sanitizeChatMessage,
  updateRoomSchema,
} from "@/lib/validation/room";

describe("registerSchema", () => {
  it("normalises email and trims the display name", () => {
    const parsed = registerSchema.parse({ name: "  Alex   Doe ", email: "  Alex@Example.COM ", password: "secret123" });
    expect(parsed).toEqual({ name: "Alex Doe", email: "alex@example.com", password: "secret123" });
  });

  it.each([
    ["too short", "a1b2"],
    ["no digit", "onlyletters"],
    ["no letter", "1234567890"],
    ["too long", `a1${"x".repeat(200)}`],
  ])("rejects weak password (%s)", (_label, password) => {
    expect(registerSchema.safeParse({ name: "Alex", email: "a@b.co", password }).success).toBe(false);
  });

  it("rejects invalid emails and names", () => {
    expect(registerSchema.safeParse({ name: "Alex", email: "not-an-email", password: "secret123" }).success).toBe(false);
    expect(registerSchema.safeParse({ name: "A", email: "a@b.co", password: "secret123" }).success).toBe(false);
    expect(registerSchema.safeParse({ name: "x".repeat(51), email: "a@b.co", password: "secret123" }).success).toBe(false);
  });

  it("strips control and bidi-override characters from names", () => {
    expect(sanitizeDisplayText("Ev‮il\u0000 Name​")).toBe("Evil Name");
  });
});

describe("loginSchema", () => {
  it("does not enforce password rules (no hints to attackers)", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });
});

describe("profile and password schemas", () => {
  it("requires at least one profile field and a known avatar", () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
    expect(updateProfileSchema.safeParse({ avatar: "violet" }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ avatar: "https://evil.example/x.png" }).success).toBe(false);
  });

  it("requires the new password to differ", () => {
    expect(changePasswordSchema.safeParse({ currentPassword: "secret123", newPassword: "secret123" }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: "secret123", newPassword: "secret456" }).success).toBe(true);
  });
});

describe("room schemas", () => {
  it("applies defaults", () => {
    expect(createRoomSchema.parse({ name: "Movie night" })).toEqual({
      name: "Movie night",
      isPrivate: true,
      maxParticipants: MAX_VIEWERS,
      durationHours: 4,
    });
  });

  it("enforces capacity bounds (1..10 viewers)", () => {
    expect(createRoomSchema.safeParse({ name: "x", maxParticipants: 0 }).success).toBe(false);
    expect(createRoomSchema.safeParse({ name: "x", maxParticipants: MAX_VIEWERS + 1 }).success).toBe(false);
    expect(createRoomSchema.safeParse({ name: "x", maxParticipants: 2.5 }).success).toBe(false);
    expect(createRoomSchema.safeParse({ name: "x", maxParticipants: 1 }).success).toBe(true);
  });

  it("only accepts whitelisted lifetimes", () => {
    expect(createRoomSchema.safeParse({ name: "x", durationHours: 3 }).success).toBe(false);
    expect(createRoomSchema.safeParse({ name: "x", durationHours: 24 }).success).toBe(true);
  });

  it("rejects blank and overly long names", () => {
    expect(createRoomSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(createRoomSchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
  });

  it("requires at least one field when updating", () => {
    expect(updateRoomSchema.safeParse({}).success).toBe(false);
    expect(updateRoomSchema.safeParse({ allowChat: false }).success).toBe(true);
  });

  it("validates ids strictly", () => {
    expect(idSchema.safeParse("cmx3uvcbb0001xoqvo92ru6ne").success).toBe(true);
    expect(idSchema.safeParse("../../etc/passwd").success).toBe(false);
    expect(idSchema.safeParse("CMX3UVCBB0001XOQVO92RU6NE").success).toBe(false);
  });
});

describe("invitation codes", () => {
  const code = "AbCdEfGhIjKlMnOpQrStUv";

  it("accepts bare codes and full links", () => {
    expect(extractInviteCode(code)).toBe(code);
    expect(extractInviteCode(`https://watch.example/join/${code}`)).toBe(code);
    expect(extractInviteCode(`  http://localhost:3000/join/${code}?utm=x  `)).toBe(code);
    expect(joinRoomSchema.parse({ invite: `https://watch.example/join/${code}` })).toEqual({ invite: code });
  });

  it("rejects garbage", () => {
    expect(extractInviteCode("short")).toBeNull();
    expect(extractInviteCode("https://watch.example/room/abc")).toBeNull();
    expect(extractInviteCode("javascript:alert(1)")).toBeNull();
    expect(joinRoomSchema.safeParse({ invite: "nope" }).success).toBe(false);
  });
});

describe("chat messages", () => {
  it("trims, strips control characters and collapses blank lines", () => {
    expect(sanitizeChatMessage("  hi\u0007 there\r\n\n\n\nbye‮ ")).toBe("hi there\n\nbye");
  });

  it("enforces the length limit after sanitising", () => {
    expect(chatMessageSchema.safeParse({ content: "a".repeat(CHAT_MESSAGE_MAX_LENGTH) }).success).toBe(true);
    expect(chatMessageSchema.safeParse({ content: "a".repeat(CHAT_MESSAGE_MAX_LENGTH + 1) }).success).toBe(false);
    expect(chatMessageSchema.safeParse({ content: "   \n  " }).success).toBe(false);
    expect(chatMessageSchema.safeParse({ content: 42 }).success).toBe(false);
  });
});
