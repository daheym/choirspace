import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { testLogin } from "./fixture-logins";
import { expect, test, type Page } from "@playwright/test";
import { parseMeasureMapCsv } from "../lib/measure-maps";
import { extractYouTubeVideoId } from "../lib/youtube";
import { disposableDatabase } from "./disposable-database";

const base = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
if (!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/u.test(base)) {
  throw new Error("Choirspace browser tests require a local app");
}
const root = "/o/00000000-0000-0000-0000-000000000001";
const foreign = "/o/b2000000-0000-4000-8000-000000000002";

async function login(page: Page, owner = false) {
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
  await page.goto(`${base}/login`);
  await expect(page.getByRole("heading", { name: "Welcome to Choirspace" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(owner ? "offline-media-owner@example.invalid" : "offline-media-e2e@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill(owner ? testLogin("owner") : testLogin("member"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // An owner can see several ensembles on a populated replay. The member
  // has one assignment and must land on its home page directly.
  const ensembleHome = `${base}${root}/e/91000000-0000-4000-8000-000000000003`;
  await expect(page).toHaveURL(
    (url) => url.href === ensembleHome || (owner && url.href === base + root),
    { timeout: 20_000 },
  );
  await expect(page.getByLabel("Password", { exact: true })).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
}

test("the public choir link preserves deep links and registration requires an invitation", async ({ page }) => {
  const redirect = await page.request.get(`${base}/app/calendar?view=month`, { maxRedirects: 0 });
  expect(redirect.status()).toBe(307);
  const target = new URL(redirect.headers().location, base);
  expect(target.pathname + target.search).toBe(`${root}/calendar?view=month`);
  for (const path of [foreign, `${foreign}/register`, `/api${foreign}/pwa/offline-data`]) {
    expect((await page.request.get(base + path, { maxRedirects: 0 })).status()).toBe(404);
  }
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: base }]);
  for (const path of ["/licenses/SOURCES.txt", "/licenses/DEPENDENCIES.txt", "/alphatab/MusicXmlImporter.ts.txt"]) {
    const result = await page.request.get(base + path, { maxRedirects: 0 });
    expect(result.status()).toBe(200);
    if (path.endsWith("MusicXmlImporter.ts.txt")) {
      const source = await result.text();
      expect(source).toContain("https://mozilla.org/MPL/2.0/");
      expect(source).toContain("class MusicXmlImporter");
    } else {
      expect(await result.text()).toMatch(/Mozilla Public License|MPL-2\.0/u);
    }
  }
  for (const path of ["/register", "/app/register"]) {
    await page.goto(base + path);
    await expect(page.getByText("Registration is only available through an invitation", { exact: false })).toBeVisible();
    await expect(page.locator("form")).toHaveCount(0);
  }
});

test("a signed-out German member follows a Choirspace link through sign-in", async ({ page }) => {
  await page.context().addCookies([{ name: "choirspace-locale", value: "de", url: base }]);
  await page.goto(`${base}/app/profile?from=bookmark`);
  await expect(page.getByRole("heading", { name: "Willkommen bei Choirspace" })).toBeVisible();
  await expect(page.locator('input[name="next"]')).toHaveValue(`${root}/profile?from=bookmark`);
  await page.getByLabel("E-Mail", { exact: true }).fill("offline-media-e2e@example.invalid");
  await page.getByLabel("Passwort", { exact: true }).fill(testLogin("member"));
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await expect(page).toHaveURL(`${base}${root}/profile?from=bookmark`, { timeout: 20_000 });
  await expect(page.locator('input[name="display_name"]')).toHaveValue("Member A1");
});

test("members reach their ensemble and retained links without a choir picker", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto(`${base}/app/profile`);
  await expect(page).toHaveURL(`${base}${root}/profile`);
  await expect(page.locator('input[name="display_name"]')).toHaveValue("Member A1");
  await expect(page.locator("main").getByText("Member", { exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("organizationSelection.");
  expect((await page.request.get(`${base}/api${foreign}/pwa/offline-data`)).status()).toBe(404);
  await page.goto(`${base}${root}/e/91000000-0000-4000-8000-000000000003/settings`);
  await expect(page.getByRole("heading", { name: "My participation" })).toHaveCount(0);
  await expect(page.locator("select[name=voice_group_id]")).toHaveCount(0);
  await page.goto(`${base}${root}/owner/settings`);
  await expect(page.locator('input[name="organization_name"]')).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Application error");
});

test("owner can use choir settings and member management without platform controls", async ({ page }) => {
  await login(page, true);
  await page.goto(`${base}/app/owner/settings`);
  await expect(page.locator('input[name="organization_name"]')).toHaveValue("Choirspace");
  await expect(page.locator('a[href*="/billing"],a[href*="/platform"],a[href*="/plans"]')).toHaveCount(0);
  await page.goto(`${base}/app/admin/members?status=active`);
  await expect(page.getByRole("heading", { name: "Member A2", exact: true })).toBeVisible();
  for (const path of ["/platform-admin", `${root}/owner/billing`, `${root}/owner/plan`, `${root}/owner/limits`]) {
    const response = await page.request.get(base + path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
  }
});

test("the owner can save the choir short name and read it back from settings", async ({ page }) => {
  disposableDatabase();
  await login(page, true);
  await page.goto(`${base}/app/owner/settings`);
  const shortName = page.locator('input[name="organization_short_name"]');
  const original = await shortName.inputValue();
  const updated = original === "EC" ? "ECC" : "EC";
  async function save(value: string) {
    await expect(shortName).toBeDisabled();
    await page.getByRole("switch", { name: "Enable page controls" }).click();
    const dialog = page.getByRole("dialog");
    // The browser queues the close event. Model a keyboard user who has
    // already moved into the newly enabled field before the app handles it.
    await dialog.evaluate((element) => {
      element.addEventListener("close", () => {
        document.querySelector<HTMLInputElement>('input[name="organization_short_name"]')?.focus();
      }, { capture: true, once: true });
    });
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(shortName).toBeFocused();
    await shortName.fill(value);
    await expect(shortName).toHaveValue(value);
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByText("Choir settings updated.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(shortName).toHaveValue(value);
  }
  await save(updated);
  await save(original);
});

test("owners can join, sing in a voice group and leave without changing choir authority", async ({ page }) => {
  disposableDatabase();
  await login(page, true);
  await page.goto(`${base}${root}/e/91000000-0000-4000-8000-000000000003/settings`);
  const group = page.getByRole("combobox", { name: "My voice group", exact: true });
  const join = page.getByRole("button", { name: "Join ensemble", exact: true });
  const leave = page.getByRole("button", { name: "Leave ensemble", exact: true });
  const saved = page.getByText("Your participation was saved.", { exact: true });

  await expect(join).toBeVisible();
  await group.selectOption({ label: "Sopran II" });
  await join.click();
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(group).toHaveValue("91000000-0000-4000-8000-000000000005");
  const dialog = page.getByRole("dialog", { name: "Leave ensemble" });
  await leave.click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(leave).toBeFocused();
  await page.reload();
  await expect(leave).toBeVisible();
  await expect(group).toHaveValue("91000000-0000-4000-8000-000000000005");
  await group.selectOption("");
  await page.getByRole("button", { name: "Save my voice group", exact: true }).click();
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(group).toHaveValue("");
  await leave.click();
  await dialog.getByRole("button", { name: "Leave ensemble", exact: true }).click();
  await expect(page.getByText("You have left the ensemble.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(join).toBeVisible();
  await page.goto(`${base}/app/owner/settings`);
  await expect(page.locator('input[name="organization_name"]')).toHaveValue("Choirspace");
});

test("the owner can export an importable measure map from a local recording", async ({ page }) => {
  await login(page, true);
  await page.goto(`${base}/app/admin/downloads`);
  await page.getByText("Create a measure map", { exact: true }).click();
  await page.getByLabel("Audio file", { exact: true }).setInputFiles("scripts/fixtures/voice-mixer-440hz.mp3");
  const mark = page.getByRole("button", { name: "Mark bar", exact: true });
  const next = page.getByRole("spinbutton", { name: "Next bar" });
  const audio = page.locator("main audio");
  const save = page.getByRole("button", { name: "Download CSV", exact: true });
  await expect(save).toBeDisabled();
  await mark.click();
  await mark.click();
  await expect(page.locator("main").getByRole("alert")).toContainText("after the previous mark");
  await expect(next).toHaveValue("2");
  await audio.evaluate((el: HTMLAudioElement) => { el.currentTime = 3; });
  await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.seeking)).toBe(false);
  await mark.click();
  await expect(next).toHaveValue("3");
  await page.getByRole("button", { name: "Undo last mark" }).click();
  await expect(next).toHaveValue("2");
  await mark.click();
  const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
  expect(download.suggestedFilename()).toBe("measure-map.csv");
  const map = parseMeasureMapCsv(await readFile(await download.path(), "utf8"));
  expect(map.errors).toEqual([]);
  expect(map.entries.map((entry) => entry.startSeconds)).toEqual([0, 3]);
  expect(map.entries.at(-1)?.endSeconds).toBeCloseTo(12, 0);
});

test.describe("optional third-party video", () => {
  // The mock must intercept every request, including the frame navigation.
  test.use({ serviceWorkers: "block" });

  test("a learning video makes no third-party request before a member loads it", async ({ context, page }) => {
    for (const address of ["https://youtu.be/TEST_VIDEO1", "https://music.youtube.com/watch?v=TEST_VIDEO1",
      "https://www.youtube-nocookie.com/embed/TEST_VIDEO1"]) {
      expect(extractYouTubeVideoId(address)).toBe("TEST_VIDEO1");
    }
    for (const address of ["https://youtube.com.example.org/watch?v=example", "https://example-youtu.be/example",
      "https://youtu.be.example.org/example", "ftp://youtube.com/watch?v=example"]) {
      expect(extractYouTubeVideoId(address)).toBeNull();
    }
    const { container } = disposableDatabase();
    const sql = (input: string) => execFileSync("docker", [
      "exec", "-i", container, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1",
      "-U", "supabase_admin", "-d", "postgres",
    ], { input, windowsHide: true });
    const id = randomUUID();
    const slug = `video-${id}`;
    const external: string[] = [];
    const embed = "https://www.youtube-nocookie.com/embed/TEST_VIDEO1?start=42";
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (["127.0.0.1", "localhost"].includes(url.hostname)) return route.continue();
      external.push(url.origin + url.pathname);
      if (url.href === embed) return route.fulfill({ contentType: "text/html", body: "<p>Local video mock</p>" });
      return route.abort();
    });
    sql(`insert into public.learning_resources (id,title,slug,category,resource_type,external_url,youtube_video_id)
        values ('${id}', 'Example exercise', '${slug}', 'rhythm', 'youtube',
          'https://www.youtube.com/watch?v=TEST_VIDEO1&t=42s','TEST_VIDEO1');`);
    try {
      await login(page);
      await page.goto(`${base}${root}/learning/${slug}`);
      const load = page.getByRole("button", { name: "Load YouTube video “Example exercise”" });
      await expect(load).toBeVisible();
      await expect(page.getByText("Loading this video shares", { exact: false })).toBeVisible();
      await expect(page.locator("iframe")).toHaveCount(0);
      expect(external).toEqual([]);
      await load.click();
      await expect(page.frameLocator("iframe").getByText("Local video mock")).toBeVisible();
      await expect(page.locator("iframe")).toHaveAttribute("src", embed);
      expect(external).toEqual([embed.split("?")[0]]);
      await page.reload();
      await expect(load).toBeVisible();
      await expect(page.locator("iframe")).toHaveCount(0);
      expect(external).toHaveLength(1);
    } finally {
      sql(`delete from public.learning_resources where id='${id}'`);
    }
  });
});
