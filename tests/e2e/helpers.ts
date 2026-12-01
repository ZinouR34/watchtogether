import { randomBytes } from "node:crypto";
import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const PASSWORD = "e2e-Pass-2026";

export function uniqueUser(prefix = "user") {
  const id = randomBytes(4).toString("hex");
  const handle = `${prefix.toLowerCase().replace(/[^a-z0-9]/g, "")}_${id}`;
  return { name: `${prefix} ${id}`, username: handle, email: `${handle}@example.test`, password: PASSWORD };
}

export type E2eUser = ReturnType<typeof uniqueUser> & { id: string };

/** Register through the public API (fast path for tests that are not about sign-up). */
export async function registerViaApi(request: APIRequestContext, user: ReturnType<typeof uniqueUser>) {
  const res = await request.post("/api/auth/register", { data: user });
  expect(res.status(), await res.text()).toBe(201);
}

/** Sign in through Auth.js' credentials endpoint so the context gets a session cookie. */
export async function loginViaApi(request: APIRequestContext, user: { email: string; password: string }) {
  const { csrfToken } = await (await request.get("/api/auth/csrf")).json();
  const res = await request.post("/api/auth/callback/credentials", {
    form: { csrfToken, email: user.email, password: user.password, callbackUrl: "/app" },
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
  return { context, user: { ...user, id } as E2eUser };
}

/** a asks, b accepts. */
export async function befriendViaApi(a: BrowserContext, b: BrowserContext, bUsername: string) {
  expect((await a.request.post("/api/friends", { data: { username: bUsername } })).status()).toBe(201);
  const { requests } = await (await b.request.get("/api/friends")).json();
  const incoming = requests.find((r: { direction: string }) => r.direction === "incoming");
  expect((await b.request.patch(`/api/friends/${incoming.id}`)).ok()).toBe(true);
}

export type GroupInfo = { id: string; name: string; channels: Array<{ id: string; name: string; type: "TEXT" | "VOICE" }> };

export async function createGroupViaApi(request: APIRequestContext, name = "E2E group"): Promise<GroupInfo> {
  const res = await request.post("/api/groups", { data: { name } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).group as GroupInfo;
}

/** Owner invites a friend, who accepts. */
export async function addToGroupViaApi(owner: BrowserContext, friend: BrowserContext, groupId: string, friendId: string) {
  expect((await owner.request.post(`/api/groups/${groupId}/invites`, { data: { userId: friendId } })).status()).toBe(201);
  const { invites } = await (await friend.request.get("/api/invites")).json();
  const invite = invites.find((i: { group: { id: string } }) => i.group.id === groupId);
  expect((await friend.request.post(`/api/invites/${invite.id}/accept`)).ok()).toBe(true);
}

export async function openApp(page: Page, path = "/app") {
  await page.goto(path);
  await expect(page.getByTestId("app-shell")).toBeVisible({ timeout: 30_000 });
}

export async function closeAll(...contexts: BrowserContext[]) {
  await Promise.allSettled(contexts.map((c) => c.close()));
}
