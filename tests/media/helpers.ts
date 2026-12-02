import { expect, type BrowserContext, type Locator, type Page } from "@playwright/test";

/**
 * Pre-set the host's preferred capture source (stored like the quality popover does).
 * Chromium's fake sources differ: "monitor" = 1920×1080 @ ~20 fps, "browser" = 1280×720 @ 30 fps,
 * so tests that assert 1080p must pick the screen source.
 */
export async function preferSource(context: BrowserContext, surface: "monitor" | "window" | "browser") {
  await context.addInitScript((value) => window.localStorage.setItem("wt.surface", JSON.stringify(value)), surface);
}

/** Start sharing from the voice controls. Chromium's fake UI auto-accepts the picker (synthetic screen + audio). */
export async function startSharing(page: Page) {
  await page.getByTestId("share-button").click();
  await expect(page.getByTestId("stop-share-button")).toBeVisible({ timeout: 30_000 });
}

/** Wait until the stage video element is actually rendering decoded frames. */
export async function expectVideoPlaying(page: Page, timeout = 45_000) {
  const video = page.getByTestId("screen-video");
  await expect(video).toBeVisible({ timeout });
  await expect
    .poll(
      async () =>
        video.evaluate(async (el: HTMLVideoElement) => {
          const t0 = el.currentTime;
          await new Promise((r) => setTimeout(r, 400));
          return el.videoWidth > 0 && el.currentTime > t0;
        }),
      { timeout, intervals: [500] },
    )
    .toBe(true);
}

export async function statNumber(stats: Locator, attr: "data-width" | "data-height" | "data-fps" | "data-bitrate") {
  if (!(await stats.count())) return 0;
  return Number((await stats.getAttribute(attr)) ?? 0);
}

/**
 * Measures the loudest RMS level over ~2s across all <audio> elements the page is
 * playing (remote tracks from the media server). Proves audio actually flows end-to-end.
 */
export async function measureRemoteAudio(page: Page): Promise<{ elements: number; level: number }> {
  return page.evaluate(async () => {
    const elements = Array.from(document.querySelectorAll("audio")).filter(
      (a) => a.srcObject instanceof MediaStream && (a.srcObject as MediaStream).getAudioTracks().length > 0,
    );
    if (elements.length === 0) return { elements: 0, level: 0 };
    const ctx = new AudioContext();
    await ctx.resume();
    const analysers = elements.map((el) => {
      const source = ctx.createMediaStreamSource(el.srcObject as MediaStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      return analyser;
    });
    const buffer = new Float32Array(2048);
    let level = 0;
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 50));
      for (const analyser of analysers) {
        analyser.getFloatTimeDomainData(buffer);
        let sum = 0;
        for (const v of buffer) sum += v * v;
        level = Math.max(level, Math.sqrt(sum / buffer.length));
      }
    }
    await ctx.close();
    return { elements: elements.length, level };
  });
}
