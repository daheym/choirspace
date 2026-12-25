import { testLogin } from "./fixture-logins";
import { waitForOfflineWorker } from "./offline-worker";
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const fixture = Object.freeze({
  email: "offline-media-privacy-e2e@example.invalid",
  ensembleId: "91000000-0000-4000-8000-000000000003",
  organizationId: "00000000-0000-0000-0000-000000000001",
  ownerEmail: "offline-media-owner@example.invalid",
  ownerPassword: testLogin("owner"),
  password: testLogin("privacy"),
});

const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const piecePath = `/o/${fixture.organizationId}/e/${fixture.ensembleId}/pieces/musicxml-finale`;
const scoreFollowingEnabled =
  process.env.MUSICXML_SCORE_FOLLOWING_ROLLOUT === undefined ||
  process.env.MUSICXML_SCORE_FOLLOWING_ROLLOUT === "general";

test.describe.configure({ mode: "serial" });

test("admin can upload, analyze, and persist a MusicXML part mapping", async ({ page }) => {
  test.setTimeout(180_000);
  await page.context().addCookies([
    { name: "choirspace-locale", value: "en", url: baseUrl },
  ]);
  await signIn(page, {
    email: fixture.ownerEmail,
    password: fixture.ownerPassword,
    profileName: "MusicXML Admin",
  });
  await page.goto(
    `${baseUrl}/o/${fixture.organizationId}/admin/pieces/musicxml-finale?tab=files#files`,
  );

  await uploadMusicXml(page, {
    filePath: path.join(
      process.cwd(),
      "tests/fixtures/musicxml-exporters/five-lines.musicxml",
    ),
    title: "E2E MusicXML upload",
  });
  await page.goto(adminFilesPath(true));
  await uploadMusicXml(page, {
    filePath: path.join(
      process.cwd(),
      "tests/fixtures/musicxml-exporters/sibelius-grand-staff.xml",
    ),
    title: "E2E XML upload",
  });
  await mapUploadedVoiceAndAccompaniment(page, "E2E MusicXML upload");
  await cleanupUploadedMusicXmlFixtures();
  await page.goto(adminFilesPath(true));

  await expect(page.getByText("MusicXML score", { exact: true })).toBeVisible();
  const reanalyzeButton = page.getByRole("button", {
    name: /^(?:Re-analyze|Analyzing…?)$/u,
  });
  await reanalyzeButton.click();
  await expect(reanalyzeButton).toBeDisabled();
  await expect(reanalyzeButton).toBeEnabled({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Detected parts", { exact: true })).toBeVisible({
    timeout: 30_000,
  });

  const firstMapping = page.locator('select[aria-label^="Choirspace role for"]').first();
  const voiceValue = await firstMapping
    .locator('option[value^="voice:"]')
    .first()
    .getAttribute("value");
  expect(voiceValue).not.toBeNull();
  await firstMapping.selectOption({ label: "Ensemble (all voices)" });
  const saveMappingButton = page.getByRole("button", {
    name: /^(?:Save part mapping|Saving…?)$/u,
  });
  await saveMappingButton.click();
  await expect(saveMappingButton).toBeDisabled();
  await expect(saveMappingButton).toBeEnabled({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");

  await page.reload();
  const persistedMapping = page.locator('select[aria-label^="Choirspace role for"]').first();
  await expect(persistedMapping).toHaveValue("other");
  await persistedMapping.selectOption(voiceValue!);
  await saveMappingButton.click();
  await expect(saveMappingButton).toBeDisabled();
  await expect(saveMappingButton).toBeEnabled({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(persistedMapping).toHaveValue(voiceValue!);
});

test("saved MusicXML BPM settings reach member playback and persist after reload", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  await signIn(page, { email: fixture.ownerEmail, password: fixture.ownerPassword, profileName: "MusicXML Tempo Admin" });
  await page.goto(adminFilesPath());
  const form = page.locator('input[name="musicxml_default_tempo_bpm"]').first().locator("xpath=ancestor::form");
  const original = await Promise.all(["default", "min", "max"].map(name => form.locator(`input[name="musicxml_${name}_tempo_bpm"]`).inputValue()));
  const memberContext = await browser.newContext();
  try {
    for (const [name, value] of [["default", "80"], ["min", "60"], ["max", "90"]]) {
      await form.locator(`input[name="musicxml_${name}_tempo_bpm"]`).fill(value);
    }
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form).toHaveAttribute("aria-busy", "false");
    await page.reload();
    await expect(form.locator('input[name="musicxml_default_tempo_bpm"]')).toHaveValue("80");
    await memberContext.addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
    const member = await memberContext.newPage();
    await signIn(member, { email: fixture.email, password: fixture.password, profileName: "MusicXML Tempo Member" });
    await member.goto(`${baseUrl}${piecePath}`);
    const player = member.getByTestId("musicxml-practice-player");
    await player.locator('[data-playback-status="ready"]').waitFor({ timeout: 30_000 });
    const bpm = player.locator('[data-control="score-tempo"]');
    const slider = player.locator('[data-control="tempo"]');
    await expect(bpm).toHaveAttribute("data-bpm", "80");
    await expect(slider).toHaveAttribute("min", "60");
    await expect(slider).toHaveAttribute("max", "90");
    await slider.fill("70");
    await expect(bpm).toHaveAttribute("data-bpm", "70");
    await player.locator('[data-control="loop"]').click();
    await player.locator('[data-control="loop"]').click();
    await expect(bpm).toHaveAttribute("data-bpm", "70");
    await slider.fill("60"); await expect(bpm).toHaveAttribute("data-bpm", "60");
    await slider.fill("90"); await expect(bpm).toHaveAttribute("data-bpm", "90");
    const packageResponse = await member.request.get(`${baseUrl}/api/o/${fixture.organizationId}/e/${fixture.ensembleId}/pieces/91000000-0000-4000-8000-000000000011/offline-package`);
    expect(packageResponse.ok()).toBe(true);
    const manifest = await packageResponse.json();
    expect(manifest.musicXmlPlaybackTempoSettings["92000000-0000-4000-8000-000000000006"]).toEqual({ defaultTempoBpm: 80, minTempoBpm: 60, maxTempoBpm: 90 });
    await member.reload();
    await player.locator('[data-playback-status="ready"]').waitFor({ timeout: 30_000 });
    await expect(bpm).toHaveAttribute("data-bpm", "80");
  } finally {
    await memberContext.close();
    await page.goto(adminFilesPath());
    for (const [index, name] of ["default", "min", "max"].entries()) {
      await form.locator(`input[name="musicxml_${name}_tempo_bpm"]`).fill(original[index]);
    }
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form).toHaveAttribute("aria-busy", "false");
  }
});

test("mapped member receives My Voice from the canonical voice group", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.context().addCookies([
    { name: "choirspace-locale", value: "en", url: baseUrl },
  ]);
  try {
    await signIn(page, {
      email: fixture.email,
      password: fixture.password,
      profileName: "MusicXML Mapped Member",
    });
    await page.goto(`${baseUrl}${piecePath}`);
    const player = page.getByTestId("musicxml-practice-player");
    await player.locator('[data-playback-status="ready"]').waitFor({
      timeout: 30_000,
    });
    await player.getByText("Part mixer", { exact: true }).click();
    await expect(player.getByText("My Voice is matched to your voice group.")).toBeVisible();
    await expect(player.getByRole("combobox", { name: "My Voice" })).toHaveCount(0);
    await player.getByRole("combobox", { name: "Mixer preset" })
      .selectOption("my_voice_only");
  } finally {
    await resetUploadedMusicXmlMapping();
  }
});

