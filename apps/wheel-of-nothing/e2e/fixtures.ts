// `test` with a `newDevice` fixture for specs that need several browsers at once. The `video`
// setting in the Playwright config only records the built-in `page`, so this records each
// device and attaches the videos to the report, named after the device.

import {
  test as base,
  type BrowserContext,
  type BrowserContextOptions,
  type Video,
} from "@playwright/test";

const DEFAULT_VIEWPORT = { width: 1280, height: 720 };

type NewDevice = (name: string, options?: BrowserContextOptions) => Promise<BrowserContext>;

export const test = base.extend<{ newDevice: NewDevice }>({
  newDevice: async ({ browser, video }, use, testInfo) => {
    const mode = typeof video === "string" ? video : video.mode;
    const devices: { name: string; context: BrowserContext; videos: Video[] }[] = [];

    await use(async (name, options = {}) => {
      const size = options.viewport ?? DEFAULT_VIEWPORT;
      const context = await browser.newContext({
        ...options,
        ...(mode === "off" ? {} : { recordVideo: { dir: testInfo.outputPath("videos"), size } }),
      });
      const videos: Video[] = [];
      context.on("page", (page) => {
        const recording = page.video();
        if (recording) videos.push(recording);
      });
      devices.push({ name, context, videos });
      return context;
    });

    const keep = mode === "on" || testInfo.status !== testInfo.expectedStatus;
    for (const { name, context, videos } of devices) {
      // A video is only complete once its context has closed.
      await context.close();
      for (const [index, recording] of videos.entries()) {
        if (keep) {
          const label = videos.length > 1 ? `${name} ${index + 1}` : name;
          const path = testInfo.outputPath(`${label}.webm`);
          await recording.saveAs(path);
          await testInfo.attach(label, { path, contentType: "video/webm" });
        }
        await recording.delete();
      }
    }
  },
});

export { expect } from "@playwright/test";
