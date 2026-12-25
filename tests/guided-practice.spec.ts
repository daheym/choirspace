import { testLogin } from "./fixture-logins";
import { waitForOfflineWorker } from "./offline-worker";
import { disposableDatabase } from "./disposable-database";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

const base = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const choirPath = "/o/00000000-0000-0000-0000-000000000001";
const root = `${choirPath}/e/91000000-0000-4000-8000-000000000003`;
const warmup = "warmup:96000000-0000-4000-8000-000000000011";
const assignment = "assignment:96000000-0000-4000-8000-000000000015";
const passage = "passage:96000000-0000-4000-8000-000000000013";
const piece = "piece:91000000-0000-4000-8000-000000000006";
const xml = "piece:91000000-0000-4000-8000-000000000011";

async function expandSavedParts(slots: Locator, count: number) {
  await expect(slots).toHaveCount(count);
  for (const slot of await slots.all()) {
    const toggle = slot.locator("button[aria-expanded]").first();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
}

test("assignment retention menu, validation, member visibility, guided expiry and opt-in cleanup", async ({ page, browser }) => {
  const { container } = disposableDatabase();
  const ensemble = "91000000-0000-4000-8000-000000000003";
  const assignmentId = assignment.split(":")[1];
  const sql = (input: string) => execFileSync("docker", ["exec", "-i", container, "psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres"], { input, encoding: "utf8", windowsHide: true }).trim();
  execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true });
  const priorPolicy = sql(`select row_to_json(p) from public.practice_assignment_retention_policy p where ensemble_id='${ensemble}';`);
  const priorDue = sql(`select coalesce(due_at::text, '') from public.practice_assignments where id='${assignmentId}';`);
  const memberContext = await browser.newContext({ locale: "en-GB" });
  try {
    sql(`delete from public.practice_assignment_retention_policy where ensemble_id='${ensemble}'; update public.practice_assignments set due_at=now()-interval '10 days' where id='${assignmentId}';`);
    await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
    await page.goto(`${base}/login`);
    await page.getByLabel("Email").fill("offline-media-owner@example.invalid");
    await page.getByLabel("Password").fill(testLogin("owner"));
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expectSignedIn(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}${root}/admin/practice`);
    await page.getByLabel("More", { exact: true }).click();
    await page.getByRole("link", { name: "Assignment retention policy", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Assignment retention", exact: true })).toBeVisible();
    const visibleDays = page.getByLabel("Unfinished assignments: days visible after deadline", { exact: true });
    const completedDays = page.getByLabel("Completed assignments: days visible after deadline", { exact: true });
    const guidedDays = page.getByLabel("Guided practice: days included after deadline", { exact: true });
    const cleanup = page.getByRole("checkbox", { name: /Enable automatic deletion/ });
    const save = page.getByRole("button", { name: "Save policy", exact: true });
    const savePolicy = async () => {
      // The previous success banner stays visible while a second save is in flight.
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "POST"
          && new URL(r.url()).pathname === `${root}/admin/practice/retention`),
        save.click(),
      ]);
      expect(response.status()).toBeLessThan(400);
      await expect(page.getByRole("status").filter({ hasText: "Assignment retention policy saved." })).toBeVisible();
    };
    await expect(visibleDays).toHaveValue("30");
    await expect(completedDays).toHaveValue("0");
    await expect(guidedDays).toHaveValue("7");
    await expect(cleanup).not.toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/assignment-retention-mobile.png", fullPage: true });
    await guidedDays.fill("31");
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: "must not exceed" })).toBeVisible();
    const member = await memberContext.newPage();
    await signIn(member);
    await member.goto(`${base}${root}/practice`);
    await expect(member.getByText("Guided current assignment", { exact: true }).first()).toBeVisible();
    await member.goto(sessionUrl([assignment]));
    await expect(member.getByRole("heading", { level: 2, name: "Guided current assignment", exact: true })).toHaveCount(0);
    await guidedDays.fill("15");
    await savePolicy();
    await member.goto(sessionUrl([assignment]));
    await expect(member.getByRole("heading", { level: 2, name: "Guided current assignment", exact: true })).toBeVisible();
    await visibleDays.fill("5"); await guidedDays.fill("3");
    await savePolicy();
    expect(sql(`select member_visible_days, guided_practice_days from public.practice_assignment_retention_policy where ensemble_id='${ensemble}';`)).toBe("5|3");
    await member.goto(`${base}${root}/practice`);
    await expect(member.getByText("Guided current assignment", { exact: true })).toHaveCount(0);
    await page.goto(`${base}${root}/admin/practice/archive`);
    await expect(page.getByText("Guided current assignment", { exact: true }).first()).toBeVisible();
    await page.getByLabel("More", { exact: true }).click();
    await page.getByRole("link", { name: "Assignment retention policy", exact: true }).click();
    await visibleDays.fill("30"); await guidedDays.fill("15");
    await cleanup.check(); await savePolicy();
    expect(sql(`select delete_after_days from public.practice_assignment_retention_policy where ensemble_id='${ensemble}';`)).toBe("365");
    await cleanup.uncheck(); await savePolicy();
    expect(sql(`select delete_after_days is null from public.practice_assignment_retention_policy where ensemble_id='${ensemble}';`)).toBe("t");
    await expect(page.getByText("Automatic deletion is disabled. Assignment history is kept.", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByRole("link", { name: "Back to Practice administration", exact: true })).toBeInViewport();
    await page.screenshot({ path: "test-results/assignment-retention-desktop.png", fullPage: true });
  } finally {
    await memberContext.close();
    sql(`delete from public.practice_assignment_retention_policy where ensemble_id='${ensemble}';
      ${priorPolicy ? `insert into public.practice_assignment_retention_policy select * from json_populate_record(null::public.practice_assignment_retention_policy,'${priorPolicy.replaceAll("'", "''")}');` : ""}
      update public.practice_assignments set due_at=${priorDue ? `'${priorDue.replaceAll("'", "''")}'::timestamptz` : "null"} where id='${assignmentId}';`);
  }
});
test.use({ locale: "en-GB" });
test.setTimeout(120000);

async function expectSignedIn(page: Page) {
  await expect(page).toHaveURL(
    (url) => url.origin === new URL(base).origin &&
      (url.pathname === choirPath || url.pathname.startsWith(`${choirPath}/`)),
    { timeout: 20_000 },
  );
}

async function signIn(page: Page, offline = false) {
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
  await page.goto(`${base}/login`);
  if (offline) await waitForOfflineWorker(page);
  await page.getByLabel("Email").fill("offline-media-e2e@example.invalid");
  await page.getByLabel("Password").fill(testLogin("member"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expectSignedIn(page);
}
function sessionUrl(items: string[]) { return `${base}${root}/practice/session?${new URLSearchParams({ items: items.join(",") })}`; }

test("generated session stays focused and stable across reload, Previous, Skip and End", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto(`${base}${root}/practice`);
  await expect(page.getByRole("heading", { name: "Amber voices" })).toBeVisible();
  await page.getByRole("radio", { name: "15 min", exact: true }).check();
  await page.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(page.getByTestId("practice-session")).toBeVisible();
  const ids = new URL(page.url()).searchParams.get("items");
  expect(ids?.split(",")[0]).toBe(warmup);
  expect(ids?.split(",")[1]).toBe(assignment);
  await page.screenshot({ path: "test-results/guided-practice-mobile.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("navigation", { name: "Mobile navigation" })).toHaveCount(0);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Guided current assignment", exact: true })).toBeVisible();
  await page.reload();
  expect(new URL(page.url()).searchParams.get("items")).toBe(ids);
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Gentle warmup", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Guided current assignment", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "End practice", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Practice complete" })).toBeVisible();
  await expect(page.locator('[data-testid="practice-session"] ul')).toContainText("Guided current assignment");
  await expect(page.locator('[data-testid="practice-session"] ul')).not.toContainText("Gentle warmup");
  const history = await page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.startsWith("practice-recency:")).map(([, value]) => JSON.parse(value)));
  expect(history.flat()).toEqual(expect.arrayContaining([expect.objectContaining({ id: warmup, skipped: true }), expect.objectContaining({ id: assignment, skipped: false })]));
  await page.getByRole("link", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("button", { name: "I've worked on this", exact: true })).toBeVisible();
});

test("canonical passage mixer, PDF annotations and MusicXML remain in session", async ({ page }) => {
  await signIn(page);
  await page.goto(sessionUrl([passage, piece, xml]));
  await expect(page.getByRole("heading", { level: 2, name: "Guided bars 1–2" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Tempo", exact: true }).first()).toHaveValue("80");
  await expect(page.getByRole("region", { name: "Voice Mixer", exact: true }).getByRole("combobox", { name: "Tempo", exact: true })).toHaveValue("80");
  await expect(page.getByText("Voice Mixer", { exact: true }).first()).toBeVisible();
  const sourceIds = new URL(page.url()).searchParams.get("items");
  await expect(page.getByRole("link", { name: "Practice this", exact: true })).toHaveAttribute("href", "#voice-mixer");
  await page.getByRole("link", { name: "Practice this", exact: true }).click();
  expect(new URL(page.url()).searchParams.get("items")).toBe(sourceIds);
  expect(new URL(page.url()).hash).toBe("#voice-mixer");
  await expect(page.getByRole("link", { name: "All voices", exact: true })).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("items")).toBe(sourceIds);
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.locator(".react-pdf__Page").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /annotation|marking/i }).first()).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Fixture interactive score", { exact: true }).first()).toBeVisible();
  await expect(page.locator("[data-score-viewport] svg").first()).toBeVisible();
  await expect(page.getByTestId("practice-session")).toBeVisible();
});

test("cold offline generation only opens downloaded content", async ({ page, context }) => {
  const protectedRequests: string[] = [];
  context.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.includes("/offline-assets/") || pathname.includes("/storage/v1/object/")) protectedRequests.push(pathname);
  });
  await signIn(page, true);
  // Start with just the explicitly saved package for the cold offline session.
  await page.goto(`${base}${choirPath}/profile`);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Clear all offline data for this choir" }).click();
  await expect(page.getByRole("button", { name: "Reload to resume" })).toBeEnabled();
  await page.locator(`a[href="${choirPath}/pieces"]:visible`).first().click();
  await page.locator(`a[href^="${root}/pieces/offline-protected-media-fixture"]:visible`).first().click();
  await expect(page.getByTestId("offline-piece-primary-action")).toBeEnabled();
  const navigations: string[] = [];
  page.on("framenavigated", frame => { if (frame === page.mainFrame()) navigations.push(new URL(frame.url()).pathname); });
  await page.getByTestId("offline-piece-primary-action").click();
  try {
    await expect(page.getByTestId("offline-piece-status")).toContainText("Saved on this device", { timeout: 30_000 });
  } catch (error) {
    const state = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open("choirspace-offline-v1"); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      const records = await new Promise<Array<{ sources: string[]; status: string; error: string | null }>>((resolve, reject) => { const request = db.transaction("packages").objectStore("packages").getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      db.close(); return records.map(({ sources, status, error }) => ({ sources, status, error }));
    });
    await test.info().attach("offline-save-state", { contentType: "application/json",
      body: JSON.stringify({ navigations, state, action: await page.getByTestId("offline-piece-primary-action").textContent() }) });
    throw error;
  }
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // The worker must survive a cold offline navigation without relying on the
  // HTTP cache from a PDF that happened to finish loading while online.
  expect(await page.evaluate(async () => {
    const keys = await Promise.all((await caches.keys()).map(async name => (await caches.open(name)).keys()));
    return keys.flat().some(request => /\/_next\/static\/media\/pdf\.worker[^/]*\.mjs(?:\?|$)/.test(request.url));
  })).toBe(true);
  // Leave the online viewer before the cutoff. Its lazy PDF request can
  // start after the smaller batch of offline downloads has already finished.
  await page.goto("about:blank");
  protectedRequests.length = 0;
  await context.setOffline(true);
  await page.goto(`${base}${root}/practice/session`);
  await expect(page.getByRole("button", { name: "Start practice", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(page.getByTestId("practice-session")).toBeVisible();
  const ids = new URL(page.url()).searchParams.get("items")?.split(",") ?? [];
  expect(ids.every(id => [assignment, passage, piece].includes(id))).toBe(true);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();
  await page.goto(sessionUrl([passage, piece]));
  await expect(page.getByRole("combobox", { name: "Tempo", exact: true }).first()).toHaveValue("80");
  await expect(page.getByRole("region", { name: "Voice Mixer", exact: true }).getByRole("combobox", { name: "Tempo", exact: true })).toHaveValue("80");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "2 of 2", exact: true })).toBeVisible();
  await expect(page.locator(".react-pdf__Page").first()).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("practice-session")).toBeVisible();
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();
  expect(protectedRequests).toEqual([]);
});

test("unknown source cannot be rendered through a forged session URL", async ({ page }) => {
  await signIn(page);
  await page.goto(sessionUrl(["piece:00000000-0000-4000-8000-000000000000"]));
  await expect(page.getByText("This practice content is no longer available. You can start a new session.")).toBeVisible();
  await expect(page.locator("audio")).toHaveCount(0);
});

test("flow editor saves custom lengths, repeated pins, reorder and archived exceptions", async ({ page, browser }) => {
  page.setDefaultTimeout(15000);
  const hydrationErrors: string[] = [];
  page.on("console", message => {
    if (message.type() === "error" && /hydrat|didn't match|#418/i.test(message.text())) hydrationErrors.push(message.text());
  });
  execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs", "--archived"], { windowsHide: true });
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
  await page.goto(`${base}/login`);
  await page.getByLabel("Email").fill("offline-media-owner@example.invalid");
  await page.getByLabel("Password").fill(testLogin("owner"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expectSignedIn(page);
  const memberContext = await browser.newContext({ locale: "en-GB" });
  try {
    await page.goto(`${base}${root}/admin/practice/guided`);
    await expect(page.getByRole("heading", { name: "Session flow", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Allowed content" })).toHaveCount(0);
    const slots = page.getByTestId("flow-slot");
    await expect(slots).toHaveCount(6);
    // Repeated SSR requests must hydrate with working instruction references,
    // even when dnd-kit's server counter has advanced beyond the browser's.
    for (let reload = 0; reload < 2; reload++) {
      await page.reload();
      await expect(slots).toHaveCount(6);
      await expect.poll(() => page.getByRole("button", { name: /^Move part \d+$/ }).evaluateAll(handles =>
        handles.length === 6 && handles.every(handle => {
          const id = handle.getAttribute("aria-describedby");
          return Boolean(id && document.getElementById(id)?.textContent?.trim());
        }))).toBe(true);
    }
    expect(hydrationErrors).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    const firstCard = slots.first();
    const disclosure = firstCard.locator("button[aria-expanded]");
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await expect(disclosure.locator("svg")).toBeVisible();
    await expect(firstCard.getByRole("checkbox", { name: "Include this part", exact: true })).toBeVisible();
    await expect(firstCard.getByText("Include this part", { exact: true })).toBeVisible();
    await expect(firstCard.getByRole("combobox", { name: "Practice type", exact: true })).toBeHidden();
    await firstCard.getByRole("checkbox", { name: "Include this part", exact: true }).uncheck();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await firstCard.getByRole("checkbox", { name: "Include this part", exact: true }).check();
    await firstCard.screenshot({ path: "test-results/guided-collapsed-card.png" });
    await disclosure.focus();
    await page.keyboard.press("Enter");
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await expect(firstCard.getByRole("combobox", { name: "Practice type", exact: true })).toBeVisible();
    await disclosure.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await disclosure.click();
    await page.setViewportSize({ width: 1280, height: 720 });
    while (await slots.count()) await slots.first().getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("button", { name: "Add practice part", exact: true }).click();
    await slots.first().getByRole("combobox", { name: "Content selection", exact: true }).selectOption("selected");
    await slots.first().getByRole("checkbox", { name: "Gentle warmup", exact: true }).check();
    await page.getByRole("combobox", { name: "Type to add", exact: true }).selectOption("piece");
    await page.getByRole("button", { name: "Add practice part", exact: true }).click();
    await slots.nth(1).getByRole("combobox", { name: "Content selection", exact: true }).selectOption("selected");
    await slots.nth(1).getByLabel("Find content", { exact: true }).fill("Finale");
    await expect(slots.nth(1).getByTestId("content-results").getByRole("checkbox")).toHaveCount(1);
    await slots.nth(1).getByTestId("content-results").getByRole("checkbox").check();
    await slots.nth(1).getByLabel("Find content", { exact: true }).fill("no-such-song");
    await expect(slots.nth(1).getByText("No matching content. Try another search.")).toBeVisible();
    await expect(slots.nth(1).getByRole("button", { name: /Remove .* from selection/ })).toHaveCount(1);
    await slots.nth(1).getByLabel("Find content", { exact: true }).clear();
    await slots.nth(1).getByRole("button", { name: "Duplicate", exact: true }).click();
    await expect(slots).toHaveCount(3);
    await slots.nth(2).getByLabel("Suggested time (minutes)", { exact: true }).fill("3");
    await page.getByLabel("Minutes (5–60)", { exact: true }).fill("17");
    await page.getByRole("button", { name: "Add length", exact: true }).click();
    for (const minutes of [10, 15, 20]) await page.getByRole("button", { name: `Remove ${minutes}-minute option`, exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Default duration", exact: true })).toHaveValue("17");
    // Keyboard reorder and explicit mobile controls both edit the same occurrence list.
    const handle = page.getByRole("button", { name: "Move part 1", exact: true });
    await handle.scrollIntoViewIfNeeded(); await handle.focus(); await page.keyboard.press("Space");
    await expect(handle).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[id^="DndLiveRegion-"]')).toContainText("position 1");
    // KeyboardSensor attaches its keydown listener in a deferred timer after pickup.
    // Allow that browser task to complete before sending the first movement key.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await page.keyboard.press("ArrowDown");
    await expect(page.locator('[id^="DndLiveRegion-"]')).toContainText("position 2");
    await page.keyboard.press("Space");
    await expect(slots.first().getByRole("combobox", { name: "Practice type", exact: true })).toHaveValue("piece");
    await slots.nth(1).getByRole("button", { name: "Move up", exact: true }).click();
    await expect(slots.first().getByRole("combobox", { name: "Practice type", exact: true })).toHaveValue("warmup");
    // Pointer dragging at desktop width.
    // The searchable cards are taller than the old native-select rows. Keep both
    // drag endpoints inside the viewport rather than moving the pointer offscreen.
    await page.setViewportSize({ width: 1280, height: 2400 });
    await slots.first().scrollIntoViewIfNeeded();
    const first = await page.getByRole("button", { name: "Move part 1", exact: true }).boundingBox();
    const second = await page.getByRole("button", { name: "Move part 2", exact: true }).boundingBox();
    expect(first).not.toBeNull(); expect(second).not.toBeNull();
    await page.mouse.move(first!.x + 20, first!.y + 20); await page.mouse.down();
    await page.mouse.move(second!.x + 20, second!.y + second!.height / 2, { steps: 15 }); await page.mouse.up();
    await expect(slots.first().getByRole("combobox", { name: "Practice type", exact: true })).toHaveValue("piece");
    const warmupSlot = slots.filter({ has: page.locator('option[value="warmup"]:checked') });
    for (let move = 0; move < 2; move++) {
      if (await slots.first().getByRole("combobox", { name: "Practice type", exact: true }).inputValue() === "warmup") break;
      await warmupSlot.getByRole("button", { name: "Move up", exact: true }).click();
    }
    await expect(slots.first().getByRole("combobox", { name: "Practice type", exact: true })).toHaveValue("warmup");
    await page.screenshot({ path: "test-results/guided-settings-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    let forged = false;
    await page.route("**/admin/practice/guided", async route => {
      const body = route.request().postData();
      if (route.request().method() === "POST" && body?.includes(warmup.split(":")[1])) {
        forged = true;
        await route.continue({ postData: body.replaceAll(warmup.split(":")[1], "96000000-0000-4000-8000-000000000099") });
      } else await route.continue();
    });
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Check the practice parts" })).toBeVisible();
    expect(forged).toBe(true);
    await page.unroute("**/admin/practice/guided");
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Guided Practice settings saved." })).toBeVisible();
    await page.reload();
    await expect(slots).toHaveCount(3);
    await expect(slots.nth(2).getByLabel("Suggested time (minutes)", { exact: true })).toHaveValue("3");
    await page.screenshot({ path: "test-results/guided-settings-mobile.png", fullPage: true });
    const member = await memberContext.newPage();
    await signIn(member); await member.goto(`${base}${root}/practice`);
    await expect(member.getByRole("radio", { name: "17 min", exact: true })).toBeChecked();
    await expect(member.getByRole("radio")).toHaveCount(1);
    await member.getByRole("button", { name: "Start practice", exact: true }).click();
    await expect(member.getByTestId("practice-session")).toBeVisible();
    const sessionHref = member.url();
    const steps = JSON.parse(new URL(sessionHref).searchParams.get("steps")!);
    expect(steps.map((step: string[]) => step[1])).toEqual([warmup, xml, xml]);
    expect(new Set(steps.map((step: string[]) => step[0])).size).toBe(3);
    await member.getByRole("button", { name: "Next", exact: true }).click();
    await expect(member.getByText("Fixture interactive score", { exact: true }).first()).toBeVisible();
    await member.getByRole("button", { name: "Next", exact: true }).click();
    await expect(member.getByRole("heading", { level: 1 })).toContainText("3");
    await member.reload();
    expect(new URL(member.url()).searchParams.get("steps")).toBe(JSON.stringify(steps));
    await member.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(member.getByRole("heading", { level: 1 })).toContainText("2");
    await member.getByRole("button", { name: "End practice", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Practice complete" })).toBeVisible();
    await member.goto(`${base}${root}/admin/practice/guided`);
    await expect(member.getByRole("button", { name: "Save settings", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Restore defaults", exact: true }).click();
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Guided Practice settings saved." })).toBeVisible();
    await member.goto(sessionHref);
    await expect(member.getByText("This practice content is no longer available. You can start a new session.")).toBeVisible();
  } finally {
    await memberContext.close();
    execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true });
  }
});

test("card pools support multiple songs, categories and independent exercise choices", async ({ page, browser }) => {
  execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true });
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
  await page.goto(`${base}/login`);
  await page.getByLabel("Email").fill("offline-media-owner@example.invalid");
  await page.getByLabel("Password").fill(testLogin("owner"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expectSignedIn(page);
  const memberContext = await browser.newContext({ locale: "en-GB" });
  try {
    await page.goto(`${base}${root}/admin/practice/guided`);
    const slots = page.getByTestId("flow-slot");
    while (await slots.count()) await slots.first().getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("combobox", { name: "Type to add", exact: true }).selectOption("piece");
    await page.getByRole("button", { name: "Add practice part", exact: true }).click();
    const songs = slots.nth(0);
    await expect(songs.getByRole("spinbutton", { name: "Number of items", exact: true })).toHaveValue("1");
    await songs.getByRole("spinbutton", { name: "Number of items", exact: true }).fill("2");
    await songs.getByRole("combobox", { name: "Content selection", exact: true }).selectOption("selected");
    const choices = songs.getByTestId("content-results").getByRole("checkbox");
    await expect(choices).toHaveCount(3);
    await choices.nth(0).check(); await choices.nth(1).check();
    await songs.getByLabel("Find content", { exact: true }).fill("no-match-at-all");
    await expect(songs.getByTestId("content-results").getByRole("checkbox")).toHaveCount(0);
    await expect(songs.getByRole("button", { name: /from selection/ })).toHaveCount(2);
    await songs.getByLabel("Find content", { exact: true }).clear();
    await page.getByRole("button", { name: "Add practice part", exact: true }).click();
    const category = slots.nth(1);
    await category.getByRole("spinbutton", { name: "Number of items", exact: true }).fill("4");
    await category.getByRole("combobox", { name: "Content selection", exact: true }).selectOption("category");
    await category.getByRole("checkbox", { name: "Canons", exact: true }).check();
    await category.getByRole("checkbox", { name: "Popular songs", exact: true }).check();
    await expect(category.getByTestId("card-summary")).toContainText("2 available in the admin catalog");
    await category.getByRole("checkbox", { name: "Popular songs", exact: true }).uncheck();
    await expect(category.getByTestId("card-summary")).toContainText("1 available in the admin catalog");
    await category.getByRole("checkbox", { name: "Learning", exact: true }).uncheck();
    await expect(category.getByTestId("card-summary")).toContainText("No matching content.");
    await category.getByRole("checkbox", { name: "Learning", exact: true }).check();
    await expect(songs.getByRole("button", { name: /from selection/ })).toHaveCount(2);
    await page.getByRole("combobox", { name: "Type to add", exact: true }).selectOption("exercise");
    await page.getByRole("button", { name: "Add practice part", exact: true }).click();
    await slots.nth(2).getByRole("combobox", { name: "Content selection", exact: true }).selectOption("category");
    await expect(slots.nth(2).getByRole("checkbox", { name: "Warmups", exact: true })).toHaveCount(0);
    await slots.nth(2).getByRole("checkbox", { name: "Choir practice", exact: true }).check();
    await slots.nth(2).getByRole("checkbox", { name: "Breathing", exact: true }).check();
    await slots.nth(2).getByRole("checkbox", { name: "Include this part", exact: true }).uncheck();
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Guided Practice settings saved." })).toBeVisible();
    await page.reload();
    await expect(slots).toHaveCount(3);
    await expect(slots.nth(0).getByRole("button", { name: /from selection/ })).toHaveCount(2);
    await expect(slots.nth(0).getByRole("spinbutton", { name: "Number of items", exact: true })).toHaveValue("2");
    await expect(slots.nth(1).getByRole("spinbutton", { name: "Number of items", exact: true })).toHaveValue("4");
    await expect(slots.nth(1).getByRole("checkbox", { name: "Canons", exact: true })).toBeChecked();
    await expect(slots.nth(2).getByRole("checkbox", { name: "Choir practice", exact: true })).toBeChecked();
    await expect(slots.nth(2).getByRole("checkbox", { name: "Breathing", exact: true })).toBeChecked();
    await expect(slots.nth(2).getByRole("checkbox", { name: "Include this part", exact: true })).not.toBeChecked();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/guided-card-pools-mobile.png", fullPage: true });
    const member = await memberContext.newPage();
    await signIn(member); await member.goto(`${base}${root}/practice`);
    await member.getByRole("button", { name: "Start practice", exact: true }).click();
    await expect(member.getByTestId("practice-session")).toBeVisible();
    const steps = new URL(member.url()).searchParams.get("steps");
    expect(JSON.parse(steps!).length).toBe(3);
    expect(JSON.parse(steps!)[2][1]).toBe(piece);
    expect(new Set(JSON.parse(steps!).slice(0, 2).map((step: string[]) => step[1]))).toEqual(new Set([xml, "piece:91000000-0000-4000-8000-000000000013"]));
    expect(JSON.parse(steps!).every((step: string[]) => step[1].startsWith("piece:"))).toBe(true);
    await expect(member.getByText("Suggested time: 2 min 30 sec", { exact: true })).toBeVisible();
    await member.getByRole("button", { name: "Next", exact: true }).click();
    await expect(member.getByRole("heading", { name: "2 of 3", exact: true })).toBeVisible();
    await expect(member.getByText("Suggested time: 2 min 30 sec", { exact: true })).toBeVisible();
    await member.getByRole("button", { name: "Next", exact: true }).click();
    await expect(member.getByRole("heading", { name: "3 of 3", exact: true })).toBeVisible();
    await expect(member.getByText("Suggested time: 5 min 0 sec", { exact: true })).toBeVisible();
    await member.reload();
    expect(new URL(member.url()).searchParams.get("steps")).toBe(steps);
    await expect(member.getByRole("heading", { name: "3 of 3", exact: true })).toBeVisible();
    await member.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(member.getByRole("heading", { name: "2 of 3", exact: true })).toBeVisible();
    await page.goto(`${base}/o/00000000-0000-0000-0000-000000000001/profile`);
    await page.getByRole("button", { name: "German", exact: true }).click();
    await expect(page.getByRole("button", { name: "Deutsch", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.goto(`${base}${root}/admin/practice/guided`);
    await expandSavedParts(slots, 3);
    await expect(page.getByRole("combobox", { name: "Inhalte auswählen", exact: true })).toHaveCount(3);
    await page.screenshot({ path: "test-results/guided-card-pools-de.png", fullPage: true });
  } finally {
    await memberContext.close();
    execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true });
  }
});

test("time versions save whole-part inclusion and members use the shared order", async ({ page, browser }) => {
  execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true });
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
  await page.goto(`${base}/login`);
  await page.getByLabel("Email").fill("offline-media-owner@example.invalid");
  await page.getByLabel("Password").fill(testLogin("owner"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expectSignedIn(page);
  const memberContext = await browser.newContext({ locale: "en-GB" });
  try {
    await page.goto(`${base}${root}/admin/practice/guided`);
    const slots = page.getByTestId("flow-slot");
    while (await slots.count()) await slots.first().getByRole("button", { name: "Remove", exact: true }).click();
    for (const type of ["warmup", "exercise"]) {
      await page.getByRole("combobox", { name: "Type to add", exact: true }).selectOption(type);
      await page.getByRole("button", { name: "Add practice part", exact: true }).click();
    }
    await slots.nth(1).getByRole("checkbox", { name: "10 min", exact: true }).uncheck();
    await expect(slots.nth(1).getByRole("checkbox", { name: "All time versions", exact: true })).not.toBeChecked();
    await expect(page.getByTestId("flow-preview-10")).not.toContainText("Exercises");
    await expect(page.getByTestId("flow-preview-20")).toContainText("Exercises");
    // Duration edits retain explicit choices, and unrestricted cards follow new lengths.
    await page.getByRole("button", { name: "Remove 15-minute option", exact: true }).click();
    await page.getByRole("spinbutton", { name: "Minutes (5–60)", exact: true }).fill("25");
    await page.getByRole("button", { name: "Add length", exact: true }).click();
    await expect(slots.nth(0).getByRole("checkbox", { name: "25 min", exact: true })).toBeChecked();
    await expect(slots.nth(1).getByRole("checkbox", { name: "25 min", exact: true })).not.toBeChecked();
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Guided Practice settings saved." })).toBeVisible();
    await page.reload();
    await expect(slots.nth(1).getByRole("checkbox", { name: "10 min", exact: true })).not.toBeChecked();
    await expect(slots.nth(1).getByRole("checkbox", { name: "20 min", exact: true })).toBeChecked();
    await expect(slots.nth(1).getByRole("checkbox", { name: "25 min", exact: true })).not.toBeChecked();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/guided-time-versions-mobile.png", fullPage: true });
    const member = await memberContext.newPage();
    await signIn(member);
    for (const [minutes, sources] of [[10, [warmup]], [20, [warmup, "exercise:96000000-0000-4000-8000-000000000012"]]] as const) {
      await member.goto(`${base}${root}/practice`);
      await member.getByRole("radio", { name: `${minutes} min`, exact: true }).check();
      await expect(member.getByText("Some practice parts have fewer available items than requested.", { exact: false })).toHaveCount(0);
      await member.getByRole("button", { name: "Start practice", exact: true }).click();
      await expect(member.getByTestId("practice-session")).toBeVisible();
      const steps = new URL(member.url()).searchParams.get("steps");
      expect(JSON.parse(steps!).map((step: string[]) => step[1])).toEqual(sources);
      await member.reload();
      expect(new URL(member.url()).searchParams.get("steps")).toBe(steps);
    }
    // An explicitly empty duration stays empty, with a clear admin preview and disabled start.
    await expandSavedParts(slots, 2);
    await slots.nth(0).getByRole("checkbox", { name: "25 min", exact: true }).uncheck();
    await expect(page.getByTestId("flow-preview-25")).toContainText("Members cannot start it.");
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Guided Practice settings saved." })).toBeVisible();
    await member.goto(`${base}${root}/practice`);
    await member.getByRole("radio", { name: "25 min", exact: true }).check();
    await expect(member.getByRole("button", { name: "Start practice", exact: true })).toBeDisabled();
    await page.goto(`${base}/o/00000000-0000-0000-0000-000000000001/profile`);
    await page.getByRole("button", { name: "German", exact: true }).click();
    await expect(page.getByRole("button", { name: "Deutsch", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.goto(`${base}${root}/admin/practice/guided`);
    await expandSavedParts(slots, 2);
    await expect(page.getByRole("group", { name: "In diesen Zeitvarianten enthalten", exact: true })).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/guided-time-versions-de.png", fullPage: true });
  } finally {
    await memberContext.close();
    execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true });
  }
});

test("missing settings start the new default flow", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs", "--new-flow"], { windowsHide: true });
  try {
    await signIn(page); await page.goto(`${base}${root}/practice`);
    await page.getByRole("button", { name: "Start practice", exact: true }).click();
    await expect(page.getByTestId("practice-session")).toBeVisible();
    expect(new URL(page.url()).searchParams.get("flow")).toBe("2");
    expect(JSON.parse(new URL(page.url()).searchParams.get("steps")!).map((step: string[]) => step[1])).toContain(passage);
    await page.reload(); await expect(page.getByTestId("practice-session")).toBeVisible();
  } finally { execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true }); }
});

test("sparse repertoire starts a useful ten-minute session without assignments", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs", "--sparse"], { windowsHide: true });
  try {
    await signIn(page);
    await page.goto(`${base}${root}/practice`);
    await page.getByRole("button", { name: "Start practice", exact: true }).click();
    await expect(page.getByTestId("practice-session")).toBeVisible();
    expect(new URL(page.url()).searchParams.get("items")?.split(",")).toEqual([warmup, piece]);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator(".react-pdf__Page").first()).toBeVisible();
    await page.getByRole("button", { name: "End practice", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Practice complete" })).toBeVisible();
  } finally {
    execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true });
  }
});

test("admin review labels extra materials while guided practice follows the member voice audience", async ({ page, browser }) => {
  execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs", "--voice-audience"], { windowsHide: true });
  const memberContext = await browser.newContext({ locale: "en-GB" });
  try {
    await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
    await page.goto(`${base}/login`);
    await page.getByLabel("Email").fill("offline-media-owner@example.invalid");
    await page.getByLabel("Password").fill(testLogin("owner"));
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expectSignedIn(page);
    await page.goto(`${base}${root}/pieces/offline-protected-media-fixture?playbacks=all`);
    const notice = page.locator("aside").filter({ has: page.getByRole("heading", { name: "Visible through admin access" }) });
    await expect(notice).toContainText("Sheet music: Fixture score");
    await expect(notice).toContainText("Voice playback: Traditional playback");
    await expect(notice).toContainText("Assignment: Guided current assignment");
    await page.screenshot({ path: "test-results/guided-admin-visibility.png", fullPage: true });
    await page.goto(`${sessionUrl([piece])}&playbacks=all`);
    await expect(page.getByTestId("practice-session")).toBeVisible();
    await expect(page.locator(".react-pdf__Page")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Traditional playback", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "All voices", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Voice Mixer", exact: true })).toBeVisible();
    for (const restricted of [passage, assignment]) {
      await page.goto(sessionUrl([restricted]));
      await expect(page.getByText("This practice content is no longer available. You can start a new session.")).toBeVisible();
    }
    await page.goto(sessionUrl([xml]));
    await expect(page.getByTestId("practice-session")).toBeVisible();
    await expect(page.locator("[data-score-viewport] svg")).toHaveCount(0);
    const member = await memberContext.newPage();
    await signIn(member);
    await member.goto(sessionUrl([passage, piece]));
    await expect(member.getByTestId("practice-session")).toBeVisible();
    await member.getByRole("button", { name: "Next", exact: true }).click();
    await expect(member.locator(".react-pdf__Page").first()).toBeVisible();
  } finally {
    await memberContext.close();
    execFileSync(process.execPath, ["scripts/guided-practice-fixture.mjs"], { windowsHide: true });
  }
});