test("eligible member MusicXML playback stays local after an offline cold start", async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  const protectedRequests: string[] = [];
  context.on("request", (request) => {
    const url = request.url();
    if (url.includes("/offline-assets/") || /\/storage\/v1\/object\/(?:authenticated|sign)/u.test(url)) {
      protectedRequests.push(url);
    }
  });

  await context.addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  await signIn(page, {
    email: fixture.email,
    password: fixture.password,
    profileName: "MusicXML Member",
  });
  await page.goto(`${baseUrl}${piecePath}?qa=${Date.now()}`);

  const onlinePlayer = page.getByTestId("musicxml-practice-player");
  await onlinePlayer.locator('[data-playback-status="ready"]').waitFor({ timeout: 30_000 });
  await page.locator('#sheet-music [data-musicxml-render-status="ready"]')
    .waitFor({ timeout: 30_000 });
  if (scoreFollowingEnabled) {
    await verifyScoreFollowLayout(page, onlinePlayer);
  }
  await onlinePlayer.getByText("Part mixer", { exact: true }).click();
  await expect(onlinePlayer.getByRole("combobox", { name: "My Voice" })).toBeVisible();
  await onlinePlayer.getByRole("combobox", { name: "My Voice" }).selectOption({ index: 1 });
  await setTempoPercent(onlinePlayer, 75);
  await onlinePlayer.locator('[data-control="part-mute"]').first().click();
  await setOneSecondLoop(onlinePlayer);

  await page.getByTestId("offline-piece-primary-action").click();
  await expect(page.getByTestId("offline-piece-status")).toContainText("Saved on this device");
  await page.evaluate(async () => navigator.serviceWorker.ready);

  protectedRequests.length = 0;
  await context.setOffline(true);
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "MusicXML Finale", exact: true }).click();
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();

  const offlinePlayer = page.getByTestId("musicxml-practice-player");
  await offlinePlayer.locator('[data-playback-status="ready"]').waitFor({ timeout: 30_000 });
  await offlinePlayer.locator('[data-musicxml-render-status="ready"]').waitFor({ timeout: 30_000 });
  await offlinePlayer.getByText("Part mixer", { exact: true }).click();
  await offlinePlayer.locator('[data-control="play"]').click();
  await offlinePlayer.locator('[data-control="play"][data-playing="true"]').waitFor();
  if (scoreFollowingEnabled) {
    const cursor = offlinePlayer.locator('img[id^="cursorImg"]').first();
    await cursor.waitFor({ state: "visible" });
    await expect(cursor).toBeVisible();
    await expect(offlinePlayer.locator('[data-control="score-follow"]'))
      .toHaveCount(0);
  }
  await setTempoPercent(offlinePlayer, 75);
  await offlinePlayer.locator('[data-control="part-mute"]').first().click();
  await setOneSecondLoop(offlinePlayer);
  expect(protectedRequests).toEqual([]);
});

