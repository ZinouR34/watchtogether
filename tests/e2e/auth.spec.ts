import { expect, test } from "@playwright/test";
import { registerViaApi, uniqueUser } from "./helpers";

test.describe("authentication", () => {
  test("registration signs the user in and lands on the dashboard", async ({ page }) => {
    const user = uniqueUser("signup");
    await page.goto("/register");
    await page.getByLabel("Display name").fill(user.name);
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password", { exact: true }).fill(user.password);
    await page.getByLabel("Confirm password").fill(user.password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
  });

  test("registration shows field errors for invalid input", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Display name").fill("Al");
    await page.getByLabel("Email").fill(`weak-${Date.now()}@example.test`);
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByLabel("Confirm password").fill("short");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText(/at least 8 characters/)).toBeVisible();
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
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fdashboard/);
  });

  test("protected pages and APIs reject anonymous visitors", async ({ page, request }) => {
    await page.goto("/room/cmx3uvcbb0001xoqvo92ru6ne");
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);

    const api = await request.get("/api/rooms");
    expect(api.status()).toBe(401);
    expect((await api.json()).error.code).toBe("UNAUTHORIZED");

    const token = await request.post("/api/livekit/token", { data: { roomId: "cmx3uvcbb0001xoqvo92ru6ne" } });
    expect(token.status()).toBe(401);
  });

  test("cross-site writes are rejected", async ({ request }) => {
    const res = await request.post("/api/rooms", {
      data: { name: "csrf" },
      headers: { origin: "https://evil.example" },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).error.code).toBe("BAD_ORIGIN");
  });
});
