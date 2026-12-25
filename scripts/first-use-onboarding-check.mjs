import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { indexedDB } from "fake-indexeddb";
import { chromium, expect } from "@playwright/test";

const userId = "10000000-0000-4000-8000-000000000001";
const organizationId = "00000000-0000-0000-0000-000000000001";
const membershipId = "30000000-0000-4000-8000-000000000001";
const partition = { userId, organizationId, membershipId };
const read = (file) => readFile(file, "utf8");
const messages = { en: JSON.parse(await read("messages/en.json")).firstUse, de: JSON.parse(await read("messages/de.json")).firstUse };
const installMessages = { en: JSON.parse(await read("messages/en.json")).profile.installApp, de: JSON.parse(await read("messages/de.json")).profile.installApp };

function mocksPlugin(mocks) {
  return { name: "test-boundaries", setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => path in mocks ? { path, namespace: "fixture" } : undefined);
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: mocks[path], loader: "ts" }));
  } };
}
async function loadModule(file, mocks = {}) {
  const result = await build({ entryPoints: [file], bundle: true, platform: "node", format: "esm", write: false,
    plugins: [mocksPlugin(mocks)] });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}

const versions = await loadModule("lib/onboarding/first-use.ts");
assert.equal(versions.accountSetupStep(undefined), "language");
assert.equal(versions.accountSetupStep(1), "done");
assert.equal(versions.needsOnboarding(1, 2), true);
assert.equal(versions.needsOnboarding(2, 1), false);

