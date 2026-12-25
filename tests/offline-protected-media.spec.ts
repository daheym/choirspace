import { testLogin } from "./fixture-logins";
import { waitForOfflineWorker } from "./offline-worker";
import { execFileSync } from "node:child_process";
import { devices, expect, test, type Page } from "@playwright/test";

const fixture = Object.freeze({
  email: "offline-media-e2e@example.invalid",
  ensembleId: "91000000-0000-4000-8000-000000000003",
  organizationId: "00000000-0000-0000-0000-000000000001",
  ownerEmail: "offline-media-owner@example.invalid",
  ownerPassword: testLogin("owner"),
  password: testLogin("member"),
  pieceId: "91000000-0000-4000-8000-000000000006",
  pieceSlug: "offline-protected-media-fixture",
  traditionalFileId: "92000000-0000-4000-8000-000000000002",
  traditionalRevisionBFileId: "92000000-0000-4000-8000-000000000005",
  voiceFileId: "92000000-0000-4000-8000-000000000003",
});

const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const piecePath = `/o/${fixture.organizationId}/e/${fixture.ensembleId}/pieces/${fixture.pieceSlug}`;

test.use({ ...devices["Pixel 7"], actionTimeout: 15_000, locale: "en-GB" });

type StoredAsset = {
  ciphertext: Blob;
  encryptedSize: number;
  localStorageKey: string;
};
type StoredKey = { keyMaterial: CryptoKey };
type StoredManifest = {
  assetId: string;
  localStorageKey: string;
  remoteFingerprint: string;
};
type StoredPackage = { pieceId?: string; status: string; sources: string[]; error: string | null };

