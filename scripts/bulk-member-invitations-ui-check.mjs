import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { createRequire } from "node:module";
import tailwind from "@tailwindcss/postcss";

const require = createRequire(import.meta.url);
const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");

const org = "72000000-0000-4000-8000-000000000001";
const ensemble = "72300000-0000-4000-8000-000000000001";
const second = "72300000-0000-4000-8000-000000000002";
const voice = "72400000-0000-4000-8000-000000000001";
const locales = Object.fromEntries(["en", "de"].map(locale => [locale, JSON.parse(readFileSync(`messages/${locale}.json`, "utf8"))]));
const mocks = {
  "next/link": `import React from 'react'; export default function Link({children, ...props}) { return React.createElement('a', props, children); }`,
  "@/lib/actions/bulk-member-invitations": `
    import { validMemberRow } from "@/lib/bulk-member-invitations";
    let snapshot = null;
    export async function readBulkMembers() { return snapshot; }
    export async function preflightBulkMembers(org, rows) {
      window.preflightCalls = (window.preflightCalls || 0) + 1;
      return rows.map(row => ({ id: row.id, status: !validMemberRow(row) ? "invalid" : row.email.startsWith("ensemble") ? "add_ensemble" : row.email.startsWith("member") ? "already_member" : "ready" }));
    }
    export async function startBulkMembers(org, operationId, rows) {
      window.startCalls = (window.startCalls || 0) + 1;
      snapshot = { operationId, rows, results: (await preflightBulkMembers(org, rows)).map((r,i) => ({ ...r, status: r.status === "ready" ? rows[i].selected ? "queued" : "skipped" : r.status })) };
      return structuredClone(snapshot);
    }
    export async function processBulkMembers() {
      for (const r of snapshot.results.filter(r => r.status === "queued").slice(0, 2)) r.status = "invited";
      return structuredClone(snapshot);
    }
    export async function retryBulkMembers() { return structuredClone(snapshot); }
  `,
};
const bundle = await build({ stdin: { contents: `
  import React from 'react'; import { createRoot } from 'react-dom/client';
  import { NextIntlClientProvider } from 'next-intl';
  import { ScopedAdminMutationProvider } from './components/admin/ScopedAdminMutationProvider';
  import { BulkMemberInvitations } from './components/admin/BulkMemberInvitations';
  import { MemberOnboardingActions } from './components/admin/MemberOnboardingActions';
  import { WorkspacePageHeader } from './components/workspace/Workspace';
  const locales = ${JSON.stringify(locales)};
  const locale = new URLSearchParams(window.location.search).get('locale') || 'en';
  createRoot(document.getElementById('root')).render(<NextIntlClientProvider locale={locale} messages={locales[locale]} timeZone="Europe/Berlin">
    <ScopedAdminMutationProvider organizationId="${org}"><div className="min-w-0 space-y-6">
    <WorkspacePageHeader title={locales[locale].admin.members} actions={<MemberOnboardingActions membersHref="/members" labels={{
      invite: locales[locale].admin.bulkMembers.inviteOne, bulk: locales[locale].admin.bulkMembers.title,
      create: locales[locale].admin.memberOnboarding.actions.createUser, guest: locales[locale].admin.memberOnboarding.actions.createGuest
    }} />} />
    <BulkMemberInvitations ensembles={[
      { id:'${ensemble}',name:'Main Choir',voiceGroups:[{id:'${voice}',name:'Upper voices'}]},
      { id:'${second}',name:'Chamber Choir',voiceGroups:[]}
    ]} /></div></ScopedAdminMutationProvider></NextIntlClientProvider>);
  `, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, format: "iife", platform: "browser", write: false,
  define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "ui-boundaries", setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => path in mocks ? { path, namespace: "fixture" } : undefined);
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: mocks[path], loader: "ts", resolveDir: process.cwd() }));
  } }] });