async function setOneSecondLoop(player: ReturnType<Page["getByTestId"]>) {
  const loopButton = player.locator('[data-control="loop"]');
  const stop = player.locator('[data-control="stop"]');
  if (await stop.isEnabled()) await stop.click();
  const play = player.locator('[data-control="play"]');
  await play.click();
  await expect(play).toHaveAttribute("data-playing", "true");
  await loopButton.click();
  await player.getByRole("button", { name: "Quick loop", exact: true }).click();
  await player.getByRole("button", { name: "Set A", exact: true }).click();
  await player.page().waitForTimeout(1_100);
  await player.getByRole("button", { name: "Set B", exact: true }).click();
  await expect(loopButton).toHaveAttribute("aria-pressed", "true");
}

async function verifyScoreFollowLayout(
  page: Page,
  player: ReturnType<Page["getByTestId"]>,
) {
  const cursor = player.locator('img[id^="cursorImg"]').first();
  const play = player.locator('[data-control="play"]');
  await player.getByText("Playback help", { exact: true }).click();
  await expect(player.locator("details input[type=range]")).toHaveCount(0);
  await expect(cursor).toBeHidden();
  await play.click();
  await expect(play).toHaveAttribute("data-playing", "true");
  await expect(cursor).toBeVisible();

  const measures = Number(await player.locator("[data-score-measures]").getAttribute("data-score-measures"));
  const viewports = [
    { fraction: 0.15, width: 320, height: 720 },
    { fraction: 0.35, width: 390, height: 844 },
    { fraction: 0.55, width: 768, height: 900 },
    { fraction: 0.75, width: 1280, height: 900 },
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(500);
    await jumpToBar(player, Math.max(1, Math.floor(measures * viewport.fraction)));
    await expect(cursor).toBeVisible({ timeout: 5_000 });
    await expect.poll(async () => {
      const bounds = await cursor.boundingBox();
      return bounds !== null && bounds.y >= 0 &&
        bounds.y + bounds.height <= viewport.height + 1;
    }, { message: `${viewport.width}px cursor follows the seek into view` }).toBe(true);
    const pageOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(pageOverflow).toBeLessThanOrEqual(1);
  }

  const mixerToggle = player.locator('[data-control="mixer-toggle"]');
  await mixerToggle.click();
  await expect(player.locator("[data-mixer-panel]")).toBeVisible();
  await jumpToBar(player, Math.max(1, Math.floor(measures * 0.3)));
  await page.waitForTimeout(150);
  await expect(cursor).toBeVisible();
  await mixerToggle.click();
  await expect(player.locator("[data-mixer-panel]")).toHaveCount(0);

  await play.click();
  await expect(play).toHaveAttribute("data-playing", "false");
  await expect(cursor).toBeVisible();
  await player.locator('[data-control="stop"]').click();
  await expect(cursor).toBeHidden();
}

