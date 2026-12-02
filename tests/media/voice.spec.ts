import { expect, test, type Page } from "@playwright/test";
import {
  addToGroupViaApi,
  befriendViaApi,
  closeAll,
  createGroupViaApi,
  newSignedInContext,
  openApp,
} from "../e2e/helpers";
import { expectVideoPlaying, measureRemoteAudio, preferSource, startSharing, statNumber } from "./helpers";

async function record(label: string, page: Page) {
  const stats = page.getByTestId("stream-stats");
  const value = (await stats.count())
    ? `${await stats.getAttribute("data-width")}x${await stats.getAttribute("data-height")} @ ${await stats.getAttribute("data-fps")} fps, ${(Number(await stats.getAttribute("data-bitrate")) / 1e6).toFixed(2)} Mbps`
    : "no stats";
  test.info().annotations.push({ type: "measured", description: `${label}: ${value}` });
  console.log(`[measured] ${label}: ${value}`);
}

/**
 * Real media through our media server (no mocks): two friends in a group's voice
 * channel talk to each other, one shares a screen with sound, the sidebar shows
 * who is there, muted and live — all updated live for everyone.
 */
test("voice channel: join, talk, share a screen with sound, mute, stop, leave", async ({ browser }) => {
  const alex = await newSignedInContext(browser, "alex", { viewport: { width: 1600, height: 900 } });
  // Large viewer window so adaptive streaming picks the top (1080p) layer.
  const sam = await newSignedInContext(browser, "sam", { viewport: { width: 2560, height: 1440 } });
  await preferSource(alex.context, "monitor"); // Chromium's 1920×1080 fake screen
  await befriendViaApi(alex.context, sam.context, sam.user.username);
  const group = await createGroupViaApi(alex.context.request, "Cinema");
  await addToGroupViaApi(alex.context, sam.context, group.id, sam.user.id);
  const voice = group.channels.find((c) => c.type === "VOICE")!;

  const alexPage = await alex.context.newPage();
  const samPage = await sam.context.newPage();
  await openApp(alexPage, `/app/${group.id}/${voice.id}`);
  await openApp(samPage, `/app/${group.id}/${voice.id}`);

  // Join from the channel page; both appear under the channel in everyone's sidebar.
  await alexPage.getByTestId("join-voice").click();
  await expect(alexPage.getByTestId("voice-stage")).toBeVisible({ timeout: 30_000 });
  await samPage.getByTestId("join-voice").click();
  await expect(samPage.getByTestId("voice-stage")).toBeVisible({ timeout: 30_000 });
  for (const page of [alexPage, samPage]) {
    await expect(page.getByTestId("voice-members")).toContainText(alex.user.name);
    await expect(page.getByTestId("voice-members")).toContainText(sam.user.name);
    await expect(page.getByTestId("person-tile")).toHaveCount(2);
  }

  // Voice: Sam's (fake) microphone reaches Alex.
  await expect
    .poll(async () => (await measureRemoteAudio(alexPage)).level, { timeout: 30_000, intervals: [1000] })
    .toBeGreaterThan(0.005);

  // Alex shares the screen: Sam receives 1080p video, and the sidebar says LIVE.
  await startSharing(alexPage);
  await expect(samPage.getByTestId("share-tile")).toBeVisible({ timeout: 30_000 });
  await expectVideoPlaying(samPage);
  const samStats = samPage.getByTestId("stream-stats");
  await expect.poll(() => statNumber(samStats, "data-height"), { timeout: 45_000 }).toBe(1080);
  await expect.poll(() => statNumber(samStats, "data-fps"), { timeout: 30_000 }).toBeGreaterThanOrEqual(15);
  await expect(samPage.locator(`[data-testid="voice-members"] [data-identity="${alex.user.id}"] [data-testid="live-indicator"]`)).toBeVisible();
  await samPage.waitForTimeout(3_000);
  await record("screen share received by Sam", samPage);
  await record("screen share sent by Alex", alexPage);

  // The shared screen's sound reaches Sam too.
  await expect
    .poll(async () => (await measureRemoteAudio(samPage)).level, { timeout: 30_000, intervals: [1000] })
    .toBeGreaterThan(0.01);

  // Sam mutes: Alex's sidebar shows it.
  await samPage.getByTestId("mic-button").click();
  await expect(alexPage.locator(`[data-testid="voice-members"] [data-identity="${sam.user.id}"]`).getByLabel("Muted")).toBeVisible();

  // Alex stops sharing: Sam's stage falls back to the people tiles.
  await alexPage.getByTestId("stop-share-button").click();
  await expect(samPage.getByTestId("share-tile")).toHaveCount(0);
  await expect(samPage.getByTestId("person-tile")).toHaveCount(2);

  // Sam browses to #general and stays connected (voice panel), then disconnects.
  await samPage.getByTestId("text-channel-link").first().click();
  await expect(samPage.getByTestId("text-channel")).toBeVisible();
  await expect(samPage.getByTestId("voice-panel")).toBeVisible();
  await samPage.getByTestId("voice-disconnect").click();
  await expect(samPage.getByTestId("voice-panel")).toHaveCount(0);
  await expect(alexPage.getByTestId("voice-members")).not.toContainText(sam.user.name);
  await expect(alexPage.getByTestId("person-tile")).toHaveCount(1);

  await closeAll(alex.context, sam.context);
});

