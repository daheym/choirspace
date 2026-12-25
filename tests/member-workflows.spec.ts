import { testLogin } from "./fixture-logins";
import { disposableDatabase } from "./disposable-database";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// Uses the existing offline-media fixture against an isolated LOCAL app.
const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3197";
const organizationId = "00000000-0000-0000-0000-000000000001";
const ensembleId = "91000000-0000-4000-8000-000000000003";
const orgRoot = `/o/${organizationId}`;
const ensembleRoot = `${orgRoot}/e/${ensembleId}`;
const pieceId = "91000000-0000-4000-8000-000000000006";
const piecePath = `${ensembleRoot}/pieces/offline-protected-media-fixture`;
const concertPath = `${orgRoot}/concerts/95000000-0000-4000-8000-000000000001`;
const assignmentId = randomUUID();
let hadSharedPieceLink = true;
const guestMembershipId = "91000000-0000-4000-8000-000000000010";
let originalGuest: { role: string; guest_can_view_sheet_music: boolean };

function sql(query: string) {
  if (!["localhost", "127.0.0.1"].includes(new URL(baseUrl).hostname)) {
    throw new Error("member_workflows_requires_local_app");
  }
  return execFileSync("docker", ["exec", "-i", disposableDatabase().container, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-At", "-v", "ON_ERROR_STOP=1"], {
    input: query, encoding: "utf8", windowsHide: true,
  }).trim();
}

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });
test.beforeAll(() => {
  hadSharedPieceLink = sql(`select count(*) from public.project_pieces where project_id='95000000-0000-4000-8000-000000000001' and piece_id='${pieceId}';`) !== "0";
  originalGuest = JSON.parse(sql(`select row_to_json(m) from (select role,guest_can_view_sheet_music from public.organization_memberships where id='${guestMembershipId}') m;`));
  sql(`insert into public.practice_assignments (id,ensemble_id,piece_id,title,audience_scope)
    values ('${assignmentId}','${ensembleId}','${pieceId}','Workflow regression assignment','all');
    update public.organization_memberships set role='guest',guest_can_view_sheet_music=false where id='${guestMembershipId}';`);
});
test.afterAll(() => {
  sql(`delete from public.user_resource_activity where resource_id='${assignmentId}';
    delete from public.practice_assignments where id='${assignmentId}';
    ${originalGuest ? `update public.organization_memberships set role='${originalGuest.role}',guest_can_view_sheet_music=${originalGuest.guest_can_view_sheet_music} where id='${guestMembershipId}';` : ""}
    ${!hadSharedPieceLink ? `delete from public.project_pieces where project_id='95000000-0000-4000-8000-000000000001' and piece_id='${pieceId}';` : ""}`);
});

