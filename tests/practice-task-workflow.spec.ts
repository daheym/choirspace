import { testLogin } from "./fixture-logins";
import { disposableDatabase } from "./disposable-database";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import messages from "../messages/en.json";

const base = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const api = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (![base, api].every(url => ["127.0.0.1", "localhost"].includes(new URL(url).hostname))) throw new Error("Local services required");
const org = "00000000-0000-0000-0000-000000000001";
const ensemble = "91000000-0000-4000-8000-000000000003";
const piece = "91000000-0000-4000-8000-000000000006";
const mixer = "93000000-0000-4000-8000-000000000001";
const root = `${base}/o/${org}/e/${ensemble}`;
const owner = { email: "offline-media-owner@example.invalid", password: testLogin("owner") };
const singer = { email: "offline-media-e2e@example.invalid", password: testLogin("member") };
const client = () => createClient(api, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
async function login(page: Page, credentials = owner) {
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
  await page.goto(`${base}/login`);
  await page.getByLabel("Email", { exact: true }).fill(credentials.email);
  await page.getByLabel("Password", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/u);
}

test("one editor saves an ordinary task, an internal mixer range, and a reusable passage", async ({ page, browser }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  const admin = client();
  expect((await admin.auth.signInWithPassword(owner)).error).toBeNull();
  const title = `Unified task ${randomUUID()}`;
  const previousLocale = (await admin.auth.getUser()).data.user!.user_metadata.locale ?? "en";
  const previousStatus = (await admin.from("pieces").select("status").eq("id", piece).single()).data!.status;
  expect((await admin.from("pieces").update({ status: "in_progress" }).eq("id", piece)).error).toBeNull();
  let assignmentId: string | undefined;
  let passageId: string | undefined;
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await login(page);
    await page.goto(`${root}/admin/practice/new`);
    await page.locator('input[name="title"]').fill(title);
    await page.getByRole("button", { name: messages.admin.savePracticeAssignment, exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/practice\/assignments\/[0-9a-f-]+/u);
    assignmentId = new URL(page.url()).pathname.split("/").at(-1)!;
    await expect(page.locator('input[name="id"]').last()).toHaveValue(assignmentId);
    let row = (await admin.from("practice_assignments").select("*").eq("id", assignmentId).single()).data;
    expect(row?.piece_id).toBeNull();
    expect(row?.practice_section_id).toBeNull();

    await page.locator('select[name="piece_id"]').selectOption(piece);
    await page.getByRole("combobox", { name: messages.practiceTask.rangeMode, exact: true }).selectOption("new");
    await page.getByRole("spinbutton", { name: messages.practiceTask.startMeasure, exact: true }).fill("1");
    await page.getByRole("spinbutton", { name: messages.practiceTask.endMeasure, exact: true }).fill("2");
    await page.getByRole("combobox", { name: messages.practiceTask.playback, exact: true }).selectOption(`set:${mixer}`);
    await expect(page.getByText(/Preview:/u).first()).toBeVisible();
    await page.getByRole("button", { name: messages.admin.savePracticeAssignment, exact: true }).click();
    await expect.poll(async () => (await admin.from("practice_assignments").select("practice_section_id").eq("id", assignmentId!).single()).data?.practice_section_id).toBeTruthy();
    row = (await admin.from("practice_assignments").select("*").eq("id", assignmentId).single()).data;
    passageId = row!.practice_section_id;
    expect((await admin.from("practice_sections").select("is_standalone, playback_set_id").eq("id", passageId!).single()).data)
      .toMatchObject({ is_standalone: false, playback_set_id: mixer });
    await page.reload();
    await expect(page.getByRole("spinbutton", { name: messages.practiceTask.startMeasure, exact: true })).toHaveValue("1");
    await expect(page.getByRole("combobox", { name: messages.practiceTask.playback, exact: true })).toHaveValue(`set:${mixer}`);

    const memberPage = await memberContext.newPage();
    await login(memberPage, singer);
    await memberPage.goto(`${root}/pieces/offline-protected-media-fixture?assignment=${assignmentId}`);
    await expect(memberPage.locator(`#assignment-${assignmentId}`)).toContainText(title);
    await expect(memberPage.locator(`#passage-${passageId}`)).toHaveCount(0);
    await expect(memberPage.locator('#voice-mixer [data-control="loop"]')).toHaveAttribute("aria-pressed", "true");
    await memberPage.goto(`${root}/practice/difficult-passages`);
    await expect(memberPage.getByText(title, { exact: true })).toHaveCount(0);

    await page.getByLabel(messages.practiceTask.publishPassage, { exact: true }).check();
    await page.getByRole("button", { name: messages.admin.savePracticeAssignment, exact: true }).click();
    await expect.poll(async () => (await admin.from("practice_sections").select("is_standalone").eq("id", passageId!).single()).data?.is_standalone).toBe(true);
    await expect(page.getByRole("button", { name: messages.admin.savePracticeAssignment, exact: true })).toBeEnabled();
    await expect(page.getByRole("checkbox", { name: messages.practiceTask.publishPassage, exact: true })).toBeChecked();
    await memberPage.reload();
    await expect(memberPage.getByText(title, { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/practice-task-mobile.png", fullPage: true });
    expect((await admin.auth.updateUser({ data: { locale: "de" } })).error).toBeNull();
    await page.reload();
    await expect(page.getByRole("spinbutton", { name: "Erster Takt", exact: true })).toHaveValue("1");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/practice-task-mobile-de.png", fullPage: true });
  } finally {
    await memberContext.close();
    if (assignmentId) expect((await admin.from("practice_assignments").delete().eq("id", assignmentId)).error).toBeNull();
    if (passageId) expect((await admin.from("practice_sections").delete().eq("id", passageId)).error).toBeNull();
    expect((await admin.auth.updateUser({ data: { locale: previousLocale } })).error).toBeNull();
    expect((await admin.from("pieces").update({ status: previousStatus }).eq("id", piece)).error).toBeNull();
    await admin.auth.signOut();
  }
});

test("traditional set opens its recording loop directly without exposing the supporting passage", async ({ page, browser }) => {
  const admin = client();
  expect((await admin.auth.signInWithPassword(owner)).error).toBeNull();
  const setId = randomUUID(), mapId = randomUUID();
  const memberContext = await browser.newContext();
  const { container } = disposableDatabase();
  const sql = (input: string) => execFileSync("docker", ["exec", "-i", container, "psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres"], { input, encoding: "utf8", windowsHide: true });
  const fileId = "92000000-0000-4000-8000-000000000002";
  const existingMap = (await admin.from("measure_time_maps").select("id").eq("audio_file_id", fileId).eq("is_active", true).maybeSingle()).data?.id;
  const effectiveMap = existingMap ?? mapId;
  let assignmentId: string | undefined;
  let sectionId: string | undefined;
  try {
    if (!existingMap) sql(`begin;
      insert into public.measure_time_maps(id,piece_id,audio_file_id) values ('${mapId}','${piece}','${fileId}');
      insert into public.measure_time_map_entries(map_id,play_index,internal_measure,occurrence,start_seconds,end_seconds,duration_seconds)
      values ('${mapId}',1,1,1,0,1,1),('${mapId}',2,2,1,1,2,1); commit;`);
    // Arrange playback metadata for an existing finalized fixture recording.
    sql(`begin;
      insert into public.playback_sets(id,piece_id,ensemble_id,mode,name,measure_map_id,idempotency_key,import_fingerprint)
      values ('${setId}','${piece}','${ensemble}','traditional','Task traditional set','${effectiveMap}',gen_random_uuid(),repeat('b',64));
      insert into public.playback_tracks(piece_id,ensemble_id,playback_set_id,piece_file_id,role,voice_group_id,duration_seconds,original_filename)
      values ('${piece}','${ensemble}','${setId}','${fileId}','voice','91000000-0000-4000-8000-000000000005',2,'traditional.wav'); commit;`);
    const saved = await admin.rpc("save_practice_task", { target_ensemble_id: ensemble,
      target_task: { title: "Traditional set task", pieceId: piece, audienceScope: "all", voiceGroupIds: [], rangeMode: "new",
        range: { startMeasure: 1, endMeasure: 2, playbackSetId: setId, publishPassage: false } } });
    expect(saved.error).toBeNull();
    assignmentId = saved.data;
    await login(page);
    await page.goto(`${root}/admin/practice/assignments/${assignmentId}`);
    await expect(page.getByRole("combobox", { name: messages.practiceTask.playback, exact: true })).toHaveValue(`set:${setId}`);
    const memberPage = await memberContext.newPage();
    await login(memberPage, singer);
    await memberPage.goto(`${root}/pieces/offline-protected-media-fixture?assignment=${assignmentId}`);
    await expect(memberPage.locator('#playbacks [data-control="loop"][aria-pressed="true"]')).toHaveCount(1);
    await expect(memberPage.locator('#voice-mixer [data-control="loop"]')).toHaveAttribute("aria-pressed", "false");
    const section = (await admin.from("practice_assignments").select("practice_section_id").eq("id", assignmentId!).single()).data!.practice_section_id;
    sectionId = section;
    await expect(memberPage.locator(`#passage-${section}`)).toHaveCount(0);
    await expect(memberPage.locator(`#assignment-${assignmentId}`).getByRole("link")).toHaveAttribute("href", /#traditional-recordings$/u);
    await memberPage.getByRole("link", { name: messages.pieces.allVoices, exact: true }).click();
    expect(new URL(memberPage.url()).searchParams.get("assignment")).toBe(assignmentId);
    await expect(memberPage).toHaveURL(/playbacks=all/u);
    await expect(memberPage.locator('#playbacks [data-control="loop"][aria-pressed="true"]')).toHaveCount(1);
    expect((await admin.from("practice_sections").update({ is_standalone: true }).eq("id", section)).error).toBeNull();
    await memberPage.goto(`${root}/pieces/offline-protected-media-fixture`);
    const passageLink = memberPage.locator(`#passage-${section}`).getByRole("link");
    await expect(passageLink).toHaveAttribute("href", /[?]passage=.*#traditional-recordings$/u);
    await passageLink.click();
    await expect(memberPage).toHaveURL(new RegExp(`passage=${section}`));
    await expect(memberPage.locator('#playbacks [data-control="loop"][aria-pressed="true"]')).toHaveCount(1);
  } finally {
    await memberContext.close();
    if (assignmentId) await admin.from("practice_assignments").delete().eq("id", assignmentId);
    if (sectionId) await admin.from("practice_sections").delete().eq("id", sectionId);
    sql(`delete from public.playback_sets where id='${setId}';${!existingMap ? `delete from public.measure_time_maps where id='${mapId}';` : ""}`);
    await admin.auth.signOut();
  }
});

test("rehearsal wrap-up preserves multiple voice groups and inline ranges when reopened", async ({ page }) => {
  test.setTimeout(120_000);
  const admin = client();
  expect((await admin.auth.signInWithPassword(owner)).error).toBeNull();
  const rehearsalId = randomUUID();
  let extraGroupId: string | undefined;
  const existingGroupId = "91000000-0000-4000-8000-000000000005";
  const existingGroupName = (await admin.from("voice_groups").select("name").eq("id", existingGroupId).single()).data!.name;
  const path = `${root}/admin/rehearsals/${rehearsalId}/wrap-up`;
  try {
    const createdGroup = await admin.rpc("create_ensemble_voice_group", {
      target_ensemble_id: ensemble,
      target_name: "Wrap-up extra voices", target_short_name: "WE",
    });
    expect(createdGroup.error).toBeNull();
    extraGroupId = createdGroup.data!;
    expect((await admin.from("rehearsals").insert({ id: rehearsalId, ensemble_id: ensemble,
      starts_at: new Date(Date.now() - 3 * 3600_000).toISOString(), ends_at: new Date(Date.now() - 3600_000).toISOString(), type: "regular" })).error).toBeNull();
    expect((await admin.from("rehearsal_pieces").insert([{ rehearsal_id: rehearsalId, piece_id: piece, planned: true, actually_rehearsed: true }, { rehearsal_id: rehearsalId, piece_id: "91000000-0000-4000-8000-000000000011", planned: true, actually_rehearsed: true }])).error).toBeNull();
    await login(page);
    await page.goto(path);
    await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.continue, exact: true }).click();
    await page.getByRole("button", { name: messages.rehearsalWrapUp.assignments.add, exact: true }).click();
    await page.getByRole("textbox", { name: messages.rehearsalWrapUp.fields.instruction, exact: true }).fill("Wrap-up range task");
    const audience = page.getByRole("group", { name: messages.rehearsalWrapUp.fields.target, exact: true });
    await audience.getByRole("radio", { name: messages.voiceGroups.audience.selected, exact: true }).check();
    await audience.getByRole("checkbox", { name: existingGroupName, exact: true }).check();
    await audience.getByRole("checkbox", { name: "Wrap-up extra voices", exact: true }).check();
    await page.getByRole("combobox", { name: messages.practiceTask.rangeMode, exact: true }).selectOption("new");
    await page.getByRole("spinbutton", { name: messages.practiceTask.startMeasure, exact: true }).fill("1");
    await page.getByRole("spinbutton", { name: messages.practiceTask.endMeasure, exact: true }).fill("2");
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.continue, exact: true }).click();
    await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.publish, exact: true }).click();
    await expect(page).toHaveURL(/\?from=wrap-up/u);
    const assignments = await admin.from("practice_assignments").select("id, practice_section_id, audience_scope").eq("source_rehearsal_id", rehearsalId);
    expect(assignments.data).toHaveLength(1);
    expect(assignments.data![0].practice_section_id).toBeTruthy();
    expect(assignments.data![0].audience_scope).toBe("selected");
    const assignmentId = assignments.data![0].id;
    const savedGroups = async () => (await admin.from("practice_assignment_voice_groups").select("voice_group_id")
      .eq("practice_assignment_id", assignmentId)).data!.map(group => group.voice_group_id).sort();
    expect(await savedGroups()).toEqual([existingGroupId, extraGroupId].sort());
    await page.goto(path);
    await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.continue, exact: true }).click();
    await expect(page.getByRole("spinbutton", { name: messages.practiceTask.startMeasure, exact: true })).toHaveValue("1");
    await expect(audience.getByRole("checkbox", { name: existingGroupName, exact: true })).toBeChecked();
    await expect(audience.getByRole("checkbox", { name: "Wrap-up extra voices", exact: true })).toBeChecked();
    await audience.getByRole("checkbox", { name: "Wrap-up extra voices", exact: true }).uncheck();
    await page.getByRole("combobox", { name: messages.rehearsalWrapUp.fields.piece, exact: true }).selectOption("91000000-0000-4000-8000-000000000011");
    await expect(page.getByRole("combobox", { name: messages.practiceTask.rangeMode, exact: true })).toHaveValue("none");
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.continue, exact: true }).click();
    await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.publish, exact: true }).click();
    await expect(page).toHaveURL(/\?from=wrap-up/u);
    expect((await admin.from("practice_assignments").select("piece_id, practice_section_id").eq("source_rehearsal_id", rehearsalId).single()).data)
      .toMatchObject({ piece_id: "91000000-0000-4000-8000-000000000011", practice_section_id: null });
    expect(await savedGroups()).toEqual([existingGroupId]);
    await page.goto(path);
    await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.continue, exact: true }).click();
    await expect(audience.getByRole("checkbox", { name: existingGroupName, exact: true })).toBeChecked();
    await expect(audience.getByRole("checkbox", { name: "Wrap-up extra voices", exact: true })).not.toBeChecked();
    await audience.getByRole("radio", { name: messages.voiceGroups.audience.all, exact: true }).check();
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.continue, exact: true }).click();
    await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.publish, exact: true }).click();
    await expect(page).toHaveURL(/\?from=wrap-up/u);
    expect(await savedGroups()).toEqual([]);
    expect((await admin.from("practice_assignments").select("audience_scope").eq("id", assignmentId).single()).data?.audience_scope).toBe("all");
  } finally {
    await admin.from("practice_assignments").delete().eq("source_rehearsal_id", rehearsalId);
    await admin.from("rehearsals").delete().eq("id", rehearsalId);
    if (extraGroupId) expect((await admin.rpc("delete_ensemble_voice_group", {
      target_ensemble_id: ensemble, target_voice_group_id: extraGroupId,
    })).error).toBeNull();
    await admin.auth.signOut();
  }
});