async function jumpToBar(player: ReturnType<Page["getByTestId"]>, bar: number) {
  const loopButton = player.locator('[data-control="loop"]');
  if (!await player.getByRole("button", { name: "By bars", exact: true }).isVisible()) {
    await loopButton.click();
  }
  await player.getByRole("button", { name: "By bars", exact: true }).click();
  await player.getByLabel("From bar", { exact: true }).fill(String(bar));
  await player.getByLabel("To bar", { exact: true }).fill(String(bar));
  await player.getByRole("button", { name: "Set loop", exact: true }).click();
  await expect(loopButton).toHaveAttribute("aria-pressed", "true");
  await player.getByRole("button", { name: "Clear loop", exact: true }).click();
  await loopButton.click();
  await player.locator("[data-score-viewport]").scrollIntoViewIfNeeded();
}

async function setTempoPercent(
  player: ReturnType<Page["getByTestId"]>,
  percent: number,
) {
  const baseTempo = Number(
    await player.locator('[data-control="score-tempo"]').getAttribute("data-base-bpm"),
  );
  await player.locator('[data-control="tempo"]')
    .fill(String(Math.round(baseTempo * percent / 100)));
}

async function uploadMusicXml(
  page: Page,
  input: Readonly<{ filePath: string; title: string }>,
) {
  const section = page.getByRole("combobox", { name: "Section", exact: true });
  const uploadForm = section.locator("xpath=ancestor::form");
  await section.selectOption("musicxml");
  const scorePlayer = uploadForm.getByRole("checkbox", { name: "Score-following player", exact: true });
  const sheetMusic = uploadForm.getByRole("checkbox", { name: "Show as inline sheet music", exact: true });
  const playback = uploadForm.getByRole("checkbox", { name: "Enable generated playback", exact: true });
  await expect(scorePlayer).not.toBeChecked();
  await scorePlayer.check();
  await expect(sheetMusic).not.toBeChecked();
  await expect(playback).not.toBeChecked();
  await playback.check();
  await expect(scorePlayer).not.toBeChecked();
  await scorePlayer.check();
  await uploadForm.getByLabel("Name", { exact: true }).fill(input.title);
  await uploadForm.getByLabel("File", { exact: true }).setInputFiles(input.filePath);
  const uploadButton = uploadForm.getByRole("button", {
    name: /^(?:Upload|Uploading)/u,
  });
  await uploadButton.click();

  const moveButton = page.getByRole("button", {
    name: `Move: ${input.title}`,
    exact: true,
  });
  await expect(moveButton).toBeVisible({ timeout: 30_000 });
  const fileRow = moveButton.locator("..");
  await expect(fileRow.getByRole("checkbox", {
    name: "Score-following player", exact: true,
  })).toBeChecked();
  await expect(
    fileRow.getByText(/Playback ready(?: with limitations)?/u),
  ).toBeVisible();

  await fileRow.getByRole("checkbox", { name: "Enable generated playback", exact: true }).check();
  await expect(fileRow.getByRole("checkbox", { name: "Score-following player", exact: true })).not.toBeChecked();
  await Promise.all([
    page.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/admin/pieces/")),
    fileRow.locator('form[id^="musicxml-usage-"] button[type="submit"]').click(),
  ]);
  await expect(fileRow.locator('form[id^="musicxml-usage-"]')).toHaveAttribute("aria-busy", "false");
  await page.waitForLoadState("networkidle");
  await expect(fileRow.getByRole("checkbox", { name: "Enable generated playback", exact: true })).toBeChecked();
  await page.goto(adminFilesPath(true));
  await expect(fileRow.getByRole("checkbox", { name: "Score-following player", exact: true })).not.toBeChecked();
  await page.waitForLoadState("networkidle");
  const enabledPlayer = fileRow.getByRole("checkbox", { name: "Score-following player", exact: true });
  await enabledPlayer.check();
  await expect(enabledPlayer).toBeChecked();
  await expect(fileRow.getByRole("checkbox", { name: "Enable generated playback", exact: true })).not.toBeChecked();
  expect(await enabledPlayer.evaluate((input: HTMLInputElement) => new FormData(input.form!).has("is_musicxml_score_following"))).toBe(true);
  await Promise.all([
    page.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/admin/pieces/")),
    fileRow.locator('form[id^="musicxml-usage-"] button[type="submit"]').click(),
  ]);
  await expect(fileRow.locator('form[id^="musicxml-usage-"]')).toHaveAttribute("aria-busy", "false");
  await page.waitForLoadState("networkidle");
  await expect(fileRow.getByRole("checkbox", { name: "Show as inline sheet music", exact: true })).not.toBeChecked();
  await page.goto(adminFilesPath(true));
  await expect(fileRow.locator('form[id^="musicxml-usage-"]')).toHaveAttribute("aria-busy", "false");
  await page.waitForLoadState("networkidle");
  await expect(fileRow.getByRole("checkbox", { name: "Score-following player", exact: true })).toBeChecked();
}