async function signIn(page: Page, guest = false) {
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("Email", { exact: true }).fill(guest ? "offline-media-privacy-e2e@example.invalid" : "offline-media-e2e@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill(guest ? testLogin("privacy") : testLogin("member"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/u);
}

test("Rehearsals opens on the first click from organization and ensemble pages", async ({ page }) => {
  await signIn(page);
  for (const destination of ["Profile", "Calendar", "Concerts", "Learning", "Pieces"]) {
    const nav = page.getByRole("navigation", { name: "Primary navigation", exact: true });
    await nav.getByRole("link", { name: destination, exact: true }).click();
    await expect(nav.getByRole("link", { name: destination, exact: true })).toHaveAttribute("aria-current", "page");
    await nav.getByRole("link", { name: "Rehearsals", exact: true }).click();
    await expect(page).toHaveURL(`${baseUrl}${ensembleRoot}/rehearsals`);
    await expect(page.getByRole("heading", { level: 1, name: "Rehearsals", exact: true })).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${baseUrl}${orgRoot}/profile`);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("navigation", { name: "All destinations" }).getByRole("link", { name: "Rehearsals", exact: true }).click();
  await expect(page).toHaveURL(`${baseUrl}${ensembleRoot}/rehearsals`);
});

test("members can switch language and retain it on reload", async ({ page }) => {
  await signIn(page);
  await page.goto(`${baseUrl}${orgRoot}/profile`);
  await page.getByRole("button", { name: "German", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("heading", { level: 1, name: "Profil", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Profil", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Englisch", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Profile", exact: true })).toBeVisible();
});

test("Done persists completion without refreshing loaded players", async ({ page }) => {
  await signIn(page);
  await page.goto(`${baseUrl}${piecePath}`);
  const mixer = page.getByRole("region", { name: "Voice Mixer", exact: true });
  await expect(mixer.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  await mixer.getByLabel("Tempo", { exact: true }).selectOption("75");
  // Wait for the initially requested score too, so its lazy first download
  // cannot be mistaken for a refetch caused by completing the assignment.
  await expect(page.locator(".react-pdf__Page canvas").first()).toBeVisible();
  const playback = page.getByText("Traditional playback", { exact: true }).locator("..");
  const audio = playback.locator("audio");
  await expect(audio).toHaveCount(1);
  const loadedAudio = await audio.elementHandle();
  await audio.evaluate((element: HTMLAudioElement) => { element.loop = true; });
  // The actual Play control prepares this private source on first use.
  await playback.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0);
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === piecePath || url.pathname.includes("/offline-assets/") || url.pathname.includes("/storage/v1/object/")) requests.push(url.pathname);
  });
  const assignment = page.locator("article").filter({ has: page.getByRole("heading", { level: 3, name: "Workflow regression assignment", exact: true }) }).last();
  const response = page.waitForResponse((candidate) => candidate.url().endsWith(`/assignments/${assignmentId}/complete`));
  await assignment.getByRole("button", { name: "I've worked on this", exact: true }).click();
  const completionResponse = await response;
  expect(completionResponse.status(), await completionResponse.text()).toBe(200);
  await expect(assignment.getByText("Done for now", { exact: true })).toBeVisible();
  expect(await loadedAudio!.evaluate((element: HTMLAudioElement) => element.isConnected && !element.paused)).toBe(true);
  await expect(mixer.getByLabel("Tempo", { exact: true })).toHaveValue("75");
  expect(requests).toEqual([]);
  expect(sql(`select count(*) from public.user_resource_activity where resource_id='${assignmentId}' and completed_at is not null;`)).toBe("1");
  await page.reload();
  await expect(assignment.getByText("Done for now", { exact: true })).toBeVisible();
});

test("Concert PDF navigation stays below the score on desktop and phone", async ({ page }) => {
  await signIn(page);
  await page.goto(`${baseUrl}${concertPath}/mode`);
  const nav = page.getByRole("navigation", { name: "Score page navigation" });
  const canvas = page.locator(".react-pdf__Page canvas").first();
  await expect(canvas).toBeVisible();
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(size);
    await expect.poll(async () => {
      const scoreBox = await canvas.boundingBox();
      const navBox = await nav.boundingBox();
      return Boolean(scoreBox && navBox && scoreBox.y + scoreBox.height <= navBox.y + 1 && navBox.y + navBox.height <= size.height + 1);
    }).toBe(true);
  }
  await page.screenshot({ path: "build/member-workflows-concert.png" });
});

test("guest Home placeholders and unshared Concert mode stay consistent", async ({ page }) => {
  await signIn(page, true);
  const homeResponse = await page.goto(`${baseUrl}${ensembleRoot}`);
  expect(homeResponse?.status(), await page.locator("body").innerText()).toBe(200);
  await expect(page.getByRole("region", { name: /^next rehearsal$/iu })).toContainText("signed in as a guest");
  await expect(page.getByRole("region", { name: /^last rehearsal$/iu })).toContainText("signed in as a guest");
  await page.goto(`${baseUrl}${orgRoot}/profile`);
  await expect(page.getByText("Visibility", { exact: true })).toHaveCount(0);
  await page.goto(`${baseUrl}${concertPath}`);
  await expect(page.getByRole("link", { name: "Concert mode", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Concert mode", exact: true })).toBeDisabled();
  const blocked = await page.goto(`${baseUrl}${concertPath}/mode`);
  expect(blocked?.status()).toBe(404);
  await expect(page.getByRole("navigation", { name: "Score page navigation" })).toHaveCount(0);
  sql(`update public.organization_memberships set guest_can_view_sheet_music=true where id='${guestMembershipId}';`);
  sql(`insert into public.project_pieces (project_id,piece_id,sort_order)
    select '95000000-0000-4000-8000-000000000001','${pieceId}',10
    where not exists (select 1 from public.project_pieces where project_id='95000000-0000-4000-8000-000000000001' and piece_id='${pieceId}');`);
  await page.goto(`${baseUrl}${concertPath}`);
  await expect(page.getByRole("link", { name: "Concert mode", exact: true })).toBeVisible();
});
