import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";

// Exercise real React Strict Mode and the real abortable verification request.
// Only saved data and unrelated viewers are replaced with deterministic fixtures.
const mocks = {
  "next/navigation": "export function usePathname() { return window.location.pathname; }",
  "@/components/practice/OfflineGuidedPractice": "export function OfflineGuidedPractice() { return null; }",
  "@/components/OfflineDataWarmup": "export function OfflinePartitionWarmup() { return null; }",
  "next/link": "export default function Link({ children, href, ...props }) { return <a href={href} {...props}>{children}</a>; }",
  "@/lib/pwa-client-partitions": `
    export function resolveStoredOfflinePartitionForPathname() { return window.fixture.partition; }
    export function removeOfflinePartitionMetadata() { window.fixture.cleanup++; }
  `,
  "@/lib/pwa-cleanup": `
    export function hasPendingChoirspacePwaCleanup() { return false; }
    export async function clearChoirspacePwaStorage() { window.fixture.cleanup++; }
    export async function clearChoirspaceOfflinePartition() { window.fixture.cleanup++; }
  `,
  "@/lib/offline/authorization": `
    export async function readOfflineAuthorization() { return { status: 'valid' }; }
  `,
  "@/lib/offline/metadata-store": `
    export async function listOfflinePackages() { return []; }
    export async function listOfflineConcertPackages() { return []; }
    export async function readOfflineSnapshot() { return window.fixture.envelope; }
    export async function storeOfflineSnapshot() { window.fixture.writes++; }
  `,
  "@/lib/offline/entitlement-reconciliation": "export async function reconcileOfflinePackageEntitlements() {}",
  "@/lib/offline/renderable-piece-packages": `
    export async function renderableOfflinePiecePackages(records) { return records; }
  `,
  ...Object.fromEntries(["OfflineSavedPiece", "OfflineConcertMode", "OfflineOverview"].map((name) => [
    `@/components/offline/${name}`,
    `export function ${name}() { return <div data-testid="saved-content">Saved content</div>; }`,
  ])),
};
const messages = JSON.parse(await readFile("messages/en.json", "utf8"));
const bundle = await build({
  stdin: {
    contents: `
      import React, { StrictMode } from 'react';
      import { createRoot } from 'react-dom/client';
      import { NextIntlClientProvider } from 'next-intl';
      import { OfflineBanner } from './components/OfflineBanner';
      import { OfflineSnapshot } from './components/OfflineSnapshot';
      import { offlineRuntimeStateEvent } from './lib/offline/runtime-events';
      import { offlineSnapshotSchemaVersion } from './lib/pwa';
      const now = new Date().toISOString();
      const partition = {
        userId: '10000000-0000-4000-8000-000000000001',
        organizationId: '00000000-0000-0000-0000-000000000001',
        membershipId: '30000000-0000-4000-8000-000000000001',
      };
      window.fixture = {
        partition, events: [], cleanup: 0, writes: 0, requests: 0, fail: false,
        envelope: {
          schemaVersion: offlineSnapshotSchemaVersion,
          organizationId: partition.organizationId,
          partition: { userId: partition.userId, membershipId: partition.membershipId },
          generatedAt: now,
          authority: { validatedAt: now, expiresAt: new Date(Date.now() + 60000).toISOString() },
          data: { generatedAt: now, calendarItems: [], upcomingRehearsals: [], recentRehearsals: [], pieces: [], practiceAssignments: [] },
        },
      };
      window.addEventListener(offlineRuntimeStateEvent, (event) => window.fixture.events.push(event.detail.active));
      window.fetch = (_url, { signal }) => new Promise((resolve, reject) => {
        window.fixture.requests++;
        const timer = setTimeout(() => window.fixture.fail
          ? reject(new TypeError('Network unavailable'))
          : resolve(Response.json(window.fixture.envelope)), 150);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new DOMException('Cancelled navigation', 'AbortError'));
        }, { once: true });
      });
      const root = createRoot(document.getElementById('root'));
      let generation = 0;
      window.renderOverview = (remount = false) => {
        if (remount) generation++;
        root.render(<StrictMode><NextIntlClientProvider locale="en" timeZone="UTC" messages={${JSON.stringify(messages)}}>
          <OfflineBanner /><OfflineSnapshot key={generation} partition={{ ...partition }} />
        </NextIntlClientProvider></StrictMode>);
      };
      window.renderOverview();
    `,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true, platform: "browser", format: "iife", write: false, jsx: "automatic",
  define: { "process.env.NODE_ENV": '"development"' },
  plugins: [{
    name: "offline-banner-fixtures",
    setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) => path in mocks ? { path, namespace: "fixture" } : undefined);
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: mocks[path], loader: "tsx", resolveDir: process.cwd() }));
    },
  }],
});

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://offline-banner.test/**", (route) => route.fulfill({
    contentType: "text/html", body: '<div id="root"></div><script src="/fixture.js"></script>',
  }));
  await page.route("https://offline-banner.test/fixture.js", (route) => route.fulfill({
    contentType: "application/javascript", body: bundle.outputFiles[0].text,
  }));
  await page.goto("https://offline-banner.test/offline");
  await expect(page.getByTestId("saved-content")).toBeVisible();
  assert.equal(await page.evaluate(() => window.fixture.events.includes(true)), false,
    "Cancelled Strict Mode load must never announce offline mode, even briefly");
  await expect(page.locator("aside")).toHaveCount(0);

  await page.evaluate(() => window.renderOverview());
  // Wait past the fixture request delay to observe any effect restart/flicker.
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.fixture.requests), 2,
    "Equal partition values must not restart verification when the prop object changes");
  assert.equal(await page.evaluate(() => window.fixture.events.includes(true)), false);

  await page.evaluate(() => { window.fixture.fail = true; window.renderOverview(true); });
  await expect(page.locator("aside")).toBeVisible();
  await expect(page.getByTestId("saved-content")).toBeVisible();
  await page.evaluate(() => { window.fixture.fail = false; window.renderOverview(true); });
  await expect(page.getByTestId("saved-content")).toBeVisible();
  await expect(page.locator("aside")).toHaveCount(0);
  assert.equal(await page.evaluate(() => window.fixture.cleanup), 0);
  assert.deepEqual(errors, []);
  console.log("Offline banner checks passed: cancellation, stable partition, real outage and recovery.");
} finally {
  await browser.close();
}
