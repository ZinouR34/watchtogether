import { expect, test } from "@playwright/test";
import { closeAll, createRoomViaApi, loginViaApi, newSignedInContext, registerViaApi, uniqueUser } from "./helpers";

test.describe("rooms", () => {
  test("host creates a room from the dashboard and lands in it", async ({ page }) => {
    const user = uniqueUser("host");
    await registerViaApi(page.request, user);
    await loginViaApi(page.request, user);

    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Create room" }).first().click();
    await page.getByLabel("Room name").fill("Sunday matinee");
    await page.getByRole("dialog").getByRole("button", { name: "Create room" }).click();

    await expect(page).toHaveURL(/\/room\/[a-z0-9]+$/);
    await expect(page.getByTestId("room-name")).toHaveText("Sunday matinee");
    await expect(page.getByTestId("stage-share-button")).toBeVisible();

    // Invite link is available to the host.
    await page.getByRole("button", { name: "Invite friends" }).click();
    await expect(page.getByTestId("invite-url")).toHaveValue(/\/join\/[A-Za-z0-9_-]{22}$/);

    // The room is listed on the dashboard.
    await page.goto("/dashboard");
    await expect(page.getByTestId("room-card").filter({ hasText: "Sunday matinee" })).toBeVisible();
  });

  test("a friend joins through the invitation link, chats, and leaves", async ({ browser }) => {
    const host = await newSignedInContext(browser, "host");
    const room = await createRoomViaApi(host.context.request, { name: "Invite flow" });
    const hostPage = await host.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    await expect(hostPage.getByTestId("watch-room")).toBeVisible();

    // Guest opens the invite link while signed out → login → back to the invite.
    const guestContext = await browser.newContext();
    const guest = uniqueUser("guest");
    await registerViaApi(guestContext.request, guest);
    const guestPage = await guestContext.newPage();
    await guestPage.goto(room.inviteUrl.replace(/^https?:\/\/[^/]+/, ""));
    await expect(guestPage).toHaveURL(/\/login\?callbackUrl=%2Fjoin%2F/);
    await guestPage.getByLabel("Email").fill(guest.email);
    await guestPage.getByLabel("Password").fill(guest.password);
    await guestPage.getByRole("button", { name: "Sign in" }).click();

    await expect(guestPage.getByRole("heading", { name: "Invite flow" })).toBeVisible();
    await guestPage.getByRole("button", { name: "Join the party" }).click();
    await expect(guestPage.getByTestId("watch-room")).toBeVisible();
    await expect(guestPage.getByTestId("stage-waiting")).toBeVisible();

    // Both see two people connected.
    await expect(hostPage.getByTestId("participant-count")).toHaveText("2");
    await expect(guestPage.getByTestId("participant-count")).toHaveText("2");

    // Real-time chat in both directions.
    await guestPage.getByTestId("chat-input").fill("hi from the guest");
    await guestPage.getByTestId("chat-input").press("Enter");
    await expect(hostPage.getByTestId("chat-messages")).toContainText("hi from the guest");
    await hostPage.getByTestId("chat-input").fill("welcome!");
    await hostPage.getByTestId("chat-send").click();
    await expect(guestPage.getByTestId("chat-messages")).toContainText("welcome!");

    // Guest leaves → back on the dashboard, host sees one participant.
    await guestPage.getByTestId("leave-button").click();
    await expect(guestPage).toHaveURL(/\/dashboard$/);
    await expect(hostPage.getByTestId("participant-count")).toHaveText("1");

    await closeAll(host.context, guestContext);
  });

  test("closing the room ends it for viewers and the link stops working", async ({ browser }) => {
    const host = await newSignedInContext(browser, "host");
    const guest = await newSignedInContext(browser, "guest");
    const room = await createRoomViaApi(host.context.request, { name: "Short show" });
    expect((await guest.context.request.post("/api/rooms/join", { data: { invite: room.inviteUrl } })).status()).toBe(200);

    const hostPage = await host.context.newPage();
    const guestPage = await guest.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    await guestPage.goto(`/room/${room.id}`);
    await expect(guestPage.getByTestId("stage-waiting")).toBeVisible();

    await hostPage.getByTestId("leave-button").click();
    await hostPage.getByTestId("close-room-button").click();

    await expect(guestPage.getByText("The host ended this watch party.")).toBeVisible();
    await expect(hostPage.getByText("The host ended this watch party.")).toBeVisible();

    const third = await newSignedInContext(browser, "late");
    const late = await third.context.newPage();
    await late.goto(room.inviteUrl.replace(/^https?:\/\/[^/]+/, ""));
    await expect(late.getByText("The host has closed this room.")).toBeVisible();

    await closeAll(host.context, guest.context, third.context);
  });

  test("invalid invitations and private rooms are not accessible", async ({ browser }) => {
    const host = await newSignedInContext(browser, "host");
    const stranger = await newSignedInContext(browser, "stranger");
    const room = await createRoomViaApi(host.context.request);
    const page = await stranger.context.newPage();

    await page.goto("/join/AAAAAAAAAAAAAAAAAAAAAA");
    await expect(page.getByText("This invitation link is invalid or has been revoked.")).toBeVisible();

    const res = await page.goto(`/room/${room.id}`);
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

    const api = await stranger.context.request.get(`/api/rooms/${room.id}/messages`);
    expect(api.status()).toBe(404);

    await closeAll(host.context, stranger.context);
  });

  test("host removes a viewer, who cannot come back", async ({ browser }) => {
    const host = await newSignedInContext(browser, "host");
    const guest = await newSignedInContext(browser, "guest");
    const room = await createRoomViaApi(host.context.request);
    await guest.context.request.post("/api/rooms/join", { data: { invite: room.inviteUrl } });

    const hostPage = await host.context.newPage();
    const guestPage = await guest.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    await guestPage.goto(`/room/${room.id}`);
    await expect(hostPage.getByTestId("participant-count")).toHaveText("2");

    await hostPage.getByTestId("tab-people").click();
    hostPage.once("dialog", (d) => d.accept());
    await hostPage.getByTestId("participant-row").filter({ hasText: guest.user.name }).getByTestId("participant-actions").click();
    await hostPage.getByTestId("remove-participant").click();

    await expect(guestPage.getByText("You were removed from this room by the host.")).toBeVisible();
    const retry = await guest.context.request.post("/api/livekit/token", { data: { roomId: room.id } });
    expect(retry.status()).toBe(403);

    await closeAll(host.context, guest.context);
  });
});

