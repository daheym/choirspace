import { waitForOfflineWorker } from "./offline-worker";
import { testLogin } from "./fixture-logins";
import { expect, test, type Page } from "@playwright/test";

const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
if (!["127.0.0.1", "localhost"].includes(new URL(baseUrl).hostname)) {
  throw new Error("score_loading_tests_require_local_server");
}
const choirPath = "/o/00000000-0000-0000-0000-000000000001";
const root = `${choirPath}/e/91000000-0000-4000-8000-000000000003`;

async function signIn(page: Page) {
  await page.context().addCookies([
    { name: "choirspace-locale", value: "en", url: baseUrl },
  ]);
  await page.goto(`${baseUrl}/login`);
  await waitForOfflineWorker(page);
  await page.getByLabel("Email").fill("offline-media-e2e@example.invalid");
  await page.getByLabel("Password").fill(testLogin("member"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${baseUrl}${root}`);
  // Pause persistent downloads in this document to exercise remote recovery.
  await page.goto(`${baseUrl}${choirPath}/profile`);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Clear all offline data for this choir" }).click();
  await expect(page.getByRole("button", { name: "Reload to resume" })).toBeEnabled();
  await page.locator(`a[href="${choirPath}/pieces"]:visible`).first().click();
  await page.locator(`a[href="${root}/pieces?view=all"]:visible`).click();
}

async function openScore(page: Page, slug: string) {
  await page.locator(`a[href^="${root}/pieces/${slug}"]:visible`).first().click();
}

function countScoreRequests(page: Page, fileId: string) {
  const counts = { authorization: 0, bytes: 0, errors: 0 };
  page.on("request", (request) => {
    const url = request.url();
    if (!url.includes(fileId)) return;
    if (url.includes("/offline-assets/")) counts.authorization++;
    if (url.includes("/storage/v1/object/sign/")) counts.bytes++;
  });
  page.on("pageerror", () => { counts.errors++; });
  page.on("console", (message) => { if (message.type() === "error") counts.errors++; });
  return counts;
}

async function assertNoPersistedSignedUrls(page: Page, expectEmptyAssetStore = false) {
  const leaked = await page.evaluate(async (expectEmptyAssetStore) => {
    const forbidden = /\/storage\/v1\/object\/sign\/|[?&]token=/u;
    for (const storage of [localStorage, sessionStorage]) {
      for (let i = 0; i < storage.length; i++) {
        if (forbidden.test(storage.getItem(storage.key(i)!) ?? "")) return true;
      }
    }
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) {
        if (forbidden.test(request.url)) return true;
      }
    }
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("choirspace-offline-v1");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("fixture_db_unavailable"));
    });
    try {
      for (const name of Array.from(db.objectStoreNames)) {
        const records = await new Promise<unknown[]>((resolve, reject) => {
          const request = db.transaction(name).objectStore(name).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(new Error("fixture_read_failed"));
        });
        if (expectEmptyAssetStore && name === "assets" && records.length > 0) return true;
        if (forbidden.test(JSON.stringify(records))) return true;
      }
    } finally { db.close(); }
    return false;
  }, expectEmptyAssetStore);
  expect(leaked).toBe(false);
}

test("Member PDF uses initial authorization and one PDF.js request", async ({ page }) => {
  await signIn(page);
  const counts = countScoreRequests(page, "92000000-0000-4000-8000-000000000001");
  await openScore(page, "offline-protected-media-fixture");
  await expect(page.locator(".react-pdf__Page canvas").first()).toBeVisible();
  expect(counts).toEqual({ authorization: 0, bytes: 1, errors: 0 });
  await assertNoPersistedSignedUrls(page);
});

test("Piece players reuse completed transfers after a profile clear", async ({ page }) => {
  await signIn(page);
  const pdf = countScoreRequests(page, "92000000-0000-4000-8000-000000000001");
  const audio = countScoreRequests(page, "92000000-0000-4000-8000-000000000002");
  const mixer = countScoreRequests(page, "92000000-0000-4000-8000-000000000003");
  const playback = page.getByText("Traditional playback", { exact: true }).locator("..");
  const mixerPlay = page.getByTestId("voice-mixer").getByRole("button", { name: "Play", exact: true });
  await openScore(page, "offline-protected-media-fixture");
  await expect(page.locator(".react-pdf__Page canvas").first()).toBeVisible();
  await expect(mixerPlay).toBeEnabled();
  expect(audio.bytes).toBe(0);
  await playback.getByRole("button", { name: "Play", exact: true }).click();
  await expect(playback.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  expect([pdf.bytes, audio.bytes, mixer.bytes]).toEqual([1, 1, 1]);

  await page.getByRole("link", { name: "Back to Pieces", exact: true }).click();
  await expect(page.locator(".react-pdf__Page canvas")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/offline-protected-media-fixture(?:[?#]|$)/u);
  await expect(page.locator(".react-pdf__Page canvas").first()).toBeVisible();
  await expect(mixerPlay).toBeEnabled();
  await playback.getByRole("button", { name: "Play", exact: true }).click();
  await expect(playback.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  expect([pdf.bytes, audio.bytes, mixer.bytes]).toEqual([1, 1, 1]);
  await assertNoPersistedSignedUrls(page, true);
});

test("Member OSMD and AlphaTab share one MusicXML body on open and after invalidation", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const counts = countScoreRequests(page, "92000000-0000-4000-8000-000000000006");
  for (let opened = 1; opened <= 2; opened++) {
    await openScore(page, "musicxml-finale");
    await expect(page.locator("#sheet-music svg").first()).toBeVisible();
    const musicXmlPlayer = page.getByTestId("musicxml-practice-player");
    await expect(musicXmlPlayer.locator('[data-control="play"]')).toBeEnabled();
    await expect(page.getByText("Generated playback is ready.", { exact: true })).toBeVisible();
    expect(counts).toEqual({ authorization: 0, bytes: opened, errors: 0 });
    await assertNoPersistedSignedUrls(page);
    await page.evaluate(() => window.dispatchEvent(new Event("choirspace:score-sources-invalidated")));
    await expect(page.locator("#sheet-music svg")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "MusicXML Finale", exact: true })).toBeVisible();
    expect(counts.bytes).toBe(opened);
    await page.getByRole("link", { name: "Back to Pieces", exact: true }).click();
  }
});

test("expired PDF source recovers once through the stable authorized endpoint", async ({ page, context }) => {
  await signIn(page);
  const counts = countScoreRequests(page, "92000000-0000-4000-8000-000000000001");
  let rejected = false;
  await context.route("**/storage/v1/object/sign/**", async (route) => {
    if (!rejected && route.request().url().includes("92000000-0000-4000-8000-000000000001")) {
      rejected = true;
      await route.fulfill({ status: 403, body: "" });
    } else await route.continue();
  });
  await openScore(page, "offline-protected-media-fixture");
  await expect(page.locator(".react-pdf__Page canvas").first()).toBeVisible();
  expect(rejected).toBe(true);
  expect(counts.authorization).toBe(1);
  expect(counts.bytes).toBe(2);
});

test("PDF stops after failed recovery and explicit retry reauthorizes", async ({ page, context }) => {
  await signIn(page);
  const fileId = "92000000-0000-4000-8000-000000000001";
  const counts = countScoreRequests(page, fileId);
  let rejected = false;
  let deniedRecovery = false;
  const gate = Promise.withResolvers<void>();
  await context.route("**/storage/v1/object/sign/**", async (route) => {
    if (!rejected && route.request().url().includes(fileId)) {
      rejected = true;
      await route.fulfill({ status: 401, body: "" });
    } else await route.continue();
  });
  await context.route(`**/offline-assets/${fileId}`, async (route) => {
    if (!deniedRecovery) {
      deniedRecovery = true;
      await gate.promise;
      await route.fulfill({ status: 503, body: "" });
    } else await route.continue();
  });
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await openScore(page, "offline-protected-media-fixture");
  try {
    await expect.poll(() => deniedRecovery).toBe(true);
    expect(rejected).toBe(true);
    // A user click must never be swallowed by the pending automatic attempt.
    await expect(page.locator(".react-pdf__Document")).toBeVisible();
    await expect(page.locator(".react-pdf__Document").getByRole("status")).toBeVisible();
    await expect(retry).toHaveCount(0);
  } finally {
    gate.resolve();
  }
  await expect(retry).toBeVisible();
  await expect(retry).toBeEnabled();
  await expect.poll(() => counts.authorization).toBe(1);
  await retry.click();
  await expect(page.locator(".react-pdf__Page canvas").first()).toBeVisible();
  expect(counts.authorization).toBe(2);
  expect(counts.bytes).toBe(2);
});
