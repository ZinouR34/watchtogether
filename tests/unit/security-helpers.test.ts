import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { safeCallbackUrl } from "@/lib/safe-redirect";
import { classifyMediaError } from "@/lib/streaming/media-errors";

describe("safeCallbackUrl (open-redirect protection)", () => {
  it("keeps same-site relative paths", () => {
    expect(safeCallbackUrl("/app/abc/def")).toBe("/app/abc/def");
    expect(safeCallbackUrl("/app?tab=pending")).toBe("/app?tab=pending");
  });

  it.each(["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "/login", "/api/groups", "", undefined])(
    "falls back for %s",
    (value) => {
      expect(safeCallbackUrl(value as string | undefined)).toBe("/app");
    },
  );
});

describe("classifyMediaError", () => {
  it("maps DOMException names to user-facing categories", () => {
    expect(classifyMediaError({ name: "NotAllowedError" })).toBe("permission-denied");
    expect(classifyMediaError({ name: "NotFoundError" })).toBe("not-found");
    expect(classifyMediaError({ name: "NotReadableError" })).toBe("in-use");
    expect(classifyMediaError({ name: "NotSupportedError" })).toBe("unsupported");
    expect(classifyMediaError(new Error("x"))).toBe("unknown");
    expect(classifyMediaError(null)).toBe("unknown");
  });
});

describe("assertSameOrigin (CSRF defence)", () => {
  const original = { ...process.env };
  beforeEach(() => {
    Object.assign(process.env, {
      APP_URL: "https://watch.example",
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      AUTH_SECRET: "x".repeat(40),
      LIVEKIT_API_KEY: "APIkey",
      LIVEKIT_API_SECRET: "s".repeat(40),
      LIVEKIT_URL: "http://localhost:7880",
      NEXT_PUBLIC_LIVEKIT_URL: "ws://localhost:7880",
    });
    resetEnvCache();
  });
  afterEach(() => {
    process.env = { ...original };
    resetEnvCache();
  });

  it("allows same-origin and safe requests, blocks cross-site writes", async () => {
    const { assertSameOrigin } = await import("@/lib/api/handler");
    const req = (method: string, headers: Record<string, string>) =>
      new Request("https://watch.example/api/rooms", { method, headers });

    expect(() => assertSameOrigin(req("POST", { origin: "https://watch.example" }))).not.toThrow();
    expect(() => assertSameOrigin(req("GET", { origin: "https://evil.example" }))).not.toThrow();
    expect(() => assertSameOrigin(req("POST", {}))).not.toThrow(); // non-browser client
    expect(() => assertSameOrigin(req("POST", { origin: "https://evil.example" }))).toThrow(/security/i);
    expect(() => assertSameOrigin(req("DELETE", { "sec-fetch-site": "cross-site" }))).toThrow();
  });

  it("maps errors to safe JSON responses without leaking internals", async () => {
    const { errorResponse } = await import("@/lib/api/handler");
    const { AppError } = await import("@/lib/errors");
    const original = console.error;
    console.error = () => undefined;
    try {
      const internal = errorResponse(new Error("connection string postgres://secret@db"));
      expect(internal.status).toBe(500);
      expect(JSON.stringify(await internal.json())).not.toContain("secret");
    } finally {
      console.error = original;
    }
    const limited = errorResponse(new AppError("RATE_LIMITED", { details: { retryAfter: 12 } }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("12");
  });
});
