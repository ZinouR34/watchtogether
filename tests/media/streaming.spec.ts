import { expect, test, type Page } from "@playwright/test";
import { closeAll, createRoomViaApi, newSignedInContext } from "../e2e/helpers";
import { expectVideoPlaying, measureRemoteAudio, preferSource, startSharing, statNumber } from "./helpers";

/** Attach measured stream stats to the test report (shown in the HTML report / list output). */
async function record(label: string, page: Page) {
  const stats = page.getByTestId("stream-stats");
  const value = (await stats.count())
    ? `${await stats.getAttribute("data-width")}x${await stats.getAttribute("data-height")} @ ${await stats.getAttribute("data-fps")} fps, ${(Number(await stats.getAttribute("data-bitrate")) / 1e6).toFixed(2)} Mbps`
    : "no stats";
  test.info().annotations.push({ type: "measured", description: `${label}: ${value}` });
  console.log(`[measured] ${label}: ${value}`);
}

/**
 * Real media tests: every assertion here is about actual WebRTC media flowing
 * host → LiveKit SFU → viewers (no mocks). Requires `docker compose up` (LiveKit).
 */
test.describe("live screen streaming (real LiveKit SFU)", () => {
  test("host streams 1080p screen + system audio; viewer receives it; voice chat; pause, quality switch, stop", async ({
    browser,
  }) => {
    const host = await newSignedInContext(browser, "host", { viewport: { width: 1600, height: 900 } });
    // Large viewer viewport so adaptive streaming requests the top (1080p) simulcast layer.
    const viewer = await newSignedInContext(browser, "viewer", { viewport: { width: 2560, height: 1440 } });
    await preferSource(host.context, "monitor"); // the 1920×1080 fake source
    const room = await createRoomViaApi(host.context.request, { name: "Media test" });
    expect((await viewer.context.request.post("/api/rooms/join", { data: { invite: room.inviteUrl } })).ok()).toBe(true);

    const hostPage = await host.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    await startSharing(hostPage);

    // Host publishes a 1920×1080 track (measured by the sender's own WebRTC stats).
    const hostStats = hostPage.getByTestId("stream-stats");
    await expect.poll(() => statNumber(hostStats, "data-height"), { timeout: 30_000 }).toBe(1080);
    await expect.poll(() => statNumber(hostStats, "data-fps"), { timeout: 30_000 }).toBeGreaterThanOrEqual(20);

    const viewerPage = await viewer.context.newPage();
    await viewerPage.goto(`/room/${room.id}`);
    await expectVideoPlaying(viewerPage);

    // Viewer decodes the full 1080p layer at ~30 fps.
    const viewerStats = viewerPage.getByTestId("stream-stats");
    await expect.poll(() => statNumber(viewerStats, "data-height"), { timeout: 45_000 }).toBe(1080);
    await expect.poll(() => statNumber(viewerStats, "data-fps"), { timeout: 30_000 }).toBeGreaterThanOrEqual(20);
    expect(await viewerPage.getByTestId("screen-video").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(1920);
    await viewerPage.waitForTimeout(4_000); // let bandwidth estimation settle before recording
    await record("1080p host (sent)", hostPage);
    await record("1080p viewer (received)", viewerPage);

    // System audio captured with the screen reaches the viewer (non-silent signal).
    await expect
      .poll(async () => (await measureRemoteAudio(viewerPage)).level, { timeout: 30_000, intervals: [1000] })
      .toBeGreaterThan(0.01);
    const streamAudio = await measureRemoteAudio(viewerPage);
    test.info().annotations.push({ type: "measured", description: `stream audio RMS at viewer: ${streamAudio.level.toFixed(3)}` });

    // Voice chat: viewer unmutes and the host actually receives non-silent voice audio.
    await viewerPage.getByTestId("mic-button").click();
    await expect(viewerPage.getByTestId("mic-button")).toHaveAttribute("aria-pressed", "true");
    await hostPage.getByTestId("tab-people").click();
    const viewerRow = hostPage.locator(`[data-testid="participant-row"][data-identity="${viewer.user.id}"]`);
    await expect(viewerRow.getByRole("img", { name: "Microphone on" })).toBeVisible();
    await expect
      .poll(async () => (await measureRemoteAudio(hostPage)).level, { timeout: 30_000, intervals: [1000] })
      .toBeGreaterThan(0.005);
    // The speaking indicator comes from LiveKit's active-speaker detection. Chromium's
    // synthetic mic tone is largely removed by noise suppression, so it is recorded
    // here as an observation rather than asserted.
    const spoke = await viewerRow
      .and(hostPage.locator('[data-speaking="true"]'))
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    test.info().annotations.push({ type: "measured", description: `speaking indicator fired for synthetic tone: ${spoke}` });

    // Pause / resume.
    await hostPage.getByTestId("pause-button").click();
    await expect(viewerPage.getByText("The host paused the stream")).toBeVisible();
    await hostPage.getByTestId("pause-button").click();
    await expect(viewerPage.getByText("The host paused the stream")).toBeHidden();
    await expectVideoPlaying(viewerPage);

    // Live quality switch to 720p re-publishes the track at the new resolution.
    await hostPage.getByTestId("quality-button").click();
    await hostPage.getByTestId("quality-720p").click();
    await hostPage.keyboard.press("Escape");
    await expect.poll(() => statNumber(hostStats, "data-height"), { timeout: 30_000 }).toBe(720);
    await expectVideoPlaying(viewerPage);
    await expect.poll(() => statNumber(viewerStats, "data-height"), { timeout: 45_000 }).toBe(720);
    await record("720p viewer (received)", viewerPage);

    // Stop sharing → viewers fall back to the waiting state, media torn down.
    await hostPage.getByTestId("stop-share-button").click();
    await expect(viewerPage.getByTestId("stage-waiting")).toBeVisible();
    await expect(viewerPage.getByTestId("screen-video")).toHaveCount(0);

    await closeAll(host.context, viewer.context);
  });

  test("tab is pre-selected; sharing a window warns the host and one click switches to a tab", async ({ browser }) => {
    const host = await newSignedInContext(browser, "host");
    const viewer = await newSignedInContext(browser, "viewer");
    const room = await createRoomViaApi(host.context.request, { name: "Source check" });
    await viewer.context.request.post("/api/rooms/join", { data: { invite: room.inviteUrl } });

    const hostPage = await host.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    // Default: the picker is pre-set to a browser tab (best for films).
    await startSharing(hostPage);
    await expect(hostPage.getByTestId("stage")).toHaveAttribute("data-captured-surface", "browser");
    await expect(hostPage.getByText(/You’re sharing a window/)).toHaveCount(0);
    await hostPage.getByTestId("stop-share-button").click();

    // Host picks "Window" as the preferred source → warned right after sharing starts.
    await hostPage.getByTestId("quality-button").click();
    await hostPage.getByTestId("source-window").click();
    await hostPage.keyboard.press("Escape");
    await hostPage.getByTestId("share-button").click();
    await expect(hostPage.getByTestId("stage")).toHaveAttribute("data-captured-surface", "window");
    await expect(hostPage.getByText(/You’re sharing a window/)).toBeVisible();

    const viewerPage = await viewer.context.newPage();
    await viewerPage.goto(`/room/${room.id}`);
    await expectVideoPlaying(viewerPage);

    // One click re-opens the picker on a tab; the stream continues for the viewer.
    await hostPage.getByRole("button", { name: "Share a tab instead" }).click();
    await expect(hostPage.getByTestId("stage")).toHaveAttribute("data-captured-surface", "browser");
    await expect(hostPage.getByTestId("live-badge")).toBeVisible();
    await expectVideoPlaying(viewerPage);

    await closeAll(host.context, viewer.context);
  });

  test("10 viewers watch the same stream at once; an 11th is turned away", async ({ browser }) => {
    test.setTimeout(420_000);
    const host = await newSignedInContext(browser, "host", { viewport: { width: 1280, height: 720 } });
    await preferSource(host.context, "monitor");
    const room = await createRoomViaApi(host.context.request, { name: "Full house", maxParticipants: 10 });
    const hostPage = await host.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    await startSharing(hostPage);

    const viewers = [];
    for (let i = 0; i < 10; i++) {
      // Small viewports → the SFU forwards the lower simulcast layer (adaptive bitrate).
      const v = await newSignedInContext(browser, `viewer${i}`, { viewport: { width: 960, height: 600 } });
      expect((await v.context.request.post("/api/rooms/join", { data: { invite: room.inviteUrl } })).ok()).toBe(true);
      const page = await v.context.newPage();
      await page.goto(`/room/${room.id}`);
      viewers.push({ ...v, page });
    }

    await expect(hostPage.getByTestId("participant-count")).toHaveText("11", { timeout: 60_000 });
    for (const v of viewers) await expectVideoPlaying(v.page, 90_000);

    // Every viewer is decoding frames concurrently.
    const fps = await Promise.all(
      viewers.map((v) => expect.poll(() => statNumber(v.page.getByTestId("stream-stats"), "data-fps"), { timeout: 60_000 }).toBeGreaterThan(5)),
    );
    expect(fps).toHaveLength(10);
    await hostPage.waitForTimeout(3_000);
    await record("host with 10 viewers (sent)", hostPage);
    for (const [i, v] of viewers.entries()) await record(`viewer ${i + 1}/10 (received)`, v.page);

    // The 11th viewer cannot join a full room.
    const late = await newSignedInContext(browser, "late");
    const res = await late.context.request.post("/api/rooms/join", { data: { invite: room.inviteUrl } });
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe("ROOM_FULL");

    await closeAll(host.context, late.context, ...viewers.map((v) => v.context));
  });

  test("viewer survives a network drop without duplicate subscriptions; duplicate tab is detected", async ({ browser }) => {
    const host = await newSignedInContext(browser, "host");
    const viewer = await newSignedInContext(browser, "viewer");
    const room = await createRoomViaApi(host.context.request, { name: "Flaky wifi" });
    await viewer.context.request.post("/api/rooms/join", { data: { invite: room.inviteUrl } });

    const hostPage = await host.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    await startSharing(hostPage);
    const viewerPage = await viewer.context.newPage();
    await viewerPage.goto(`/room/${room.id}`);
    await expectVideoPlaying(viewerPage);
    const audioBefore = (await measureRemoteAudio(viewerPage)).elements;

    await viewer.context.setOffline(true);
    await viewerPage.waitForTimeout(8_000);
    await viewer.context.setOffline(false);

    await expectVideoPlaying(viewerPage, 60_000);
    await expect(viewerPage.getByTestId("watch-room")).toBeVisible();
    await expect(viewerPage.locator("video")).toHaveCount(1);
    expect((await measureRemoteAudio(viewerPage)).elements).toBe(audioBefore);

    // Opening the room in a second tab replaces the first connection (same identity).
    const second = await viewer.context.newPage();
    await second.goto(`/room/${room.id}`);
    await expectVideoPlaying(second);
    await expect(viewerPage.getByText("You joined this room from another tab or device.")).toBeVisible();
    await expect(viewerPage.getByRole("button", { name: "Rejoin" })).toBeVisible();

    await closeAll(host.context, viewer.context);
  });

  test("host leaving and returning; closing the room terminates the stream for everyone", async ({ browser }) => {
    const host = await newSignedInContext(browser, "host");
    const viewer = await newSignedInContext(browser, "viewer");
    const room = await createRoomViaApi(host.context.request, { name: "Intermission" });
    await viewer.context.request.post("/api/rooms/join", { data: { invite: room.inviteUrl } });

    let hostPage = await host.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    await startSharing(hostPage);
    const viewerPage = await viewer.context.newPage();
    await viewerPage.goto(`/room/${room.id}`);
    await expectVideoPlaying(viewerPage);

    // Host's tab closes unexpectedly.
    await hostPage.close();
    await expect(viewerPage.getByText(/is not in the room right now/)).toBeVisible({ timeout: 45_000 });
    await expect(viewerPage.getByTestId("screen-video")).toHaveCount(0);

    // Host comes back and shares again; the viewer picks it up automatically.
    hostPage = await host.context.newPage();
    await hostPage.goto(`/room/${room.id}`);
    await startSharing(hostPage);
    await expectVideoPlaying(viewerPage);

    // Host ends the party.
    await hostPage.getByTestId("leave-button").click();
    await hostPage.getByTestId("close-room-button").click();
    await expect(viewerPage.getByText("The host ended this watch party.")).toBeVisible();
    await expect(viewerPage.locator("video")).toHaveCount(0);

    await closeAll(host.context, viewer.context);
  });
});