// Exercise real server actions and existing display-name validation. Only I/O
// boundaries are mocked; no database, account or production endpoint is used.
globalThis.fixture = { user: { id: userId, user_metadata: {} }, writes: [], rpcCalls: [], cookies: [] };
const action = await loadModule("lib/actions/first-use.ts", {
  "server-only": "",
  "next/cache": "export function revalidatePath() {}",
  "next/headers": "export async function cookies() { return { set(...args) { globalThis.fixture.cookies.push(args); } }; }",
  "@/lib/write-freeze": "export function assertWritesEnabled() {}",
  "@/lib/access/organization-access": `export class ChoirContextError extends Error {};
    export async function resolveOrganizationAccess(id) {
      if (globalThis.fixture.denied) throw new ChoirContextError();
      return { organizationId: id, membershipId: ${JSON.stringify(membershipId)}, userId: ${JSON.stringify(userId)} };
    }`,
  "@/lib/supabase/server": `export async function createClient() { return {
    auth: {
      async getUser() { return { data: { user: globalThis.fixture.user }, error: null }; },
      async getClaims() { return { data: { claims: { sub: globalThis.fixture.user?.id } }, error: null }; },
      async updateUser({ data }) {
        if (globalThis.fixture.failSave) return { data: {}, error: new Error('save failed') };
        globalThis.fixture.writes.push(data);
        Object.assign(globalThis.fixture.user.user_metadata, data);
        return { data: { user: globalThis.fixture.user }, error: null };
      }
    },
    rpc(name, args) {
      globalThis.fixture.rpcCalls.push({ name, args });
      return { async maybeSingle() { return globalThis.fixture.failProfile ? { data: null, error: null }
        : { data: { display_name: args.target_display_name }, error: null }; } };
    }
  }; }`,
});
assert.equal((await action.completeAccountSetup(organizationId, { displayName: "Alex" })).ok, false);
globalThis.fixture.failSave = true;
assert.equal((await action.saveAccountLocale("en")).ok, false);
assert.equal(globalThis.fixture.user.user_metadata.account_onboarding_version, undefined);
globalThis.fixture.failSave = false;
assert.equal((await action.completeAccountSetup("20000000-0000-4000-8000-000000000001", { displayName: "Alex" })).ok, false);
assert.equal((await action.saveAccountLocale("en")).ok, true);
assert.equal(globalThis.fixture.cookies[0][0], "choirspace-locale");
assert.equal(globalThis.fixture.user.user_metadata.locale, "en");
for (const input of [{ displayName: "Alex", voiceGroupId: "soprano" }, { displayName: "Alex", voice: "alto" }, { displayName: " " }, { displayName: "x".repeat(121) }]) {
  assert.equal((await action.completeAccountSetup(organizationId, input)).ok, false);
}
assert.equal(globalThis.fixture.rpcCalls.length, 0);
globalThis.fixture.denied = true;
assert.equal((await action.completeAccountSetup(organizationId, { displayName: "Alex" })).ok, false);
globalThis.fixture.denied = false;
globalThis.fixture.failProfile = true;
assert.equal((await action.completeAccountSetup(organizationId, { displayName: "Alex" })).ok, false);
assert.equal(globalThis.fixture.user.user_metadata.account_onboarding_version, undefined);
globalThis.fixture.failProfile = false;
globalThis.fixture.failSave = true;
assert.equal((await action.completeAccountSetup(organizationId, { displayName: "Alex" })).ok, false);
assert.equal(globalThis.fixture.user.user_metadata.account_onboarding_version, undefined);
globalThis.fixture.failSave = false;
assert.equal((await action.completeAccountSetup("20000000-0000-4000-8000-000000000001", { displayName: "Alex" })).ok, false);
assert.equal((await action.completeAccountSetup(organizationId, { displayName: "  Alex  " })).ok, true);
assert.equal(globalThis.fixture.rpcCalls.at(-1).name, "update_profile_display_name");
assert.deepEqual(globalThis.fixture.rpcCalls.at(-1).args, {
  target_membership_id: membershipId, target_display_name: "Alex",
});
assert.equal(globalThis.fixture.user.user_metadata.account_onboarding_version, 1);
assert.equal(versions.accountSetupStep(globalThis.fixture.user.user_metadata.account_onboarding_version), "done");
assert.equal((await action.saveAccountLocale("de")).ok, true);
assert.equal(globalThis.fixture.user.user_metadata.account_onboarding_version, 1);
console.log("PASS real account actions: locale, completion ordering, existing name validation and voice-input rejection");

Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: indexedDB });
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { storage: { persist: async () => false } } });
const db = await loadModule("lib/offline/database.ts");
const metadata = await loadModule("lib/offline/metadata-store.ts");
const settings = await metadata.readOfflineDeviceSettings(userId);
await db.withOfflineTransaction(["settings"], "readwrite", async (tx) => {
  await db.idbRequest(tx.objectStore("settings").put({ ...settings, persistence: "granted" }));
});
await db.withOfflineTransaction(["assets", "keys", "authorizations"], "readwrite", async (tx) => {
  await db.idbRequest(tx.objectStore("assets").put({ localStorageKey: "private-fixture", ciphertext: "private" }));
  await db.idbRequest(tx.objectStore("keys").put({ keyId: "private-fixture", userId }));
  await db.idbRequest(tx.objectStore("authorizations").put({ scopeKey: "private-fixture", userId }));
});
await db.clearOfflineDatabaseContents({ preserveDeviceSettings: true });
await db.withOfflineTransaction(["assets", "keys", "authorizations"], "readonly", async (tx) => {
  for (const name of ["assets", "keys", "authorizations"]) assert.equal(await db.idbRequest(tx.objectStore(name).count()), 0);
});
assert.equal((await metadata.readOfflineDeviceSettings(userId)).persistence, "granted");
assert.equal((await metadata.readOfflineDeviceSettings("another-user")).persistence, "unknown");
assert.doesNotMatch(await read("app/sw.ts"), /deleteOfflineDatabase|clearOfflineDatabaseContents|indexedDB\.deleteDatabase/);
assert.doesNotMatch(await read("lib/onboarding/first-use.ts"), /process\.env|package\.json|BUILD_ID|git/);
console.log("PASS IndexedDB: logout removes private data and preserves user-scoped settings");

