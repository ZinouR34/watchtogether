import { randomBytes } from "node:crypto";
import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const PASSWORD = "e2e-Pass-2026";

export function uniqueUser(prefix = "user") {
  const id = randomBytes(4).toString("hex");
  return { name: `${prefix} ${id}`, email: `${prefix}-${id}@example.test`, password: PASSWORD };
}

/** Register through the public API (fast path for tests that are not about sign-up). */
export async function registerViaApi(request: APIRequestContext, user: ReturnType<typeof uniqueUser>) {
  const res = await request.post("/api/auth/register", { data: user });
  expect(res.status(), await res.text()).toBe(201);
}

/** Sign in through Auth.js' credentials endpoint so the context gets a session cookie. */
export async function loginViaApi(request: APIRequestContext, user: { email: string; password: string }) {
  const { csrfToken } = await (await request.get("/api/auth/csrf")).json();
  const res = await request.post("/api/auth/callback/credentials", {
    form: { csrfToken, email: user.email, password: user.password, callbackUrl: "/dashboard" },
    maxRedirects: 0,
  });
  expect([200, 302]).toContain(res.status());
  const session = await (await request.get("/api/auth/session")).json();
  expect(session?.user?.id, "session established").toBeTruthy();
  return session.user.id as string;
}

export async function newSignedInContext(browser: Browser, prefix: string, options: Parameters<Browser["newContext"]>[0] = {}) {
  const context = await browser.newContext(options);
  const user = uniqueUser(prefix);
  await registerViaApi(context.request, user);
  const id = await loginViaApi(context.request, user);
  return { context, user: { ...user, id } };
}

export async function createRoomViaApi(
  request: APIRequestContext,
  body: { name?: string; maxParticipants?: number; isPrivate?: boolean } = {},
) {
  const res = await request.post("/api/rooms", { data: { name: "E2E watch party", ...body } });
  expect(res.status(), await res.text()).toBe(201);
  const { room } = await res.json();
  return room as { id: string; name: string; inviteUrl: string };
}

export async function joinViaApi(request: APIRequestContext, inviteUrl: string) {
  const res = await request.post("/api/rooms/join", { data: { invite: inviteUrl } });
  return res;
}

export async function openRoom(page: Page, roomId: string) {
  await page.goto(`/room/${roomId}`);
  await expect(page.getByTestId("watch-room")).toBeVisible({ timeout: 30_000 });
}

export async function closeAll(...contexts: BrowserContext[]) {
  await Promise.allSettled(contexts.map((c) => c.close()));
}
