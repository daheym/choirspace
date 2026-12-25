import { testLogin } from "./fixture-logins";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import messages from "../messages/en.json";

const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (![baseUrl, supabaseUrl].every((url) => ["127.0.0.1", "localhost"].includes(new URL(url).hostname))) {
  throw new Error("private_rehearsal_notes_requires_local_services");
}
const organizationId = "00000000-0000-0000-0000-000000000001";
const ensembleId = "91000000-0000-4000-8000-000000000003";
const owner = { email: "offline-media-owner@example.invalid", password: testLogin("owner") };
const member = { email: "offline-media-e2e@example.invalid", password: testLogin("member") };
const client = () => createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function signIn(page: Page, credentials: typeof owner) {
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("Email", { exact: true }).fill(credentials.email);
  await page.getByLabel("Password", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/u);
}

test("leadership notes persist through both editors and stay absent from member reads", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const admin = client();
  const singer = client();
  const rehearsalId = randomUUID();
  const adminPath = `${baseUrl}/o/${organizationId}/e/${ensembleId}/admin/rehearsals/${rehearsalId}`;
  const memberPath = `${baseUrl}/o/${organizationId}/e/${ensembleId}/rehearsals/${rehearsalId}`;
  expect((await admin.auth.signInWithPassword(owner)).error).toBeNull();
  expect((await singer.auth.signInWithPassword(member)).error).toBeNull();
  const memberContext = await browser.newContext();
  try {
    expect((await admin.from("rehearsals").insert({
      id: rehearsalId, ensemble_id: ensembleId,
      starts_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
      ends_at: new Date(Date.now() - 3600_000).toISOString(), type: "regular",
    })).error).toBeNull();
    await signIn(page, owner);
    await page.goto(`${adminPath}/archive-notes`);
    const privateField = page.getByRole("textbox", { name: messages.rehearsalPrivateNotes.title, exact: true });
    await privateField.fill("Private leadership observation");
    await page.locator('textarea[name="archive_summary"]').fill("Shared rehearsal recap");
    await page.getByRole("button", { name: "Save archive notes", exact: true }).click();
    await expect.poll(async () => (await admin.from("rehearsal_private_notes").select("notes").eq("rehearsal_id", rehearsalId).single()).data?.notes)
      .toBe("Private leadership observation");
    await expect(page.getByRole("button", { name: "Save archive notes", exact: true })).toBeEnabled();
    await page.reload();
    await expect(privateField).toHaveValue("Private leadership observation");
    await page.goto(adminPath);
    await expect(page.locator("[data-private-rehearsal-notes]")).toContainText("Private leadership observation");
    // Admins can also read the private field directly in the individual archive
    // detail, without opening an editor or coming from an admin route.
    await page.goto(memberPath);
    await expect(page.locator("[data-private-rehearsal-notes]")).toContainText("Private leadership observation");
    await page.goto(`${adminPath}/wrap-up`);
    await expect(privateField).toHaveValue("Private leadership observation");
    await privateField.fill("Revised leadership observation");
    for (let step = 0; step < 4; step++) {
      await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.continue, exact: true }).click();
    }
    await expect(page.locator("[data-private-rehearsal-notes]")).toContainText("Revised leadership observation");
    await page.getByRole("button", { name: messages.rehearsalWrapUp.actions.publish, exact: true }).click();
    await expect.poll(async () => (await admin.from("rehearsal_private_notes").select("notes").eq("rehearsal_id", rehearsalId).single()).data?.notes)
      .toBe("Revised leadership observation");
    await expect(page).toHaveURL(`${memberPath}?from=wrap-up`);
    await expect(page.locator("[data-private-rehearsal-notes]")).toContainText("Revised leadership observation");
    await page.goto(`${adminPath}/archive-notes`);
    await expect(privateField).toHaveValue("Revised leadership observation");

    const privateRead = await singer.from("rehearsal_private_notes").select("*").eq("rehearsal_id", rehearsalId);
    expect(privateRead.error).toBeNull();
    expect(privateRead.data).toEqual([]);
    const publicRead = await singer.from("rehearsals").select("*").eq("id", rehearsalId).single();
    expect(publicRead.error).toBeNull();
    expect(JSON.stringify(publicRead.data)).not.toContain("leadership observation");
    const memberPage = await memberContext.newPage();
    await signIn(memberPage, member);
    await memberPage.goto(`${memberPath}?from=admin-rehearsal`);
    await expect(memberPage.getByText("Shared rehearsal recap", { exact: true }).first()).toBeVisible();
    await expect(memberPage.locator("[data-private-rehearsal-notes]")).toHaveCount(0);
    expect(await memberPage.content()).not.toContain("leadership observation");
  } finally {
    await memberContext.close();
    expect((await admin.from("rehearsals").delete().eq("id", rehearsalId)).error).toBeNull();
    await admin.auth.signOut({ scope: "local" });
    await singer.auth.signOut({ scope: "local" });
  }
});
