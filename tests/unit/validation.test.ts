import { describe, expect, it } from "vitest";
import { MESSAGE_MAX_LENGTH } from "@/lib/constants";
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  sanitizeDisplayText,
  updateProfileSchema,
  usernameSchema,
} from "@/lib/validation/auth";
import {
  createChannelSchema,
  createGroupSchema,
  friendRequestSchema,
  idSchema,
  messageSchema,
  normaliseChannelName,
  sanitizeMessageText,
  voiceStateSchema,
} from "@/lib/validation/social";

describe("registerSchema", () => {
  it("normalises email, username and display name", () => {
    const parsed = registerSchema.parse({ name: "  Alex   Doe ", username: " Alex.Doe ", email: "  Alex@Example.COM ", password: "secret123" });
    expect(parsed).toEqual({ name: "Alex Doe", username: "alex.doe", email: "alex@example.com", password: "secret123" });
  });

  it.each([
    ["too short", "a1b2"],
    ["no digit", "onlyletters"],
    ["no letter", "1234567890"],
    ["too long", `a1${"x".repeat(200)}`],
  ])("rejects weak password (%s)", (_label, password) => {
    expect(registerSchema.safeParse({ name: "Alex", username: "alex", email: "a@b.co", password }).success).toBe(false);
  });

  it("rejects invalid emails and names", () => {
    expect(registerSchema.safeParse({ name: "Alex", username: "alex", email: "not-an-email", password: "secret123" }).success).toBe(false);
    expect(registerSchema.safeParse({ name: "A", username: "alex", email: "a@b.co", password: "secret123" }).success).toBe(false);
  });

  it("strips control and bidi-override characters from names", () => {
    expect(sanitizeDisplayText("Ev‮il\u0000 Name​")).toBe("Evil Name");
  });
});

describe("usernames", () => {
  it.each(["alex", "alex_99", "a.b", "zz"])("accepts %s", (value) => {
    expect(usernameSchema.safeParse(value).success).toBe(true);
  });

  it.each(["a", "has space", "émile", ".alex", "alex.", "al..ex", "x".repeat(33), "alex!"])("rejects %s", (value) => {
    expect(usernameSchema.safeParse(value).success).toBe(false);
  });

  it("friend requests accept @handles and any case", () => {
    expect(friendRequestSchema.parse({ username: " @Alex_99 " })).toEqual({ username: "alex_99" });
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

describe("groups and channels", () => {
  it("cleans group names and only accepts palette icons", () => {
    expect(createGroupSchema.parse({ name: "  Movie​  night " })).toEqual({ name: "Movie night" });
    expect(createGroupSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(createGroupSchema.safeParse({ name: "x".repeat(51) }).success).toBe(false);
    expect(createGroupSchema.safeParse({ name: "ok", icon: "https://evil.example/i.png" }).success).toBe(false);
  });

  it("text channels become kebab-case handles; voice channels keep their name", () => {
    expect(normaliseChannelName("  Movie Talk! \u{1F3AC} ", "TEXT")).toBe("movie-talk");
    expect(normaliseChannelName("Café Crème", "TEXT")).toBe("café-crème");
    expect(normaliseChannelName("  Movie   Room \u{1F3AC} ", "VOICE")).toBe("Movie Room \u{1F3AC}");
    expect(createChannelSchema.parse({ name: "Hello World", type: "TEXT" })).toEqual({ name: "hello-world", type: "TEXT" });
    expect(createChannelSchema.safeParse({ name: "!!!", type: "TEXT" }).success).toBe(false);
    expect(createChannelSchema.safeParse({ name: "x", type: "VIDEO" }).success).toBe(false);
  });
});

describe("messages", () => {
  it("keeps line breaks but strips control characters and excess blank lines", () => {
    expect(sanitizeMessageText("  hi\r\nthere\u0000‮ \n\n\n\nbye  ")).toBe("hi\nthere\n\nbye");
  });

  it("enforces length", () => {
    expect(messageSchema.safeParse({ content: "x".repeat(MESSAGE_MAX_LENGTH) }).success).toBe(true);
    expect(messageSchema.safeParse({ content: "x".repeat(MESSAGE_MAX_LENGTH + 1) }).success).toBe(false);
    expect(messageSchema.safeParse({ content: " \n " }).success).toBe(false);
  });
});

describe("ids and voice state", () => {
  it("accepts cuid-like ids only", () => {
    expect(idSchema.safeParse("cmx3uvcbb0001xoqvo92ru6ne").success).toBe(true);
    expect(idSchema.safeParse("../etc/passwd").success).toBe(false);
  });

  it("defaults voice flags and allows leaving (null channel)", () => {
    expect(voiceStateSchema.parse({ channelId: null })).toEqual({ channelId: null, muted: false, deafened: false, sharing: false });
  });
});