const css = (await postcss([tailwind()]).process(readFileSync("app/globals.css", "utf8"), { from: path.resolve("app/globals.css") })).css;
const html = `<html><head><meta charset="utf-8"><style>${css}</style></head><body style="padding:24px;background:var(--workspace-bg);color:var(--workspace-text)"><main id="root"></main><script>${bundle.outputFiles[0].text}</script></body></html>`;
if (process.argv.includes("--artifact")) {
  const output = path.join(tmpdir(), "choirspace-bulk-members-ui.html");
  writeFileSync(output, html); console.log(output);
}
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route("https://bulk-members.test/**", route => route.fulfill({ contentType: "text/html", body: html }));
  const page = await context.newPage();
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto("https://bulk-members.test");
  await page.getByLabel(/Email addresses/).fill("anna@example.com; ANNA@example.com, foo@\nmember@example.com\nmax@example.com");
  await page.getByRole("button", { name: "Review addresses", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(4);
  await expect(page.getByText("1 duplicate addresses removed.", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Select foo@", exact: true })).not.toBeChecked();
  const firstRow = page.locator("tbody tr").first();
  await firstRow.getByRole("textbox", { name: "Display name" }).fill("Anna Weber");
  await page.getByRole("combobox", { name: "Ensemble", exact: true }).first().selectOption(ensemble);
  await page.getByRole("button", { name: "Set ensemble", exact: true }).click();
  await expect(firstRow.getByRole("combobox", { name: "Ensemble", exact: true })).toHaveValue(ensemble);
  await expect(page.locator("tbody tr").nth(1).getByRole("combobox", { name: "Ensemble", exact: true })).toHaveValue("");
  await page.getByRole("combobox", { name: "Voice group", exact: true }).first().selectOption(voice);
  await page.getByRole("button", { name: "Set voice group", exact: true }).click();
  await expect(firstRow.getByRole("combobox", { name: "Voice group", exact: true })).toHaveValue(voice);
  await firstRow.getByRole("combobox", { name: "Ensemble", exact: true }).selectOption(second);
  await expect(firstRow.getByRole("combobox", { name: "Voice group", exact: true })).toHaveValue("");
  assert.equal(await page.evaluate(() => window.startCalls || 0), 0);
  await page.getByRole("button", { name: "Check invitations", exact: true }).click();
  await expect(page.getByRole("button", { name: "Send 2 invitations", exact: true })).toBeVisible();
  // Editing invalidates the confirmation, so stale preflight cannot be submitted.
  await firstRow.getByRole("textbox", { name: "Display name" }).fill("Anna W.");
  await expect(page.getByRole("button", { name: /Send 2 invitations/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Check invitations", exact: true }).click();
  await page.getByRole("button", { name: "Send 2 invitations", exact: true }).click();
  await expect(page.getByText("4 of 4 rows completed", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(4);
  await expect(page.getByText("Invalid email or assignment", { exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => window.startCalls), 1);
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  await page.setViewportSize({ width: 820, height: 1100 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole("button", { name: "Start a new batch" }).click();
  await page.getByLabel(/Email addresses/).fill("first@example.com second@example.com");
  await page.getByRole("button", { name: "Review addresses", exact: true }).click();
  await page.getByRole("button", { name: "Clear selection", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select first@example.com", exact: true }).check();
  await page.getByRole("button", { name: "Remove selected", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.goto("https://bulk-members.test/?locale=de");
  await expect(page.getByRole("button", { name: "Adressen prüfen", exact: true })).toBeVisible();
  for (const locale of ["en", "de"]) {
    const copy = locales[locale].admin.bulkMembers;
    for (const width of [320, 375, 390, 640, 820, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`https://bulk-members.test/?locale=${locale}`);
      await expect(page.getByRole("link", { name: copy.title, exact: true })).toBeVisible();
      await page.getByLabel(copy.paste).fill("new@example.com ensemble@example.com foo@");
      await page.getByRole("button", { name: copy.review, exact: true }).click();
      await page.getByRole("button", { name: copy.preflight, exact: true }).click();
      const confirmation = page.getByRole("button", { name: locale === "en"
        ? "Send 1 invitation and add 1 ensemble assignment"
        : "1 Einladung senden und 1 Ensemble-Zuordnung hinzufügen", exact: true });
      await expect(confirmation).toBeVisible();
      const colors = await confirmation.evaluate(element => {
        const style = getComputedStyle(element);
        return { background: style.backgroundColor, text: style.color };
      });
      assert.notEqual(colors.background, colors.text, "Confirmation text must remain legible");
      const layout = await page.evaluate(() => {
        const targets = [...document.querySelectorAll('button, header a')];
        const boxes = targets.map(element => ({ text: element.textContent, ...element.getBoundingClientRect().toJSON() }));
        return { overflow: document.documentElement.scrollWidth > innerWidth,
          outside: boxes.filter(box => box.x < 0 || box.right > innerWidth || box.height < 44),
          overlaps: boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b =>
            Math.min(a.right, b.right) > Math.max(a.x, b.x) && Math.min(a.bottom, b.bottom) > Math.max(a.y, b.y))) };
      });
      assert.deepEqual(layout, { overflow: false, outside: [], overlaps: [] }, `${locale} at ${width}px`);
      if (process.argv.includes("--artifact") && width === 390) {
        await page.screenshot({ path: path.join(tmpdir(), `choirspace-bulk-mobile-${locale}.png`), fullPage: true });
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log("PASS browser: bulk workflow plus English/German directory buttons, grouped controls and mixed confirmation at 320, 375, 390, 640, 820 and 1280px; no overlap or page overflow; 44px touch targets.");
} finally { await browser.close(); }