/**
 * Our media server only forwards a video while someone has it on screen, and tells
 * the sharer to stop encoding layers nobody watches: when the only viewer opens a
 * text channel, the sharer's upload for the screen drops to ~0; when they come
 * back, the picture returns.
 */
test("a shared screen nobody is looking at is not sent, and comes back when someone looks", async ({ browser }) => {
  const alex = await newSignedInContext(browser, "alex", { viewport: { width: 1600, height: 900 } });
  const sam = await newSignedInContext(browser, "sam", { viewport: { width: 1600, height: 900 } });
  await preferSource(alex.context, "monitor");
  await befriendViaApi(alex.context, sam.context, sam.user.username);
  const group = await createGroupViaApi(alex.context.request, "Cinema");
  await addToGroupViaApi(alex.context, sam.context, group.id, sam.user.id);
  const voice = group.channels.find((c) => c.type === "VOICE")!;

  const alexPage = await alex.context.newPage();
  const samPage = await sam.context.newPage();
  await openApp(alexPage, `/app/${group.id}/${voice.id}`);
  await openApp(samPage, `/app/${group.id}/${voice.id}`);
  await alexPage.getByTestId("join-voice").click();
  await expect(alexPage.getByTestId("voice-stage")).toBeVisible({ timeout: 30_000 });
  await samPage.getByTestId("join-voice").click();
  await expect(samPage.getByTestId("voice-stage")).toBeVisible({ timeout: 30_000 });

  await startSharing(alexPage);
  await expectVideoPlaying(samPage);
  // Alex's stage badge shows what Alex's browser is actually sending.
  const sent = alexPage.getByTestId("stream-stats");
  await expect.poll(() => statNumber(sent, "data-bitrate"), { timeout: 30_000 }).toBeGreaterThan(200_000);
  await record("sent while Sam watches", alexPage);

  // Sam reads #general (still in voice): nobody has Alex's screen on screen.
  await samPage.getByTestId("text-channel-link").first().click();
  await expect(samPage.getByTestId("voice-panel")).toBeVisible();
  await expect.poll(() => statNumber(sent, "data-bitrate"), { timeout: 30_000, intervals: [1000] }).toBeLessThan(50_000);
  await record("sent while nobody watches", alexPage);

  // Sam opens the voice channel again: the picture comes back.
  await samPage.getByTestId("voice-channel-link").first().click();
  await expectVideoPlaying(samPage);
  await expect.poll(() => statNumber(sent, "data-bitrate"), { timeout: 30_000 }).toBeGreaterThan(200_000);
  await record("sent after Sam came back", alexPage);

  await closeAll(alex.context, sam.context);
});
