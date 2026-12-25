import { expect, type Page } from "@playwright/test";

// Keep the first document alive until Serwist has finished installing the
// precache. A form redirect during installation can cancel its first fetches.
export async function waitForOfflineWorker(page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return registration?.active?.state ?? registration?.installing?.state ?? "unregistered";
  }), { timeout: 30_000, message: "The production service worker must activate before navigating" }).toBe("activated");
  await expect.poll(() => page.evaluate(() => {
    const controller = navigator.serviceWorker.controller;
    return controller && new URL(controller.scriptURL).pathname;
  }), { timeout: 10_000 }).toBe("/sw.js");
}
