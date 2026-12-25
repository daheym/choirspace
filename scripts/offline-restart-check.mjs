// Run after pnpm build. Exercise the built worker with a private Chromium
// profile, synthetic precache responses and the production storage modules.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "esbuild";

const worker = await readFile("public/sw.js", "utf8");
const { sourceSha256 } = JSON.parse(await readFile("lib/practice/upright-kw/manifest.json"));
const chunks = ".next/static/chunks";
const banks = [];
for (const name of await readdir(chunks)) {
  if (!name.endsWith(".js")) continue;
  const bytes = await readFile(join(chunks, name));
  if (bytes.includes(sourceSha256)) banks.push({ path: "/_next/static/chunks/" + name, bytes });
}
assert.equal(banks.length, 1);
const [bank] = banks;
let transfers = 0;
let corrupt = false;
const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: [
    'export * from "./lib/offline/download-preference";',
    'export * from "./lib/offline/asset-store";',
    'export { storeOfflineSnapshot } from "./lib/offline/metadata-store";',
  ].join("\n") },
  platform: "browser", bundle: true, globalName: "storageFixture", write: false,
});
const profile = await mkdtemp(join(tmpdir(), "choirspace-browser-"));
let generation = 1;
const server = createServer((request, response) => {
  response.setHeader("Cache-Control", "no-store");
  if (request.url === bank.path) {
    transfers++;
    response.setHeader("Content-Type", "application/javascript");
    return response.end(corrupt ? "damaged" : bank.bytes);
  }
  if (request.url === "/sw.js") {
    response.setHeader("Content-Type", "application/javascript");
    return response.end(worker + "\n// fixture " + generation);
  }
  response.setHeader("Content-Type", "text/html");
  response.end("<!doctype html><title>Offline restart</title>");
});
const scope = {
  userId: "10000000-0000-4000-8000-000000000001",
  membershipId: "30000000-0000-4000-8000-000000000001",
  organizationId: "00000000-0000-0000-0000-000000000001",
};
const descriptor = { ...scope, ensembleId: "ensemble", pieceId: "piece", assetId: "file",
  assetType: "other", logicalGroupId: null, remoteFingerprint: "version-1",
  expectedSize: 4, mimeType: "application/octet-stream" };
const manual = { mode: "manual", paused: false };
const paused = { mode: "automatic", paused: true };
let context;
try {
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  async function open() {
    context = await chromium.launchPersistentContext(profile);
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.addScriptTag({ content: outputFiles[0].text });
    return page;
  }
  const check = async (page, preference) => {
    const state = await page.evaluate(async ({ scope, descriptor }) => {
      const fixture = window.storageFixture;
      const asset = await fixture.readEncryptedOfflineAsset(descriptor);
      return {
        saved: await fixture.readDownloadPreference(scope),
        allowed: await fixture.automaticDownloadsAllowed(scope),
        others: await Promise.all(Object.keys(scope).map(key =>
          fixture.readDownloadPreference({ ...scope, [key]: "other" }))),
        bytes: [...new Uint8Array(asset?.plaintext)],
      };
    }, { scope, descriptor });
    assert.deepEqual(state, { saved: preference, allowed: false,
      others: Array(3).fill({ mode: "automatic", paused: false }), bytes: [1, 2, 3, 4] });
  };

  let page = await open();
  await page.evaluate(async ({ scope, descriptor, manual }) => {
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const generatedAt = new Date().toISOString();
    await window.storageFixture.storeOfflineSnapshot({
      authority: { expiresAt: new Date(Date.now() + 300_000).toISOString(), validatedAt: generatedAt },
      data: { generatedAt, calendarItems: [], pieces: [], practiceAssignments: [], recentRehearsals: [], upcomingRehearsals: [] },
      generatedAt, organizationId: scope.organizationId,
      partition: { membershipId: scope.membershipId, userId: scope.userId }, schemaVersion: 7,
    }, scope);
    await window.storageFixture.setDownloadPreference(scope, manual);
    await window.storageFixture.storeEncryptedOfflineAsset({
      descriptor, plaintext: new Uint8Array([1, 2, 3, 4]).buffer, packageKeys: ["package"],
    });
  }, { scope, descriptor, manual });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.close();
  page = await open();
  await check(page, manual);
  generation++;
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const changed = new Promise(resolve =>
      navigator.serviceWorker.addEventListener("controllerchange", () => resolve(true), { once: true }));
    await registration.update();
    await Promise.race([changed, new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Worker replacement timed out")), 30000))]);
  });
  await check(page, manual);
  assert.equal(transfers, 1, "an unchanged piano bank survives restart and worker update");
  const readBank = () => page.evaluate(async path => {
    const response = await fetch(path, { mode: "no-cors" });
    return (await response.text()).length;
  }, bank.path);
  await context.setOffline(true);
  assert.equal(await readBank(), bank.bytes.length);
  await context.setOffline(false);
  await page.evaluate(async path => {
    for (const name of await caches.keys()) await (await caches.open(name)).delete(path);
  }, bank.path);
  corrupt = true;
  await assert.rejects(readBank(), /fetch/iu);
  corrupt = false;
  const isCached = () => page.evaluate(async path => Boolean(await caches.match(path)), bank.path);
  assert.equal(await isCached(), false, "never cache damaged bytes");
  const active = context.serviceWorkers().at(-1);
  assert.ok(active);
  await active.evaluate(() => {
    const put = Cache.prototype.put;
    Cache.prototype.put = async function () {
      Cache.prototype.put = put;
      throw new DOMException("Test quota", "QuotaExceededError");
    };
  });
  assert.equal(await readBank(), bank.bytes.length, "verified online response survives quota refusal");
  assert.equal(await isCached(), false);
  assert.equal(await readBank(), bank.bytes.length);
  await context.setOffline(true);
  assert.equal(await readBank(), bank.bytes.length);
  assert.equal(transfers, 4, "a successful repair after corruption and quota failure restores offline access");
  await context.setOffline(false);
  await check(page, manual);
  await page.evaluate(async ({ scope, paused }) => {
    await window.storageFixture.setDownloadPreference(scope, paused);
    await Promise.all((await caches.keys()).map(key => caches.delete(key)));
  }, { scope, paused });
  await context.close();
  page = await open();
  await check(page, paused);
  console.log("PASS Chromium restarts, worker replacement, piano eviction, integrity, quota failure and repair, cache refresh, scoped preferences and encrypted asset readback");
} finally {
  await context?.close();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