test("an owner can cold-start a downloaded piece offline", async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  const protectedRequests: string[] = [];
  context.on("request", (request) => {
    // NetworkOnly emits both the page request and its worker forwarding request.
    // Count each logical access once while keeping the Service Worker enabled.
    if (request.serviceWorker()) return;
    const url = request.url();
    if (url.includes("/offline-assets/") || /\/storage\/v1\/object\/(?:authenticated|sign)/u.test(url)) {
      protectedRequests.push(url);
    }
  });
  await context.addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  await page.goto(`${baseUrl}/login`);
  await waitForOfflineWorker(page);
  await page.getByLabel("Email").fill(fixture.ownerEmail);
  await page.getByLabel("Password").fill(fixture.ownerPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`/o/${fixture.organizationId}(?:/e/${fixture.ensembleId})?$`, "u"));

  const initialSetup = await page.getByRole("radio", { name: "English", exact: true }).isVisible();
  if (initialSetup) {
    await page.getByRole("radio", { name: "English", exact: true }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("How would you like to be displayed in Choirspace?").fill("Offline Media Owner");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  if (initialSetup) await page.getByRole("button", { name: "Continue in browser" }).click();

  await page.goto(`${baseUrl}${piecePath}`);
  await expect(page.getByRole("heading", { level: 1, name: "Offline Protected Media Fixture" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByTestId("offline-piece-primary-action").click();
  await expect(page.getByTestId("offline-piece-status")).toContainText("Saved on this device");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  protectedRequests.length = 0;
  await context.setOffline(true);
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Available on this device" })).toBeVisible();
  await page.getByRole("link", { name: "Offline Protected Media Fixture", exact: true }).click();
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();
  expect(protectedRequests).toEqual([]);
});

test("a recently opened piece reopens offline without manual save", async ({ context, page }) => {
  test.setTimeout(120_000);
  const protectedRequests: string[] = [];
  context.on("request", (request) => {
    if (request.url().includes("/offline-assets/") ||
      /\/storage\/v1\/object\/(?:authenticated|sign)/u.test(request.url())) {
      protectedRequests.push(request.url());
    }
  });
  await context.addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  await page.goto(`${baseUrl}/login`);
  await waitForOfflineWorker(page);
  await page.getByLabel("Email").fill(fixture.email);
  await page.getByLabel("Password").fill(fixture.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`/o/${fixture.organizationId}(?:/e/${fixture.ensembleId})?$`, "u"));
  const language = page.getByRole("radio", { name: "English", exact: true });
  if (await language.isVisible()) {
    await language.check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("How would you like to be displayed in Choirspace?").fill("Offline Media Member");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Continue in browser" }).click();
  }
  await page.goto(`${baseUrl}${piecePath}`);
  await expect(page.getByRole("heading", { level: 1, name: "Offline Protected Media Fixture" })).toBeVisible();
  const playback = page.getByText("Traditional playback", { exact: true }).locator("..");
  await expect(playback.locator("audio")).toHaveCount(1);
  await expect.poll(async () => (await readOfflineState(page)).manifestCount).toBe(3);
  expect((await readOfflineState(page)).fingerprints[fixture.traditionalFileId]).toBeUndefined();
  expect(protectedRequests.some((url) => url.includes(fixture.traditionalFileId))).toBe(false);
  await playback.getByRole("button", { name: "Play", exact: true }).click();
  await expect(playback.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect.poll(async () => (await readOfflineState(page)).manifestCount).toBe(4);
  await expect.poll(async () => (await readOfflineState(page)).stagedCount).toBe(0);
  await expect(page.getByTestId("offline-piece-primary-action")).toHaveText("Keep on this device");
  await expect(page.getByTestId("offline-piece-status")).toHaveCount(0);
  // Media, recent-piece metadata and the authorization snapshot are committed
  // separately. An active worker also has to control this particular page.
  await expect.poll(() => readOfflineState(page), { timeout: 15_000 }).toMatchObject({
    recentSaved: true, manualSaved: false, assetCount: 4, snapshotCount: 1, authorizationCount: 1,
  });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  protectedRequests.length = 0;
  await context.setOffline(true);
  await page.goto(`${baseUrl}${piecePath}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();
  await expect(page.getByTestId("offline-piece-status")).toHaveCount(0);
  await page.getByRole("button", { name: "Keep on this device", exact: true }).click();
  await expect(page.getByTestId("offline-piece-status")).toHaveText("Saved on this device");
  expect(protectedRequests).toEqual([]);
});

test("protected media stays local-first, refreshes only revised files, and handles eviction", async ({
  context,
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const protectedRequests: string[] = [];
  context.on("request", (request) => {
    // Count the page access once; NetworkOnly also emits its worker forward.
    if (request.serviceWorker()) return;
    const url = request.url();
    if (url.includes("/offline-assets/") || /\/storage\/v1\/object\/(?:authenticated|sign)/u.test(url)) {
      protectedRequests.push(url);
    }
  });

  await context.addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  await page.goto(`${baseUrl}/login`);
  await waitForOfflineWorker(page);
  await page.getByLabel("Email").fill(fixture.email);
  await page.getByLabel("Password").fill(fixture.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`/o/${fixture.organizationId}(?:/e/${fixture.ensembleId})?$`, "u"));

  const initialSetup = await page.getByRole("radio", { name: "English", exact: true }).isVisible();
  if (initialSetup) {
    await page.getByRole("radio", { name: "English", exact: true }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("How would you like to be displayed in Choirspace?").fill("Offline Media Member");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  if (initialSetup) await page.getByRole("button", { name: "Continue in browser" }).click();

  await page.goto(`${baseUrl}/o/${fixture.organizationId}/profile`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("checkbox", { name: "Save piece files on this device" })).toHaveCount(0);

  await page.getByRole("link", { name: "View offline overview" }).click();
  await expect(page.getByRole("heading", { name: "Available on this device" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Save piece files on this device" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear all offline data for this choir" })).toHaveCount(0);

  await page.goto(`${baseUrl}${piecePath}`);
  await expect(page.getByRole("heading", { level: 1, name: "Offline Protected Media Fixture" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  protectedRequests.length = 0;
  await page.getByTestId("offline-piece-primary-action").click();
  await expect(page.getByTestId("offline-piece-status")).toContainText("Saved on this device");
  // An explicit save fills only the recording that has not been played.
  expect(protectedRequests.map((url) => new URL(url).pathname)).toEqual([
    expect.stringContaining(`/offline-assets/${fixture.traditionalFileId}`),
    expect.stringMatching(new RegExp(`/storage/v1/object/.*${fixture.traditionalFileId}/`, "u")),
  ]);

  const revisionA = await readOfflineState(page);
  expect(revisionA.packageStatus).toBe("ready");
  expect(revisionA.assetCount).toBe(4);
  expect(revisionA.manifestCount).toBe(4);
  expect(revisionA.stagedCount).toBe(0);
  expect(revisionA.keyAlgorithm).toBe("AES-GCM");
  expect(revisionA.keyExtractable).toBe(false);
  expect(revisionA.allCiphertextOpaque).toBe(true);
  expect(revisionA.privateMaterialSerialized).toBe(false);
  expect(revisionA.privateRuntimeCacheEntries).toEqual([]);

  const offlineRequestStart = protectedRequests.length;
  await context.setOffline(true);
  // Installed apps launch at the manifest's start_url, without a choir in the URL.
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Available on this device" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Offline Protected Media Fixture", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("offline-overview.png"), fullPage: true });
  // Dashboard fallback uses the same single saved-piece library.
  await page.goto(`${baseUrl}/o/${fixture.organizationId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: "Offline Protected Media Fixture", exact: true })).toHaveCount(1);
  const offlineNavigation = page.getByRole("navigation", { name: "Offline navigation" });
  await offlineNavigation.getByRole("link", { name: "Rehearsals & dates" }).click();
  await expect(page.getByRole("heading", { name: "Next rehearsal", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Last rehearsal", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saved pieces", exact: true })).toHaveCount(0);
  await offlineNavigation.getByRole("link", { name: "Practice", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Next rehearsal", exact: true })).toHaveCount(0);
  await offlineNavigation.getByRole("link", { name: "Pieces", exact: true }).click();
  await expect(page.getByRole("link", { name: "Offline Protected Media Fixture", exact: true })).toHaveCount(1);
  await page.goto(`${baseUrl}/o/${fixture.organizationId}/offline`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Available on this device" })).toBeVisible();
  await page.getByRole("link", { name: "Offline Protected Media Fixture", exact: true }).click();
  await expect(page).toHaveURL(`${baseUrl}${piecePath}`);
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Offline Protected Media Fixture" })).toBeVisible();
  await expect(page.getByTestId("offline-saved-pdf")).toContainText("1 / 1");
  await expect(page.getByTestId("offline-saved-audio").locator("audio")).toHaveCount(1);
  await expect(page.getByTestId("voice-mixer").getByRole("button", { name: "Play" })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("offline-piece.png"), fullPage: true });

  await page.getByTestId("offline-saved-audio").getByRole("button", { name: "Play" }).click();
  await expect.poll(() => page.getByTestId("offline-saved-audio").locator("audio").evaluate(
    (audio: HTMLAudioElement) => audio.currentTime,
  )).toBeGreaterThan(0);
  await page.getByTestId("offline-saved-audio").getByRole("button", { name: "Pause" }).click();

  const mixer = page.getByTestId("voice-mixer");
  await mixer.getByRole("combobox", { name: "My Voice" }).selectOption({ label: "Sopran II" });
  const voiceGain = mixer.getByRole("slider", {
    name: /Volume for Soprano mixer track/u,
  });
  await voiceGain.fill("55");
  await expect(voiceGain).toHaveValue("55");
  await mixer.getByRole("button", { name: "Mute Soprano mixer track" }).click();
  await expect(
    mixer.getByRole("button", { name: "Unmute Soprano mixer track" }),
  ).toBeVisible();
  await mixer.getByRole("combobox", { name: "Tempo" }).selectOption("90");
  await expect(mixer.getByRole("combobox", { name: "Tempo" })).toHaveValue("90");
  await mixer.getByRole("slider", { name: "Playback position" }).fill("0.5");
  await expect(mixer.getByRole("slider", { name: "Playback position" })).toHaveValue("0.5");
  await mixer.getByRole("button", { name: "Loop off", exact: true }).click();
  await mixer.getByRole("button", { name: "By bars", exact: true }).click();
  await mixer.getByLabel("From bar").fill("1");
  await mixer.getByLabel("To bar").fill("2");
  await mixer.getByRole("button", { name: "Set loop" }).click();
  await expect(mixer).toContainText("Loop set from bars.");
  await mixer.getByRole("button", { name: "Play" }).click();
  await expect(mixer.getByRole("button", { name: "Pause" })).toBeVisible();
  await mixer.getByRole("button", { name: "Stop and return to loop start" }).click();
  expect(protectedRequests.slice(offlineRequestStart)).toEqual([]);

  const reopenedRequestStart = protectedRequests.length;
  const reopenedPage = await context.newPage();
  await reopenedPage.goto(`${baseUrl}${piecePath}`, { waitUntil: "domcontentloaded" });
  await expect(reopenedPage.getByTestId("offline-saved-piece")).toBeVisible();
  await expect(reopenedPage.getByTestId("offline-saved-pdf")).toContainText("1 / 1");
  await reopenedPage.close();
  expect(protectedRequests.slice(reopenedRequestStart)).toEqual([]);

  execFileSync(
    process.execPath,
    ["scripts/offline-protected-media-fixture.mjs", "--revision-b"],
    { cwd: process.cwd(), stdio: "inherit" },
  );
  // Stay in the cached overview on reconnect so the ordinary warmup refreshes
  // the manually pinned inactive piece.
  await page.goto(`${baseUrl}/o/${fixture.organizationId}/offline`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Available on this device" })).toBeVisible();
  const reconnectRequestStart = protectedRequests.length;
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => {
    const state = await readOfflineState(page);
    const fingerprint = state.fingerprints[fixture.traditionalFileId];
    return Boolean(fingerprint && fingerprint !== revisionA.fingerprints[fixture.traditionalFileId]);
  }, {
    timeout: 15_000,
    message: "reconnect replaces the old audio revision in the saved package",
  }).toBe(true);
  const revisionB = await readOfflineState(page);
  expect(revisionB.manualSaved).toBe(true);
  expect(revisionB.packageStatus).toBe("ready");
  expect(revisionB.packageError).toBeNull();
  const refreshRequests = protectedRequests.slice(reconnectRequestStart);
  expect(refreshRequests.filter((url) => url.includes("/offline-assets/"))).toEqual([
    expect.stringContaining(`/offline-assets/${fixture.traditionalFileId}`),
  ]);
  expect(refreshRequests.filter((url) => url.includes("/storage/v1/object/"))).toHaveLength(1);
  expect(revisionB.fingerprints[fixture.traditionalFileId]).toBeTruthy();
  expect(revisionB.fingerprints[fixture.traditionalFileId]).not.toBe(revisionA.fingerprints[fixture.traditionalFileId]);
  expect(revisionB.fingerprints[fixture.traditionalRevisionBFileId]).toBeUndefined();
  for (const [id, key] of Object.entries(revisionA.localStorageKeyByAsset)) {
    if (id !== fixture.traditionalFileId) expect(revisionB.localStorageKeyByAsset[id]).toBe(key);
  }
  expect(revisionB.localStorageKeys).not.toContain(revisionA.localStorageKeyByAsset[fixture.traditionalFileId]);
  expect(revisionB.assetCount).toBe(4);
  expect(revisionB.manifestCount).toBe(4);
  expect(revisionB.stagedCount).toBe(0);
  expect(revisionB.allCiphertextOpaque).toBe(true);
  expect(revisionB.privateMaterialSerialized).toBe(false);
  expect(revisionB.privateRuntimeCacheEntries).toEqual([]);

  await page.goto(`${baseUrl}${piecePath}`, { waitUntil: "networkidle" });
  await expect(page.getByTestId("offline-piece-status")).toContainText("Saved on this device");
  await expect(page.getByRole("button", { name: "Update saved copy" })).toHaveCount(0);

  await deleteCiphertext(page, fixture.voiceFileId);
  const evictionRequestStart = protectedRequests.length;
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();
  await expect(page.getByTestId("offline-saved-mixer")).toHaveCount(0);
  await expect(page.getByTestId("offline-saved-mixer").getByTestId("voice-mixer")).toHaveCount(0);
  await expect(page.getByTestId("offline-saved-pdf")).toContainText("1 / 1");
  await expect(page.getByTestId("offline-saved-audio").locator("audio")).toHaveCount(1);
  await page.getByTestId("offline-saved-audio").getByRole("button", { name: "Play" }).click();
  await expect.poll(() => page.getByTestId("offline-saved-audio").locator("audio").evaluate(
    (audio: HTMLAudioElement) => audio.currentTime,
  )).toBeGreaterThan(0);
  await page.getByTestId("offline-saved-audio").getByRole("button", { name: "Pause" }).click();
  expect(protectedRequests.slice(evictionRequestStart)).toEqual([]);
});

test("legacy opt-out, explicit automatic mode, persistent pause and clear with explicit resume", async ({ page }) => {
  test.setTimeout(90_000);
  const batchPath = `/api/o/${fixture.organizationId}/e/${fixture.ensembleId}/pieces/91000000-0000-4000-8000-000000000006/offline-assets/batch`;
  const anonymous = await page.request.post(baseUrl + batchPath, { data: {}, headers: { origin: baseUrl } });
  expect(anonymous.status()).toBe(401);
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  await page.goto(`${baseUrl}/login`);
  await waitForOfflineWorker(page);
  await page.getByLabel("Email").fill(fixture.email);
  await page.getByLabel("Password").fill(fixture.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`/o/${fixture.organizationId}(?:/e/${fixture.ensembleId})?$`, "u"));
  const profileUrl = `${baseUrl}/o/${fixture.organizationId}/profile`;
  await page.addInitScript(() => {
    let attempts = 0;
    navigator.storage.persisted = async () => attempts >= 2;
    navigator.storage.persist = async () => ++attempts >= 2;
  });
  await page.goto(profileUrl);
  const persist = page.getByRole("button", { name: "Ask browser to keep Choirspace downloads" });
  await persist.click();
  await expect(page.getByText(/Your browser didn’t grant the request/u)).toBeVisible();
  await persist.click();
  await expect(page.getByText(/Your browser will keep Choirspace downloads/u)).toBeVisible();
  await expect(persist).toHaveCount(0);
  const clear = page.getByRole("button", { name: "Clear all offline data for this choir" });
  await expect(clear).toBeEnabled();
  await expect.poll(async () => (await readOfflineState(page)).snapshotCount).toBe(1);
  await seedLegacyOptOut(page);

  function setFixtureStatus(status: "active" | "ready") {
    execFileSync(process.execPath, ["scripts/offline-protected-media-fixture.mjs", `--${status}`],
      { cwd: process.cwd(), stdio: "inherit" });
  }

  setFixtureStatus("active");
  try {
    const signRequests: string[] = [];
    page.on("request", (request) => {
      const pathname = new URL(request.url()).pathname;
      if (pathname.includes("/offline-assets/")) signRequests.push(`${request.method()} ${pathname}`);
    });
    await page.reload();
    await expect(page.getByRole("radio", { name: "Manual downloads only" })).toBeChecked();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText(/1 outstanding/u)).toBeVisible();
    expect(signRequests).toEqual([]);
    await page.getByRole("radio", { name: "Automatic downloads" }).check();
    await expect.poll(async () => (await readOfflineState(page)).packageStatus).toBe("ready");
    expect(await readOfflineState(page)).toMatchObject({ assetCount: 4, automaticSaved: true, manualSaved: false });
    expect(signRequests).toEqual([`POST ${batchPath}`]);

    await page.getByRole("button", { name: "Pause downloads" }).click();
    await expect(page.getByRole("button", { name: "Resume downloads" })).toBeEnabled();
    await page.reload();
    await expect(page.getByRole("button", { name: "Resume downloads" })).toBeEnabled();
    expect((await readOfflineState(page)).assetCount).toBe(4);
    page.once("dialog", dialog => dialog.accept());
    await clear.click();
    const reload = page.getByRole("button", { name: "Reload to resume" });
    await expect(reload).toBeEnabled();
    await expect(page.getByText("Automatic downloads are paused for this choir.")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.getByRole("link", { name: "View offline overview" }).click();
    await expect(page).toHaveURL(baseUrl + "/o/" + fixture.organizationId + "/offline");
    await expect(page.getByRole("link", { name: "Back to profile" })).toBeVisible();
    await expect(page.getByText("Automatic downloads are paused for this choir.")).toBeVisible();
    expect(await readOfflineState(page)).toMatchObject({
      assetCount: 0, authorizationCount: 0, packageCount: 0, snapshotCount: 0,
    });

    await page.getByRole("link", { name: "Back to profile" }).click();
    await expect(reload).toBeEnabled();
    await reload.click();
    await expect.poll(async () => (await readOfflineState(page)).packageStatus).toBe("ready");
    expect(await readOfflineState(page)).toMatchObject({ assetCount: 4, automaticSaved: true });
    await expect(reload).toHaveCount(0);
  } finally {
    setFixtureStatus("ready");
  }
});

async function seedLegacyOptOut(page: Page) {
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("choirspace-offline-v1");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const [{ userId }] = await new Promise<{ userId: string }[]>((resolve, reject) => {
      const request = database.transaction("authorizations").objectStore("authorizations").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("settings", "readwrite");
      transaction.objectStore("settings").put({
        scopeKey: `user:${userId}`, userId, keepActivePiecesOffline: false,
        lastAppliedAutomaticStorageEnforcementVersion: 1, lastSyncAt: null, persistence: "unknown",
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });
}

async function readOfflineState(page: Page) {
  return page.evaluate(async ({ traditionalFileId, pieceId }) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("choirspace-offline-v1");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const readAll = <T,>(name: string) => new Promise<T[]>((resolve, reject) => {
      const request = database.transaction(name, "readonly").objectStore(name).getAll();
      request.onsuccess = () => resolve(request.result as T[]);
      request.onerror = () => reject(request.error);
    });
    const [assets, manifests, keys, packages, staged, snapshots, authorizations] = await Promise.all([
      readAll<StoredAsset>("assets"),
      readAll<StoredManifest>("assetManifest"),
      readAll<StoredKey>("keys"),
      readAll<StoredPackage>("packages"),
      readAll<Record<string, unknown>>("stagedAssets"),
      readAll<unknown>("snapshots"),
      readAll<unknown>("authorizations"),
    ]);
    database.close();
    const scans = await Promise.all(assets.map(async (record) => {
      const text = new TextDecoder().decode(await record.ciphertext.arrayBuffer());
      return record.encryptedSize === record.ciphertext.size &&
        !text.includes("%PDF-") &&
        !text.includes("RIFF") &&
        !text.includes("Choirspace Offline Media Fixture");
    }));
    const savedPiece = packages.find((record) => record.pieceId === pieceId);
    const serialized = JSON.stringify({ manifests, packages, staged });
    const cacheNames = await caches.keys();
    const cacheEntries = (
      await Promise.all(cacheNames.map(async (name) => {
        const cache = await caches.open(name);
        return (await cache.keys()).map((request) => request.url);
      }))
    ).flat();
    const fingerprints = Object.fromEntries(
      manifests.map((manifest) => [manifest.assetId, manifest.remoteFingerprint]),
    );
    const localStorageKeyByAsset = Object.fromEntries(
      manifests.map((manifest) => [manifest.assetId, manifest.localStorageKey]),
    );
    return {
      assetCount: assets.length,
      allCiphertextOpaque: scans.every(Boolean),
      fingerprints,
      keyAlgorithm: keys[0]?.keyMaterial?.algorithm?.name ?? null,
      keyExtractable: keys[0]?.keyMaterial?.extractable ?? null,
      localStorageKeyByAsset,
      localStorageKeys: assets.map((asset) => asset.localStorageKey),
      manifestCount: manifests.length,
      packageCount: packages.length,
      packageStatus: savedPiece?.status ?? null,
      packageError: savedPiece?.error ?? null,
      recentSaved: savedPiece?.sources.includes("recent") ?? false,
      manualSaved: savedPiece?.sources.includes("manual") ?? false,
      automaticSaved: savedPiece?.sources.includes("automatic") ?? false,
      snapshotCount: snapshots.length,
      authorizationCount: authorizations.length,
      privateMaterialSerialized:
        serialized.includes("signedUrl") ||
        serialized.includes("access_token") ||
        serialized.includes("refresh_token") ||
        serialized.includes("/storage/v1/object/sign/"),
      privateRuntimeCacheEntries: cacheEntries.filter((url) =>
        url.includes("/offline-assets/") ||
        url.includes("/offline-package") ||
        url.includes("/storage/v1/object/")
      ),
      stagedCount: staged.length,
      traditionalFingerprint: fingerprints[traditionalFileId],
    };
  }, { traditionalFileId: fixture.traditionalFileId, pieceId: fixture.pieceId });
}

async function deleteCiphertext(page: Page, assetId: string) {
  await page.evaluate(async (targetAssetId) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("choirspace-offline-v1");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const manifest = await new Promise<StoredManifest | undefined>((resolve, reject) => {
      const request = database.transaction("assetManifest", "readonly")
        .objectStore("assetManifest").getAll();
      request.onsuccess = () => resolve(
        (request.result as StoredManifest[]).find(
          (candidate) => candidate.assetId === targetAssetId,
        ),
      );
      request.onerror = () => reject(request.error);
    });
    if (!manifest) throw new Error("offline_e2e_manifest_missing");
    await new Promise<void>((resolve, reject) => {
      const request = database.transaction("assets", "readwrite")
        .objectStore("assets").delete(manifest.localStorageKey);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }, assetId);
}