async function mapUploadedVoiceAndAccompaniment(page: Page, title: string) {
  await page.goto(adminFilesPath(true));
  const row = page.getByRole("button", {
    name: `Move: ${title}`,
    exact: true,
  }).locator("..");
  const mappings = row.locator('select[aria-label^="Choirspace role for"]');
  await expect(mappings).toHaveCount(5);
  const voiceValue = await mappings.first()
    .locator('option[value^="voice:"]')
    .first()
    .getAttribute("value");
  expect(voiceValue).not.toBeNull();
  await mappings.first().selectOption(voiceValue!);
  await mappings.last().selectOption("accompaniment");
  const saveButton = row.getByRole("button", {
    name: /^(?:Save part mapping|Saving…?)$/u,
  });
  await saveButton.click();
  await expect(saveButton).toBeDisabled();
  await expect(saveButton).toBeEnabled({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");

  await page.goto(adminFilesPath(true));
  const persistedRow = page.getByRole("button", {
    name: `Move: ${title}`,
    exact: true,
  }).locator("..");
  const persistedMappings = persistedRow.locator(
    'select[aria-label^="Choirspace role for"]',
  );
  await expect(persistedMappings.first()).toHaveValue(voiceValue!);
  await expect(persistedMappings.last()).toHaveValue("accompaniment");
}

function adminFilesPath(cacheBuster = false) {
  const qa = cacheBuster ? `&qa=${Date.now()}` : "";
  return `${baseUrl}/o/${fixture.organizationId}/admin/pieces/musicxml-finale?tab=files${qa}#files`;
}

async function cleanupUploadedMusicXmlFixtures() {
  const fixtureModule = await import(
    "../scripts/offline-protected-media-fixture.mjs"
  );
  await fixtureModule.cleanupMusicXmlE2eUploads();
}

async function resetUploadedMusicXmlMapping() {
  const fixtureModule = await import(
    "../scripts/offline-protected-media-fixture.mjs"
  );
  await fixtureModule.resetMusicXmlE2eMappings();
}

async function signIn(
  page: Page,
  credentials: Readonly<{
    email: string;
    password: string;
    profileName: string;
  }>,
) {
  await page.goto(`${baseUrl}/login`);
  await waitForOfflineWorker(page);
  await page.getByLabel("Email").fill(credentials.email);
  await page.getByLabel("Password").fill(credentials.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(`/o/${fixture.organizationId}(?:/e/${fixture.ensembleId})?$`, "u"),
  );

  const language = page.getByRole("radio", { name: "English", exact: true });
  const setup = page.getByRole("heading", { name: "Set up this device" });
  if (await language.or(setup).isVisible()) {
    const firstSetup = await language.isVisible();
    if (firstSetup) {
      await language.check();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByLabel("How would you like to be displayed in Choirspace?")
        .fill(credentials.profileName);
      await page.getByRole("button", { name: "Continue", exact: true }).click();
    }
    await page.getByRole("checkbox", { name: "Save active pieces on this device" }).uncheck();
    await page.getByRole("button", { name: firstSetup ? "Continue" : "Done", exact: true }).click();
    if (firstSetup) {
      await page.getByRole("button", { name: "Continue in browser" }).click();
    }
  }
}
