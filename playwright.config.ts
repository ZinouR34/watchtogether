import { defineConfig, devices } from "@playwright/test";
import { databaseUrlFor, loadTestEnv } from "./tests/helpers/test-db";

loadTestEnv();

const PORT = Number(process.env.E2E_PORT ?? 3100);
/**
 * E2E_BASE_URL=https://… runs the suites against an already running deployment
 * (e.g. the production Docker setup rehearsed locally, see docs/ORACLE.md) instead
 * of building and serving the app here. Its certificate may be a local one.
 */
const externalBaseURL = process.env.E2E_BASE_URL;
const baseURL = externalBaseURL ?? `http://localhost:${PORT}`;

/**
 * E2E + real-media tests run against a production build on :3100 with its own
 * database (watchtogether_e2e) and the real LiveKit server from docker compose.
 * Media tests use Chromium's fake capture devices: getDisplayMedia yields a
 * 1920×1080@30 synthetic screen plus a synthetic audio track, and the fake
 * microphone emits a periodic tone.
 */
export default defineConfig({
  testDir: "tests",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    ignoreHTTPSErrors: !!externalBaseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "e2e",
      testDir: "tests/e2e",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "media",
      testDir: "tests/media",
      timeout: 300_000,
      use: {
        ...devices["Desktop Chrome"],
        permissions: ["microphone"],
        launchOptions: {
          args: [
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--autoplay-policy=no-user-gesture-required",
          ],
        },
      },
    },
  ],
  webServer: externalBaseURL
    ? undefined
    : {
        command: `npx tsx tests/helpers/prepare-e2e-db.ts && npm run build && npx next start -p ${PORT}`,
        url: `${baseURL}/api/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 600_000,
        stdout: "pipe",
        env: {
          DATABASE_URL: databaseUrlFor("e2e"),
          APP_URL: baseURL,
          ROOM_CLEANUP_INTERVAL_MS: "0",
        },
      },
});
