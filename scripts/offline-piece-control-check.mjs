import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";

const read = (file) => readFile(file, "utf8");
const messages = Object.fromEntries(await Promise.all(["en", "de"].map(async (locale) =>
  [locale, JSON.parse(await read(`messages/${locale}.json`))],
)));
assert.equal(messages.en.offline.pieceControl.keep, "Keep on this device");
assert.equal(messages.de.offline.pieceControl.keep, "Auf diesem Gerät behalten");
assert.equal(messages.en.offline.pieceControl.save, "Save on this device");
assert.equal(messages.de.offline.pieceControl.save, "Auf diesem Gerät speichern");
assert.equal(messages.de.offline.pieceControl.saved, "Auf diesem Gerät gespeichert");
assert.equal(messages.en.offline.pieceControl.saved, "Saved on this device");
assert.equal(messages.en.offline.pieceControl.availableOffline, "Available offline");
assert.equal(messages.de.offline.pieceControl.availableOffline, "Offline verfügbar");
assert.equal(messages.en.offline.pieceControl.update, "Update saved copy");
assert.equal(messages.de.offline.pieceControl.update, "Gespeicherte Kopie aktualisieren");
assert.equal(messages.de.offline.pieceControl.stopKeeping, "Nicht mehr behalten");
assert.equal(messages.en.offline.pieceControl.stopKeeping, "Stop keeping on this device");
for (const locale of ["en", "de"]) {
  assert.doesNotMatch(JSON.stringify(messages[locale].offline.pieceControl), /Save offline|Offline speichern|cache|IndexedDB|retention|storage object|\bpin\b/iu);
}

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(), loader: "tsx", contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { NextIntlClientProvider } from 'next-intl';
      import { OfflinePieceControl } from './components/offline/OfflinePieceControl';
      import * as metadata from './lib/offline/metadata-store';
      import * as assets from './lib/offline/asset-store';
      import * as db from './lib/offline/database';
      import { resolvePracticeAsset, cacheOpenedMixerGroup } from './lib/offline/asset-resolver';
      import { refreshRetainedOfflinePiece, retainOfflinePiece } from './lib/offline/manual-piece-retention';
      import { offlinePackageKey, offlineStoreNames } from './lib/offline/types';
      const root = createRoot(document.getElementById('root'));
      window.api = {
        ...metadata, ...assets, ...db, resolvePracticeAsset, cacheOpenedMixerGroup,
        refreshRetainedOfflinePiece, retainOfflinePiece, offlinePackageKey,
        async raw() {
          return db.withOfflineTransaction([offlineStoreNames.assets, offlineStoreNames.assetManifest], 'readonly', async tx => ({
            blobs: await db.idbRequest(tx.objectStore(offlineStoreNames.assets).getAll()),
            entries: await db.idbRequest(tx.objectStore(offlineStoreNames.assetManifest).getAll()),
          }));
        },
        async setup({ manifest, envelope, source, cached, locale, partialView }) {
          window.manifest = manifest;
          await metadata.storeOfflineSnapshot(envelope, manifest);
          const packageKey = offlinePackageKey({ ...manifest, pieceId: manifest.piece.id });
          if (source) await metadata.storeOfflinePackage({
            ...manifest, packageKey, pieceId: manifest.piece.id, pieceTitle: manifest.piece.title,
            manifest, error: null, size: 3 * cached, sources: [source],
            authorizationValidatedAt: envelope.authority.validatedAt,
            status: source === 'recent' ? 'incomplete' : 'ready', updatedAt: manifest.generatedAt,
          });
          for (const descriptor of manifest.assets.slice(0, cached)) {
            await assets.storeEncryptedOfflineAsset({ descriptor, packageKeys: source ? [packageKey] : [],
              plaintext: new Uint8Array([1, 2, 3]).buffer });
          }
          this.render(partialView ? { ...manifest, assets: manifest.assets.slice(0, cached) } : manifest, locale, !partialView);
        },
        render(manifest, locale = 'en', rememberOpened = true) {
          root.render(<NextIntlClientProvider locale={locale} messages={${JSON.stringify(messages)}[locale]}>
            <OfflinePieceControl manifest={manifest} rememberOpened={rememberOpened} />
          </NextIntlClientProvider>);
        },
      };
    `,
  },
  bundle: true, platform: "browser", format: "iife", write: false,
  define: { "process.env.NODE_ENV": '"production"' },
});

const partition = {
  userId: "10000000-0000-4000-8000-000000000001",
  organizationId: "00000000-0000-0000-0000-000000000001",
  membershipId: "30000000-0000-4000-8000-000000000001",
};
const ensembleId = "40000000-0000-4000-8000-000000000001";
const pieceId = "50000000-0000-4000-8000-000000000001";
const descriptor = {
  ...partition, ensembleId, pieceId, assetId: "60000000-0000-4000-8000-000000000001",
  assetType: "pdf", expectedSize: 3, logicalGroupId: null, mimeType: "application/pdf",
  remoteFingerprint: `sha256:${"a".repeat(64)}`, title: "Score",
  downloadUrl: `/api/o/${partition.organizationId}/e/${ensembleId}/pieces/${pieceId}/offline-assets/60000000-0000-4000-8000-000000000001`,
};
const browser = await chromium.launch({ headless: true });
try {
  async function fresh(options = {}) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const generatedAt = new Date().toISOString();
    const manifest = {
      ...partition, ensembleId, generatedAt, packageVersion: 1,
      entitlementFingerprint: `sha256:${"a".repeat(64)}`,
      assets: [descriptor, ...(options.twoFiles ? [{ ...descriptor, assetId: "60000000-0000-4000-8000-000000000002", downloadUrl: descriptor.downloadUrl.replace(/001$/u, "002") }] : [])],
      measureMaps: [], mixerSets: [], practiceSections: [], annotations: [],
      piece: { id: pieceId, title: "Piece", slug: "piece", composer: null, practiceNote: null,
        status: options.status ?? (options.active ? "in_progress" : "archived") },
    };
    const envelope = {
      schemaVersion: 7, organizationId: partition.organizationId, generatedAt,
      partition: { userId: partition.userId, membershipId: partition.membershipId },
      authority: { validatedAt: generatedAt, expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
      data: { generatedAt, pieces: options.active ? [{ id: pieceId, title: "Piece", composer: null, status: "in_progress", tags: [], ensembleIds: [ensembleId] }] : [],
        calendarItems: [], practiceAssignments: [], recentRehearsals: [], upcomingRehearsals: [] },
    };
    const requests = { signing: 0, objects: 0, manifests: 0, snapshots: 0 };
    let serverManifest = manifest;
    let downloadStatus = null;
    let verificationStatus = options.verificationStatus;
    let downloadGate = null;
    await context.route("https://retention.test/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "application/javascript", body: bundle.outputFiles[0].text });
      if (url.pathname.includes("/pwa/offline-data")) {
        requests.snapshots++;
        if (verificationStatus) return route.fulfill({ status: verificationStatus });
        return route.fulfill({ json: envelope });
      }
      if (url.pathname.endsWith("/offline-package")) {
        requests.manifests++;
        return route.fulfill({ json: {
          ...serverManifest,
          authorizedAssetRevisions: Object.fromEntries(
            serverManifest.assets.map(({ assetId, remoteFingerprint }) => [assetId, remoteFingerprint]),
          ),
        } });
      }
      if (url.pathname.includes("/offline-assets/")) {
        requests.signing++;
        if (url.pathname.endsWith("/batch")) {
          const { assets } = route.request().postDataJSON();
          return route.fulfill({ json: { assets: assets.map((asset) =>
            ({ ...asset, signedUrl: `https://storage.invalid/${asset.assetId}` })) } });
        }
        const asset = serverManifest.assets.find((item) => item.downloadUrl === url.pathname);
        return route.fulfill({ json: { signedUrl: "https://storage.invalid/score", remoteFingerprint: asset.remoteFingerprint } });
      }
      return route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/fixture.js"></script>' });
    });
    await context.route("https://storage.invalid/**", async (route) => {
      requests.objects++;
      if (downloadGate) await downloadGate;
      if (downloadStatus) return route.fulfill({ status: downloadStatus });
      return route.fulfill({ contentType: "application/pdf", body: Buffer.from([1, 2, 3]) });
    });
    await page.goto("https://retention.test");
    await page.waitForFunction(() => Boolean(window.api));
    await page.evaluate((input) => window.api.setup(input), {
      manifest, envelope, source: options.source ?? null,
      cached: options.cached ?? 0, locale: options.locale ?? "en", partialView: options.partialView ?? false,
    });
    await expect(page.getByTestId("offline-piece-control")).toBeAttached();
    if (options.source === "manual" && !options.partialView) {
      await page.evaluate(() => window.api.refreshRetainedOfflinePiece(window.manifest));
    }
    const status = page.getByTestId("offline-piece-status");
    const action = page.getByTestId("offline-piece-primary-action");
    return { context, page, manifest, requests, status, action, errors,
      setServerManifest(value) { serverManifest = value; },
      setDownloadStatus(value) { downloadStatus = value; },
      setVerificationStatus(value) { verificationStatus = value; },
      pauseDownloads() {
        let release;
        downloadGate = new Promise((resolve) => { release = resolve; });
        return release;
      },
      async finish() { assert.deepEqual(errors, []); await context.close(); } };
  }
  async function raw(page) {
    return page.evaluate(async () => {
      const raw = await window.api.raw();
      return { keys: raw.blobs.map((blob) => blob.localStorageKey), entries: raw.entries,
        record: await window.api.readOfflinePackage(window.api.offlinePackageKey({ ...window.manifest, pieceId: window.manifest.piece.id })) };
    });
  }

  for (const source of ["automatic", "manual"]) {
    const f = await fresh({ active: true, source, cached: 1 });
    if (source === "manual") await expect(f.action).toHaveText("Stop keeping on this device");
    else await expect(f.action).toHaveCount(0);
    await expect(f.status).toHaveText(source === "manual" ? "Saved on this device" : "Available offline");
    await f.finish();
  }
  for (const locale of ["en", "de"]) {
    const staleGrant = await fresh({ source: "automatic", active: true, cached: 1, locale });
    await expect(staleGrant.status).toHaveText(messages[locale].offline.pieceControl.availableOffline);
    await staleGrant.page.evaluate(async () => {
      const key = window.api.offlinePackageKey({ ...window.manifest, pieceId: window.manifest.piece.id });
      await window.api.storeOfflinePackage({ ...await window.api.readOfflinePackage(key), authorizationValidatedAt: undefined });
    });
    await expect(staleGrant.status).toHaveText(messages[locale].offline.pieceControl.verify);
    await expect(staleGrant.action).toHaveText(messages[locale].offline.pieceControl.save);
    await staleGrant.finish();
  }
  const activePending = await fresh({ active: true });
  await expect(activePending.action).toHaveText("Save on this device");
  await expect(activePending.status).toHaveText(messages.en.offline.pieceControl.pending);
  await activePending.finish();
  const formerActive = await fresh({ source: "automatic", cached: 1, status: "in_progress", partialView: true });
  await expect(formerActive.action).toHaveText("Keep on this device");
  await formerActive.finish();
  console.log("PASS active automatic storage shows only offline status when ready; manual retention remains reversible");

  const recent = await fresh({ source: "recent", cached: 1 });
  await expect(recent.status).toHaveCount(0);
  await expect(recent.action).toHaveText("Keep on this device");
  await recent.page.setViewportSize({ width: 390, height: 844 });
  await expect(recent.page.getByRole("button")).toHaveCount(1);
  const actionBounds = await recent.action.boundingBox();
  assert.ok(actionBounds && actionBounds.x >= 0 && actionBounds.x + actionBounds.width <= 390);
  const before = await raw(recent.page);
  await recent.action.focus();
  await recent.page.keyboard.press("Enter");
  await expect(recent.status).toHaveText("Saved on this device");
  await expect(recent.action).toHaveAccessibleName("Stop keeping on this device");
  const pinned = await raw(recent.page);
  assert.deepEqual(pinned.keys, before.keys, "pinning preserves the encrypted local file");
  assert.deepEqual(pinned.record.sources, ["manual", "recent"]);
  assert.deepEqual(recent.requests, { signing: 0, objects: 0, manifests: 1, snapshots: 1 });
  await recent.action.click();
  await expect(recent.action).toHaveText("Keep on this device");
  await expect(recent.status).toHaveCount(0);
  const unpinned = await raw(recent.page);
  assert.deepEqual(unpinned.keys, before.keys);
  assert.deepEqual(unpinned.record.sources, ["recent"]);
  await recent.finish();
  console.log("PASS recent copy is retained without signing/download/re-encryption; unpin returns to recent behavior; keyboard action works");

  const off = await fresh({ partialView: true });
  await expect(off.action).toHaveText("Save on this device");
  await off.action.click();
  await expect(off.status).toHaveText("Saved on this device");
  assert.equal(off.requests.objects, 1);
  assert.equal(off.requests.signing, 1);
  assert.deepEqual((await raw(off.page)).record.sources, ["manual"]);
  await off.action.click();
  await expect(off.status).toHaveCount(0);
  await expect(off.action).toHaveText("Save on this device");
  assert.deepEqual((await raw(off.page)).keys, [], "manual-only removal deletes unshared bytes");
  assert.equal((await raw(off.page)).record, null);
  await off.finish();
  console.log("PASS inactive piece downloads and pins explicitly; manual-only unpin deletes bytes");

  const offline = await fresh({ source: "recent", cached: 1 });
  await expect(offline.action).toHaveText("Keep on this device");
  await expect(offline.status).toHaveCount(0);
  const offlineBefore = await raw(offline.page);
  await offline.context.setOffline(true);
  await offline.action.click();
  await expect(offline.status).toHaveText("Saved on this device");
  assert.deepEqual((await raw(offline.page)).keys, offlineBefore.keys);
  assert.deepEqual(offline.requests, { signing: 0, objects: 0, manifests: 0, snapshots: 0 });
  await offline.finish();

  const partial = await fresh({ source: "recent", cached: 1, twoFiles: true, partialView: true });
  await expect(partial.status).toHaveCount(0);
  await expect(partial.action).toHaveText("Save on this device");
  await partial.context.setOffline(true);
  await partial.action.click();
  await expect(partial.status).toHaveText(messages.en.offline.pieceControl.error);
  assert.deepEqual((await raw(partial.page)).record.sources, ["recent"]);
  assert.equal((await raw(partial.page)).record.manifest.assets.length, 2);
  assert.deepEqual(partial.requests, { signing: 0, objects: 0, manifests: 0, snapshots: 0 });
  await partial.finish();

  const expired = await fresh({ source: "recent", cached: 1 });
  await expired.page.evaluate(async () => {
    await window.api.withOfflineTransaction(["authorizations"], "readwrite", async tx => {
      const store = tx.objectStore("authorizations");
      const [grant] = await window.api.idbRequest(store.getAll());
      await window.api.idbRequest(store.put({ ...grant, offlineValidUntil: new Date(Date.now() - 1000).toISOString() }));
    });
  });
  await expired.context.setOffline(true);
  await expired.action.click();
  await expect(expired.status).toHaveText(messages.en.offline.pieceControl.error);
  assert.deepEqual((await raw(expired.page)).record.sources, ["recent"]);
  await expired.finish();
  for (const verificationStatus of [503, 403]) {
    const f = await fresh({ source: "recent", cached: 1, verificationStatus });
    await f.action.click();
    await expect(f.status).toHaveText(verificationStatus === 503 ? "Saved on this device"
      : messages.en.offline.pieceControl.error);
    assert.equal(Boolean((await raw(f.page)).record?.sources.includes("manual")), verificationStatus === 503);
    assert.deepEqual(f.requests, { signing: 0, objects: 0, manifests: 0, snapshots: 1 });
    await f.finish();
  }
  console.log("PASS offline complete-copy retention; partial copies and expired authorization cannot be pinned");

  for (const source of ["automatic", "recent"]) {
    const f = await fresh({ source, cached: 1, locale: "de" });
    await expect(f.status).toHaveCount(0);
    await expect(f.action).toHaveAccessibleName("Auf diesem Gerät behalten");
    await f.action.click();
    await expect(f.status).toHaveText("Auf diesem Gerät gespeichert");
    await expect(f.action).toHaveAccessibleName("Nicht mehr behalten");
    await f.finish();
  }
  const germanOff = await fresh({ locale: "de" });
  await expect(germanOff.action).toHaveAccessibleName("Auf diesem Gerät speichern");
  await germanOff.finish();
  const germanOffCached = await fresh({ source: "recent", cached: 1, locale: "de" });
  await expect(germanOffCached.action).toHaveAccessibleName("Auf diesem Gerät behalten");
  await expect(germanOffCached.status).toHaveCount(0);
  await germanOffCached.finish();
  const germanActive = await fresh({ active: true, source: "automatic", cached: 1, locale: "de" });
  await expect(germanActive.status).toHaveText("Offline verfügbar");
  await expect(germanActive.action).toHaveCount(0);
  await germanActive.finish();
  for (const locale of ["en", "de"]) {
    const f = await fresh({ source: "recent", cached: 1, twoFiles: true, partialView: true, locale });
    await expect(f.status).toHaveCount(0);
    await expect(f.action).toHaveAccessibleName(messages[locale].offline.pieceControl.save);
    await f.action.click();
    await expect(f.status).toHaveText(messages[locale].offline.pieceControl.saved);
    assert.equal(f.requests.objects, 1, "saving a partial package downloads only the missing file");
    assert.deepEqual((await raw(f.page)).record.sources, ["manual", "recent"]);
    await f.finish();
  }
  console.log("PASS German and English retention labels hide temporary availability");

  const live = await fresh({ active: true });
  await live.page.evaluate(async () => {
    await window.api.storeEncryptedOfflineAsset({ descriptor: window.manifest.assets[0], packageKeys: [], plaintext: new Uint8Array([1, 2, 3]).buffer });
  });
  await expect(live.action).toHaveCount(0);
  await expect(live.status).toHaveText("Available offline");
  await live.finish();
  console.log("PASS availability changes update the mounted control without network requests");

  for (const locale of ["en", "de"]) for (const active of [false, true]) {
    const stale = await fresh({ source: "manual", cached: 2, twoFiles: true, locale, active });
    const before = await raw(stale.page);
    const newer = { ...stale.manifest, generatedAt: new Date(Date.parse(stale.manifest.generatedAt) + 1000).toISOString(),
      assets: stale.manifest.assets.map((asset, index) => index === 0 ? { ...asset, remoteFingerprint: `sha256:${"b".repeat(64)}` } : asset) };
    stale.setServerManifest(newer);
    const releaseDownload = stale.pauseDownloads();
    await stale.page.evaluate(({ manifest, locale }) => window.api.render(manifest, locale), { manifest: newer, locale });
    await expect.poll(() => stale.requests.objects).toBe(1);
    await expect(stale.action).toHaveText(messages[locale].offline.pieceControl.stopKeeping);
    await expect(stale.status).toHaveCount(0);
    assert.deepEqual((await raw(stale.page)).keys,
      before.entries.filter((entry) => entry.assetId === newer.assets[1].assetId).map((entry) => entry.localStorageKey),
      "the unchanged ciphertext remains while the old revision is revoked");
    assert.deepEqual((await raw(stale.page)).record.sources, ["manual"], "retention remains intact during update");
    await expect(stale.action).toBeDisabled();
    releaseDownload();
    await expect(stale.status).toHaveText(messages[locale].offline.pieceControl.saved);
    await expect(stale.action).toBeEnabled();
    assert.deepEqual((await raw(stale.page)).record.sources, ["manual"]);
    assert.equal(stale.requests.objects, 1, "changed fingerprints still download a new revision");
    assert.equal(stale.requests.signing, 1, "unchanged file needs no signed URL");
    assert.equal((await raw(stale.page)).record.error, null);
    await stale.finish();
  }
  console.log("PASS EN/DE changed manual saves auto-refresh while active/inactive; only revised bytes are replaced");

  for (const failure of ["download", "authorization"]) {
    const f = await fresh({ source: "manual", cached: 2, twoFiles: true });
    const before = await raw(f.page);
    const newer = { ...f.manifest, assets: f.manifest.assets.map((asset, index) => index === 0
      ? { ...asset, remoteFingerprint: `sha256:${"b".repeat(64)}` } : asset) };
    f.setServerManifest(newer);
    if (failure === "download") f.setDownloadStatus(503);
    else f.setVerificationStatus(503);
    await f.page.evaluate((manifest) => window.api.render(manifest), newer);
    await expect(f.action).toHaveText(messages.en.offline.pieceControl.update);
    if (failure === "download") {
      await expect(f.status).toHaveCount(0);
      assert.deepEqual((await raw(f.page)).keys,
        before.entries.filter((entry) => entry.assetId === newer.assets[1].assetId).map((entry) => entry.localStorageKey));
      assert.deepEqual((await raw(f.page)).record.manifest.assets, newer.assets);
    } else {
      await expect(f.status).toHaveText(messages.en.offline.pieceControl.saved);
      assert.deepEqual((await raw(f.page)).keys, before.keys);
      assert.deepEqual((await raw(f.page)).record.manifest, before.record.manifest);
    }
    await f.context.setOffline(true);
    await f.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await f.action.click();
    await expect(f.status).toHaveText(messages.en.offline.pieceControl.error);
    assert.ok((await raw(f.page)).record.error, "offline retry cannot clear an outstanding refresh failure");
    await f.context.setOffline(false);
    // Reconnect retries automatically. Keep the fault until that attempt has
    // settled so this test can exercise the explicit recovery fallback too.
    await f.page.evaluate(() => window.api.refreshRetainedOfflinePiece(window.manifest));
    await expect(f.action).toHaveText(messages.en.offline.pieceControl.update);
    f.setDownloadStatus(null);
    f.setVerificationStatus(null);
    await f.action.click();
    await expect(f.status).toHaveText(messages.en.offline.pieceControl.saved);
    await expect(f.action).toHaveText(messages.en.offline.pieceControl.stopKeeping);
    assert.equal((await raw(f.page)).record.error, null);
    assert.ok((await raw(f.page)).record.sources.includes("manual"));
    await f.finish();
  }
  console.log("PASS recovery action exists after failed automatic refresh; authorized bytes and manual retention survive");

  const reconnect = await fresh({ source: "manual", cached: 2, twoFiles: true });
  await reconnect.context.setOffline(true);
  const beforeReconnect = await raw(reconnect.page);
  reconnect.setServerManifest({ ...reconnect.manifest, assets: reconnect.manifest.assets.map((asset, index) => index === 0
    ? { ...asset, remoteFingerprint: `sha256:${"c".repeat(64)}` } : asset) });
  await reconnect.page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(reconnect.status).toHaveText(messages.en.offline.pieceControl.saved);
  assert.deepEqual((await raw(reconnect.page)).keys, beforeReconnect.keys);
  assert.equal(reconnect.requests.objects, 0);
  await reconnect.context.setOffline(false);
  await reconnect.page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await raw(reconnect.page)).record.manifest.assets[0].remoteFingerprint)
    .toBe(`sha256:${"c".repeat(64)}`);
  await expect(reconnect.status).toHaveText(messages.en.offline.pieceControl.saved);
  await expect(reconnect.action).toHaveText(messages.en.offline.pieceControl.stopKeeping);
  assert.equal(reconnect.requests.objects, 1);
  assert.equal(reconnect.requests.signing, 1);
  await reconnect.page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await reconnect.page.evaluate(() => window.api.refreshRetainedOfflinePiece(window.manifest));
  assert.equal(reconnect.requests.objects, 1, "unchanged reconnect performs metadata checks only");
  await reconnect.finish();
  console.log("PASS offline copy remains usable; reconnect refreshes only changed files without an update click");

  const opened = await fresh({ source: "manual", cached: 2, twoFiles: true });
  const changed = { ...opened.manifest, assets: opened.manifest.assets.map((asset) =>
    ({ ...asset, remoteFingerprint: `sha256:${"b".repeat(64)}` })) };
  opened.setServerManifest(changed);
  let objectCount = 0;
  await opened.context.route("https://storage.invalid/**", async (route) => {
    if (++objectCount === 2) return route.fulfill({ status: 503 });
    return route.fulfill({ contentType: "application/pdf", body: Buffer.from([1, 2, 3]) });
  });
  const openedSource = await opened.page.evaluate(async (asset) => {
    const source = await window.api.resolvePracticeAsset(asset);
    source.release();
    return source.source;
  }, changed.assets[0]);
  assert.equal(openedSource, "remote", "remote access remains available after failed package maintenance");
  assert.deepEqual((await raw(opened.page)).keys, [], "revoked and failed staged ciphertext are removed");
  assert.ok((await raw(opened.page)).record.sources.includes("manual"));
  await expect(opened.action).toHaveText(messages.en.offline.pieceControl.update);
  await opened.finish();
  console.log("PASS opening changed retained media uses atomic package maintenance and preserves the manual pin on failure");
} finally {
  await browser.close();
}
console.log("Offline Piece Control checks passed.");