// Real React UI with mocked server actions and router.
const browserMocks = {
  "next/navigation": "const router = { refresh() {} }; export function useRouter() { return router; }",
  "@/lib/actions/first-use": `export async function saveAccountLocale(locale) {
    if (window.failLocale) return { ok: false };
    const a = JSON.parse(localStorage.getItem('fixture-account') || '{}');
    localStorage.setItem('fixture-account', JSON.stringify({ ...a, locale })); return { ok: true };
  }
  export async function completeAccountSetup(organizationId, input) {
    const a = JSON.parse(localStorage.getItem('fixture-account') || '{}');
    localStorage.setItem('fixture-account', JSON.stringify({ ...a, account_onboarding_version: 1, displayName: input.displayName }));
    return { ok: true };
  }`,
};
async function browserBundle(accountVersion = 1) {
  const versionSource = (await read("lib/onboarding/first-use.ts"))
    .replace("CURRENT_ACCOUNT_ONBOARDING_VERSION = 1", `CURRENT_ACCOUNT_ONBOARDING_VERSION = ${accountVersion}`);
  return build({ stdin: { contents: `
  import React from 'react'; import { createRoot } from 'react-dom/client';
  import { FirstUseGate } from './components/onboarding/FirstUseGate';
  const a = JSON.parse(localStorage.getItem('fixture-account') || '{}');
  createRoot(document.getElementById('root')).render(<FirstUseGate offlineEnabled
    accountVersion={a.account_onboarding_version} accountLocale={a.locale || 'en'}
    accountUnavailable={!!window.accountUnavailable} initialDisplayName={a.displayName || ''}
    partition={${JSON.stringify(partition)}} messages={${JSON.stringify(messages)}} installMessages={${JSON.stringify(installMessages)}}
  ><div data-testid="dashboard">Dashboard</div></FirstUseGate>);
  `, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, platform: "browser", format: "iife", write: false,
  define: { "process.env.NODE_ENV": '"production"' }, plugins: [mocksPlugin({
    ...browserMocks,
    "@/lib/onboarding/first-use": versionSource,
  })] });
}
const bundle = await browserBundle();

const browser = await chromium.launch({ headless: true });
try {
  async function fresh(account = {}, options = {}) {
    let servedBundle = bundle;
    const context = await browser.newContext({ locale: "en-US" });
    await context.addInitScript(({ account, options }) => {
      if (!localStorage.getItem("fixture-account")) localStorage.setItem("fixture-account", JSON.stringify(account));
      Object.assign(window, options);
      if (options.disableStorage) Object.defineProperty(window, "indexedDB", { value: undefined });
    }, { account, options });
    await context.route("https://onboarding.test/**", (route) => route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/fixture.js"></script>' }));
    await context.route("https://onboarding.test/fixture.js", (route) => route.fulfill({ contentType: "application/javascript", body: servedBundle.outputFiles[0].text }));
    const page = await context.newPage();
    page.on("pageerror", (error) => { throw error; });
    await page.goto("https://onboarding.test");
    return { context, page, useBundle(next) { servedBundle = next; } };
  }
  const { context, page } = await fresh();
  await expect(page.getByRole("radio", { name: "Deutsch" })).toBeChecked();
  // The browser may offer installation before the final onboarding step.
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => { window.installCalls = (window.installCalls || 0) + 1; };
    event.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
    window.dispatchEvent(event);
  });
  await expect(page.getByTestId("dashboard")).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.locator("select")).toHaveCount(0);
  await page.getByRole("radio", { name: "English", exact: true }).check();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await page.evaluate(() => { window.failLocale = true; });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.evaluate(() => { window.failLocale = false; });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("textbox", { name: messages.en.displayName })).toBeVisible();
  assert.equal(await page.evaluate(() => localStorage.getItem("choirspace-locale")), "en");
  assert.match(await page.evaluate(() => document.cookie), /choirspace-locale=en/);
  await expect(page.getByRole("radio", { name: messages.en.automatic })).toBeChecked();
  await page.getByRole("radio", { name: messages.en.manual }).check();
  await page.getByRole("textbox").fill("Alex");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: messages.en.installTitle })).toBeVisible();
  await expect(page.getByTestId("dashboard")).toHaveCount(0);
  await page.getByRole("button", { name: installMessages.en.button.replace("{productName}", "Choirspace"), exact: true }).click();
  assert.equal(await page.evaluate(() => window.installCalls), 1);
  await expect(page.getByText(installMessages.en.dismissed, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: messages.en.continueInBrowser }).click();
  await expect(page.getByTestId("dashboard")).toBeVisible();
  const account = await page.evaluate(() => JSON.parse(localStorage.getItem("fixture-account")));
  assert.equal(account.displayName, "Alex");
  await page.reload();
  await expect(page.getByTestId("dashboard")).toBeVisible();
  console.log("PASS browser: language, name, installation and optional manual mode");

  // Same account on a different browser goes directly to the app.
  const second = await fresh(account);
  await expect(second.page.getByTestId("dashboard")).toBeVisible();
  await second.page.reload();
  await expect(second.page.getByTestId("dashboard")).toBeVisible();

  second.useBundle(await browserBundle(2));
  await second.page.reload();
  await expect(second.page.getByRole("radio", { name: "Deutsch" })).toBeChecked();
  console.log("PASS browser: account version upgrade without a device step");

  const unavailable = await fresh(account, { disableStorage: true });
  await expect(unavailable.page.getByTestId("dashboard")).toBeVisible();
  await unavailable.context.close();
  const offlineAccount = await fresh(account, { accountUnavailable: true });
  await expect(offlineAccount.page.getByRole("alert")).toHaveText(messages.en.error);
  await expect(offlineAccount.page.getByTestId("dashboard")).toHaveCount(0);
  await expect(offlineAccount.page.getByRole("button", { name: "Try again" })).toBeVisible();
  await offlineAccount.context.close();
  for (const options of [{}, { disableStorage: true }]) {
    const initial = await fresh({}, options);
    await initial.page.getByRole("radio", { name: "English", exact: true }).check();
    await initial.page.getByRole("button", { name: "Continue", exact: true }).click();
    await initial.page.getByRole("textbox").fill("Sam");
    await initial.page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(initial.page.getByRole("heading", { name: messages.en.installTitle })).toBeVisible();
    await expect(initial.page.getByText(installMessages.en.fallbackInstruction, { exact: true })).toBeVisible();
    await initial.page.getByRole("button", { name: messages.en.continueInBrowser }).click();
    await expect(initial.page.getByTestId("dashboard")).toBeVisible();
    await initial.context.close();
  }
  console.log("PASS browser: initial installation offer without offline setup or available storage");
  console.log("PASS browser: unavailable account/storage recovery");

  // A reset account sees the account setup again.
  await page.evaluate(() => localStorage.setItem("fixture-account", "{}"));
  await page.reload();
  await expect(page.getByRole("radio", { name: "Deutsch" })).toBeChecked();
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await expect(page.getByRole("textbox", { name: messages.de.displayName })).toBeVisible();
  await expect(page.getByRole("radio", { name: messages.de.manual })).toBeChecked();
  await page.getByRole("textbox").fill("Alex");
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await expect(page.getByRole("heading", { name: messages.de.installTitle })).toBeVisible();
  await page.getByRole("button", { name: messages.de.continueInBrowser }).click();
  await expect(page.getByTestId("dashboard")).toBeVisible();
  console.log("PASS browser: account reset retains device choice");
  await context.close();
  await second.context.close();
} finally { await browser.close(); }

console.log("First-use onboarding checks passed.");
