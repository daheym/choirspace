import { testLogin } from "./fixture-logins";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const fixture = Object.freeze({
  annotationId: "97000000-0000-4000-8000-000000000001",
  concertId: "95000000-0000-4000-8000-000000000001",
  email: "offline-media-e2e@example.invalid",
  ensembleId: "91000000-0000-4000-8000-000000000003",
  musicXmlFileId: "92000000-0000-4000-8000-000000000006",
  organizationId: "00000000-0000-0000-0000-000000000001",
  password: testLogin("member"),
  pdfFileId: "92000000-0000-4000-8000-000000000001",
  pieceId: "91000000-0000-4000-8000-000000000006",
});
const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const concertPath = `/o/${fixture.organizationId}/concerts/${fixture.concertId}`;
const modePath = `${concertPath}/mode`;

test("mixed PDF/MusicXML program, break, annotations, and cold offline mode", async ({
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

  await signIn(page);
  await createCanonicalAnnotation(page);
  await page.goto(`${baseUrl}${concertPath}`);
  await expect(page.getByRole("heading", { level: 1, name: "Mixed Format Concert" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Concert mode" })).toBeVisible();
  const program = page.locator("ol").filter({ hasText: "Intermission" });
  await expect(program).toContainText("Offline Protected Media Fixture");
  await expect(program).toContainText("MusicXML Finale");
  await expect(program.getByText("Encore", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Concert mode" }).click();
  await expect(page).toHaveURL(new RegExp(`${modePath}$`, "u"));
  await expect(page.getByRole("heading", {
    level: 1,
    name: "Offline Protected Media Fixture",
  })).toBeVisible();
  await expect(page.locator(`[data-annotation-id="${fixture.annotationId}"]`)).toHaveCount(1);
  const scoreNavigation = page.getByRole("navigation", {
    name: "Score page navigation",
  });
  await expect(scoreNavigation).toBeVisible();
  await expect(page.getByText("1 / 1", { exact: true })).toBeVisible();
  await expect(scoreNavigation.getByRole("button", { name: "Next item" }))
    .toHaveText("Next item");

  await page.getByRole("button", { name: /Next item/u }).click();
  await expectMusicXml(page);
  await page.getByRole("button", { name: "Next item" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Intermission" })).toBeVisible();
  await page.getByRole("button", { name: "Next item" }).last().click();
  await expect(page.getByRole("heading", {
    level: 1,
    name: "Offline Protected Media Fixture",
  })).toBeVisible();
  await page.getByRole("button", { name: /Next item/u }).click();
  await expectMusicXml(page);

  await page.getByRole("button", { name: "Program" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Program" })).toBeVisible();
  await page.getByRole("button", { name: /Offline Protected Media Fixture/u }).first().click();
  await expect(page.getByRole("heading", {
    level: 1,
    name: "Offline Protected Media Fixture",
  })).toBeVisible();

  await page.getByRole("button", { name: "Offline" }).click();
  await expect(page.getByText("4", { exact: true })).toBeVisible();
  await expect(page.getByText("2", { exact: true })).toBeVisible();
  await expect(page.getByText("Approximate download size")).toBeVisible();
  await page.getByRole("button", { name: "Prepare for offline" }).last().click();
  await expect(page.getByText("The complete program and every selected score are stored on this device.")).toBeVisible();
  const fetchedScores = new Set(
    protectedRequests
      .filter((url) => url.startsWith(`${baseUrl}/api/`) && url.includes("/offline-assets/"))
      .map((url) => new URL(url).pathname.split("/").at(-1)),
  );
  expect([...fetchedScores]).toEqual(
    expect.arrayContaining([fixture.pdfFileId, fixture.musicXmlFileId]),
  );

  const offlineStart = protectedRequests.length;
  const offlinePage = await coldStartOffline(context, page);
  await expect(offlinePage.getByRole("heading", {
    level: 1,
    name: "Offline Protected Media Fixture",
  })).toBeVisible();
  await expect(offlinePage.locator(`[data-annotation-id="${fixture.annotationId}"]`)).toHaveCount(1);
  await offlinePage.getByRole("button", { name: /Next item/u }).click();
  await expectMusicXml(offlinePage);
  await offlinePage.getByRole("button", { name: "Next item" }).click();
  await expect(offlinePage.getByRole("heading", { level: 2, name: "Intermission" })).toBeVisible();
  await offlinePage.getByRole("button", { name: "Next item" }).last().click();
  await expect(offlinePage.getByRole("heading", {
    level: 1,
    name: "Offline Protected Media Fixture",
  })).toBeVisible();
  await expect(offlinePage.getByText("1 / 1", { exact: true })).toBeVisible();
  await expect(offlinePage.locator("header").getByText("Encore", { exact: true })).toBeVisible();
  await offlinePage.getByRole("button", { name: /Next item/u }).click();
  await expectMusicXml(offlinePage);
  expect(protectedRequests.slice(offlineStart)).toEqual([]);
});

test("admin adds a repeated piece as an encore and reorders the program", async ({ page }) => {
  await page.context().addCookies([
    { name: "choirspace-locale", value: "en", url: baseUrl },
  ]);
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("Email").fill("offline-media-owner@example.invalid");
  await page.getByLabel("Password").fill(testLogin("owner"));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/u);
  const adminPath = `/o/${fixture.organizationId}/admin/concerts/${fixture.concertId}`;
  await page.goto(`${baseUrl}${adminPath}`);
  const editor = page.getByRole("group", { name: "Concert program" });
  await expect(editor).toContainText("Intermission");

  await editor.getByRole("button", { name: "Move MusicXML Finale up" }).first().click();
  await editor.getByLabel("Add free-text program item").fill("Short break");
  await editor.getByRole("button", { name: "Add" }).last().click();
  await editor.getByLabel("Add Piece").selectOption({ label: "MusicXML Finale" });
  await editor.getByRole("button", { name: "Add", exact: true }).first().click();
  const encoreRow = editor.getByRole("listitem").last();
  await encoreRow.getByRole("checkbox", { name: "Encore for MusicXML Finale" }).check();
  await encoreRow.getByRole("button", { name: "Move MusicXML Finale up" }).click();
  await page.getByRole("button", { name: "Save concert" }).click();
  await expect(page.getByText("Concert saved.")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const appearances = editor.getByRole("checkbox", { name: "Encore for MusicXML Finale" });
  await expect(appearances.nth(2)).toBeChecked();

  await page.reload({ waitUntil: "networkidle" });
  const reopened = page.getByRole("group", { name: "Concert program" });
  await expect(reopened.locator("li").first()).toContainText("MusicXML Finale");
  await expect(reopened).toContainText("Short break");
  await expect(appearances).toHaveCount(3);
  await expect(appearances.nth(0)).not.toBeChecked();
  await expect(appearances.nth(1)).not.toBeChecked();
  await expect(appearances.nth(2)).toBeChecked();
  await expect(reopened.getByRole("listitem").last()).toContainText("Short break");
  await reopened.getByRole("button", { name: "Remove Short break" }).click();
  await page.getByRole("button", { name: "Save concert" }).click();
  await expect(page.getByText("Concert saved.")).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("group", { name: "Concert program" })).not.toContainText("Short break");

  for (const path of [`/o/${fixture.organizationId}/concerts`, concertPath]) {
    await page.goto(`${baseUrl}${path}`);
    const setlist = page.locator("ol").filter({ hasText: "Intermission" });
    const entries = setlist.getByRole("listitem").filter({ hasText: "MusicXML Finale" });
    await expect(entries).toHaveCount(3);
    await expect(entries.last().getByText("Encore", { exact: true })).toBeVisible();
    await expect(entries.getByText("Encore", { exact: true })).toHaveCount(1);
  }

  await page.goto(`${baseUrl}${modePath}`);
  await page.getByRole("button", { name: "Program", exact: true }).click();
  await page.getByRole("button", { name: "MusicXML Finale Encore" }).click();
  await expect(page.locator("header").getByText("Encore", { exact: true })).toBeVisible();
});

async function signIn(page: Page) {
  await page.context().addCookies([
    { name: "choirspace-locale", value: "en", url: baseUrl },
  ]);
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("Email").fill(fixture.email);
  await page.getByLabel("Password").fill(fixture.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/o/${fixture.organizationId}(?:/e/${fixture.ensembleId})?$`, "u"),
  );
}

async function createCanonicalAnnotation(page: Page) {
  const result = await page.evaluate(async (input) => {
    const response = await fetch(
      `/api/o/${input.organizationId}/e/${input.ensembleId}/pieces/${input.pieceId}/pdf-annotations/${input.pdfFileId}`,
      {
        body: JSON.stringify({
          annotationType: "pen",
          geometry: { points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.2 }] },
          id: input.annotationId,
          pageNumber: 1,
          style: { color: "#2563eb", opacity: 1, width: 0.004 },
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      },
    );
    return { body: await response.text(), status: response.status };
  }, fixture);
  expect(result.status, result.body).toBe(201);
}

async function expectMusicXml(page: Page) {
  await expect(page.getByRole("heading", {
    name: "Fixture interactive score",
  })).toBeVisible();
  await expect(page.getByText("Interactive sheet music loaded.")).toBeVisible();
}

async function coldStartOffline(context: BrowserContext, page: Page) {
  await context.setOffline(true);
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(`${baseUrl}${modePath}`, { waitUntil: "domcontentloaded" });
  return reopened;
}
