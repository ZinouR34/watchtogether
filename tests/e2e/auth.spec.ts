import { expect, test } from "@playwright/test";
import { registerViaApi, uniqueUser } from "./helpers";

test.describe("authentication", () => {
  test("registration with a username signs the user in and opens the app", async ({ page }) => {
    const user = uniqueUser("signup");
    await page.goto("/register");
    await page.getByLabel("Display name").fill(user.name);
    await page.getByLabel("Username").fill(user.username);
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password", { exact: true }).fill(user.password);
    await page.getByLabel("Confirm password").fill(user.password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId("friends-home")).toBeVisible();
    await expect(page.getByTestId("my-username")).toHaveText(`@${user.username}`);
  });

  test("registration shows field errors, including a taken username", async ({ page, request }) => {
    const taken = uniqueUser("taken");
    await registerViaApi(request, taken);

    await page.goto("/register");
    await page.getByLabel("Display name").fill("Al");
    await page.getByLabel("Username").fill(taken.username);
    await page.getByLabel("Email").fill(`other-${Date.now()}@example.test`);
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByLabel("Confirm password").fill("short");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText(/at least 8 characters/)).toBeVisible();

    await page.getByLabel("Password", { exact: true }).fill("long-enough-1");
    await page.getByLabel("Confirm password").fill("long-enough-1");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("That username is taken. Try another one.")).toBeVisible();
    await expect(page).toHaveURL(/\/register/);
  });

  test("login, logout and wrong password", async ({ page }) => {
    const user = uniqueUser("login");
    await registerViaApi(page.request, user);

    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill("not-the-password1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Incorrect email or password.")).toBeVisible();

    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/app$/);

    await page.getByTestId("user-menu").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fapp/);
  });

  test("the app and its APIs reject anonymous visitors; / goes to sign-in", async ({ page, request }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/app/cmx3uvcbb0001xoqvo92ru6ne/cmx3uvcbb0001xoqvo92ru6nf");
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);

    for (const path of ["/api/app", "/api/friends", "/api/groups", "/api/invites"]) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
    }
    expect((await request.get("/api/events")).status()).toBe(401);
    expect((await request.post("/api/voice/token", { data: { channelId: "cmx3uvcbb0001xoqvo92ru6ne" } })).status()).toBe(401);
  });

  test("cross-site writes are rejected", async ({ request }) => {
    const res = await request.post("/api/groups", {
      data: { name: "csrf" },
      headers: { origin: "https://evil.example" },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).error.code).toBe("BAD_ORIGIN");
  });
});