test.describe("media permissions", () => {
  test("entering a room never asks for microphone or screen access by itself", async ({ browser }) => {
    const host = await newSignedInContext(browser, "host");
    const room = await createRoomViaApi(host.context.request);
    const page = await host.context.newPage();
    await page.addInitScript(() => {
      const calls = { gum: 0, gdm: 0 };
      (window as unknown as { __mediaCalls: typeof calls }).__mediaCalls = calls;
      const md = navigator.mediaDevices;
      if (!md) return;
      const gum = md.getUserMedia?.bind(md);
      const gdm = md.getDisplayMedia?.bind(md);
      if (gum) md.getUserMedia = (c) => ((calls.gum += 1), gum(c));
      if (gdm) md.getDisplayMedia = (c) => ((calls.gdm += 1), gdm(c));
    });
    await page.goto(`/room/${room.id}`);
    await expect(page.getByTestId("stage-share-button")).toBeVisible();
    await page.waitForTimeout(2_000);
    const calls = await page.evaluate(() => (window as unknown as { __mediaCalls: { gum: number; gdm: number } }).__mediaCalls);
    expect(calls).toEqual({ gum: 0, gdm: 0 });
    await host.context.close();
  });
});

test.describe("account pages", () => {
  test("profile and settings update the display name", async ({ page }) => {
    const user = uniqueUser("profile");
    await registerViaApi(page.request, user);
    await loginViaApi(page.request, user);

    await page.goto("/dashboard/settings");
    await page.getByLabel("Display name").fill("Renamed Viewer");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Profile updated.")).toBeVisible();

    await page.goto("/dashboard/profile");
    await expect(page.getByRole("heading", { name: "Renamed Viewer" })).toBeVisible();
    await expect(page.getByText("Rooms hosted")).toBeVisible();
  });
});
