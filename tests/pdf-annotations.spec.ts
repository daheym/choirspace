import { testLogin } from "./fixture-logins";
import { expect, test, type BrowserContext, type Page, type Request } from "@playwright/test";

const fixture = Object.freeze({
  email: "offline-media-e2e@example.invalid",
  ensembleId: "91000000-0000-4000-8000-000000000003",
  organizationId: "00000000-0000-0000-0000-000000000001",
  password: testLogin("member"),
  pieceSlug: "offline-protected-media-fixture",
  privacyEmail: "offline-media-privacy-e2e@example.invalid",
  privacyPassword: testLogin("privacy"),
});

const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const piecePath = `/o/${fixture.organizationId}/e/${fixture.ensembleId}/pieces/${fixture.pieceSlug}`;

test("personal pen/highlight history, delete, reload, offline read, and privacy", async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await useEnglish(context);
  await signIn(page, fixture.email, fixture.password);
  const clientAnnotationReads: Request[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "GET" &&
      request.url().includes("/pdf-annotations/")
    ) {
      clientAnnotationReads.push(request);
    }
  });
  await page.goto(`${baseUrl}${piecePath}`);
  await expect(page.getByRole("heading", {
    level: 1,
    name: "Offline Protected Media Fixture",
  })).toBeVisible();
  await expect(page.getByText("1 / 1", { exact: true })).toBeVisible();
  const pdfToolbar = page.getByTestId("pdf-toolbar");
  await expect(pdfToolbar).toBeVisible();
  const toolbarControls = [
    pdfToolbar.getByRole("button", { name: "Scroll" }),
    pdfToolbar.getByRole("button", { name: "Navigate" }),
    pdfToolbar.getByRole("link", { name: "Open externally" }),
  ];
  const controlBoxes = await Promise.all(
    toolbarControls.map((control) => control.boundingBox()),
  );
  expect(controlBoxes.every(Boolean)).toBe(true);
  const controlCenters = controlBoxes.map((box) => box!.y + box!.height / 2);
  expect(Math.max(...controlCenters) - Math.min(...controlCenters)).toBeLessThan(8);
  const externalAction = pdfToolbar.getByRole("link", { name: "Open externally" });
  await expect(externalAction.locator("svg")).toHaveCount(1);
  await expect(externalAction.locator("span")).toHaveClass(/sr-only/u);
  await expectResponsiveToolbarLayout(page, 320, false);
  await expectResponsiveToolbarLayout(page, 375, false);
  await expectResponsiveToolbarLayout(page, 600, false);
  await expectResponsiveToolbarLayout(page, 768, true);
  await expectResponsiveToolbarLayout(page, 1024, true);
  await page.setViewportSize({ height: 720, width: 1280 });
  expect(clientAnnotationReads).toHaveLength(0);

  const overlay = page.locator("svg[data-annotation-tool]").first();
  await expect(page.getByRole("button", { name: "Pen" })).toBeEnabled();
  await expect(page.locator("g[data-annotation-id]")).toHaveCount(0);
  expect(clientAnnotationReads).toHaveLength(0);
  await page.getByRole("button", { name: "Pen" }).click();
  await expect(page.getByLabel("Color")).toBeVisible();
  await expect(page.getByLabel("Width")).toBeVisible();
  await expect(page.getByRole("button", { name: "Navigate" })).toHaveText("");
  await expect(page.getByRole("button", { name: "Undo" })).toHaveText("");
  await expect(page.getByRole("button", { name: "Redo" })).toHaveText("");
  await page.getByLabel("Color").selectOption("#dc2626");
  await expect(page.getByTestId("annotation-color-swatch"))
    .toHaveCSS("background-color", "rgb(220, 38, 38)");
  await page.getByLabel("Width").selectOption("0.006");
  await expect(page.getByTestId("annotation-width-preview"))
    .toHaveCSS("height", "6px");
  const createBodies: unknown[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().includes("/pdf-annotations/")
    ) {
      createBodies.push(request.postDataJSON());
    }
  });
  const groupedCreate = waitForAnnotationRequest(page, "POST", (request) =>
    request.postDataJSON().geometry.segments.length === 2,
  );
  const distantCreate = waitForAnnotationRequest(page, "POST", (request) =>
    request.postDataJSON().geometry.segments.length === 1,
  );
  await drawStroke(page, overlay, [
    [0.18, 0.08],
    [0.42, 0.08],
  ]);
  await drawStroke(page, overlay, [
    // Keep the initial point inside the 4% grouping radius after pixel rounding.
    [0.3, 0.055],
    [0.3, 0.12],
  ]);
  await expect(page.locator("g[data-annotation-id]")).toHaveCount(1);
  await expect(page.locator("g[data-annotation-id] path")).toHaveCount(2);
  await page.waitForTimeout(200);
  expect(createBodies).toHaveLength(0);
  await drawStroke(page, overlay, [
    [0.76, 0.1],
    [0.82, 0.12],
  ]);
  const groupedResponse = await groupedCreate;
  const groupedBody = groupedResponse.request().postDataJSON();
  expect(groupedBody.geometry.segments).toHaveLength(2);
  const distantBody = (await distantCreate).request().postDataJSON();
  expect(distantBody.geometry.segments[0].points[0].x).toBeGreaterThan(0.7);
  expect(createBodies).toHaveLength(2);
  await expect(page.locator("g[data-annotation-id]")).toHaveCount(2);

  await page.getByRole("button", { name: "Delete mark" }).click();
  const eraseDelete = waitForAnnotationRequest(page, "DELETE");
  await clickNormalized(page, overlay, 0.3, 0.08);
  await eraseDelete;
  await expect(page.locator("g[data-annotation-id]")).toHaveCount(1);

  const undoCreate = waitForAnnotationRequest(page, "POST");
  await page.getByRole("button", { name: "Undo" }).click();
  const restoredBody = (await undoCreate).request().postDataJSON();
  expect(restoredBody.id).toBe(groupedBody.id);
  expect(restoredBody.geometry.segments).toHaveLength(2);
  await expect(page.locator(`[data-annotation-id="${groupedBody.id}"] path[stroke="#dc2626"]`)).toHaveCount(2);

  const redoDelete = waitForAnnotationRequest(page, "DELETE");
  await page.getByRole("button", { name: "Redo" }).click();
  await redoDelete;
  await expect(page.locator(`[data-annotation-id="${groupedBody.id}"]`)).toHaveCount(0);
  const secondRestore = waitForAnnotationRequest(page, "POST");
  await page.getByRole("button", { name: "Undo" }).click();
  await secondRestore;
  await expect(page.locator(`[data-annotation-id="${groupedBody.id}"] path[stroke="#dc2626"]`)).toHaveCount(2);

  await page.goto(`${baseUrl}/o/${fixture.organizationId}/e/${fixture.ensembleId}/pieces`);
  await page.goto(`${baseUrl}${piecePath}`);
  await expect(page.locator("g[data-annotation-id]")).toHaveCount(2);
  expect(clientAnnotationReads).toHaveLength(0);

  await page.getByTestId("offline-piece-primary-action").click();
  await expect(page.getByTestId("offline-piece-status")).toContainText("Saved on this device");
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-saved-piece")).toBeVisible();
  await expect(page.locator("g[data-annotation-id]")).toHaveCount(2);
  await expect(page.getByText(/Saved markings are available offline/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Pen" })).toBeDisabled();

  await context.setOffline(false);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page).toHaveURL(new RegExp("/login", "u"));

  await signIn(page, fixture.privacyEmail, fixture.privacyPassword);
  await page.goto(`${baseUrl}${piecePath}`);
  await expect(page.getByRole("button", { name: "Pen" })).toBeEnabled();
  await expect(page.locator("g[data-annotation-id]")).toHaveCount(0);
});

test("shared layers: admin edit isolation, member privacy, Concert Mode and offline snapshots", async ({ browser }) => {
  test.setTimeout(180_000);
  const adminContext = await browser.newContext();
  const memberContext = await browser.newContext();
  await Promise.all([useEnglish(adminContext), useEnglish(memberContext)]);
  const admin = await adminContext.newPage();
  const member = await memberContext.newPage();
  admin.setDefaultTimeout(15_000);
  member.setDefaultTimeout(15_000);
  const fileId = "92000000-0000-4000-8000-000000000001";
  const pieceId = "91000000-0000-4000-8000-000000000006";
  const api = `${baseUrl}/api/o/${fixture.organizationId}/e/${fixture.ensembleId}/pieces/${pieceId}/pdf-annotations/${fileId}`;
  const shared = (page: Page) => page.locator('g[data-annotation-layer="shared"] g[data-annotation-id]');
  const personal = (page: Page) => page.locator('g[data-annotation-layer="personal"] g[data-annotation-id]');
  async function layers(page: Page) { await page.getByRole("button", { name: "Annotation layers", exact: true }).click(); }
  async function closeLayers(page: Page) { await page.keyboard.press("Escape"); }
  try {
    await signIn(
      admin,
      "offline-media-owner@example.invalid",
      testLogin("owner"),
    );
    await admin.goto(`${baseUrl}${piecePath}`);
    await expect(admin.getByRole("button", { name: "Pen", exact: true })).toBeEnabled();
    await layers(admin);
    await expect(admin.getByRole("checkbox", { name: "My annotations", exact: true })).toBeChecked();
    await expect(admin.getByRole("checkbox", { name: "Shared annotations", exact: true })).not.toBeChecked();
    await admin.getByRole("radio", { name: "Shared annotations", exact: true }).check();
    await closeLayers(admin);
    await expect(admin.locator('[data-editing-layer="shared"]')).toHaveClass(/ring-amber-400/u);
    await expect(admin.getByText("Shared", { exact: true })).toHaveClass("sr-only");
    await expect(admin.getByText("You are now editing annotations visible to members.")).toBeVisible();
    await admin.getByRole("button", { name: "Pen", exact: true }).click();
    await expect(admin.getByLabel("Color", { exact: true })).toHaveValue("#878b95");
    const overlay = admin.locator("svg[data-annotation-tool]").first();
    const penSaved = waitForAnnotationRequest(admin, "POST", (request) =>
      request.postDataJSON().geometry.segments.length === 2,
    );
    await drawStroke(admin, overlay, [[0.15,0.08],[0.45,0.08]]);
    await drawStroke(admin, overlay, [[0.3,0.055],[0.3,0.12]]);
    const sharedPenBody = (await penSaved).request().postDataJSON();
    const sharedPenId = sharedPenBody.id;
    expect(sharedPenBody.geometry.segments).toHaveLength(2);
    await admin.getByRole("button", { name: "Highlight", exact: true }).click();
    await expect(admin.getByLabel("Color", { exact: true })).toHaveValue("#fef0a3");
    const highlightSaved = waitForAnnotationRequest(admin, "POST");
    await drawStroke(admin, overlay, [[0.2,0.15],[0.5,0.15]]);
    await highlightSaved;
    await expect(shared(admin)).toHaveCount(2);
    await layers(admin);
    await admin.getByRole("radio", { name: "My annotations", exact: true }).check();
    await closeLayers(admin);
    await expect(admin.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
    await admin.getByRole("button", { name: "Pen", exact: true }).click();
    await expect(admin.getByLabel("Color", { exact: true })).toHaveValue("#0f172a");
    const privateSaved = waitForAnnotationRequest(admin, "POST");
    await drawStroke(admin, overlay, [[0.15,0.08],[0.45,0.08]]);
    const privateId = (await privateSaved).request().postDataJSON().id;
    await expect(personal(admin)).toHaveCount(1);
    expect(await overlay.locator(":scope > g").evaluateAll((groups) => groups.map((group) => group.getAttribute("data-annotation-layer")))).toEqual(["shared", "personal"]);
    await admin.getByRole("button", { name: "Delete mark", exact: true }).click();
    const personalDeleted = waitForAnnotationRequest(admin, "DELETE");
    await clickNormalized(admin, overlay, 0.3, 0.08);
    await personalDeleted;
    await expect(personal(admin)).toHaveCount(0);
    await expect(shared(admin)).toHaveCount(2);
    const privateRestored = waitForAnnotationRequest(admin, "POST");
    await admin.getByRole("button", { name: "Undo", exact: true }).click();
    await privateRestored;
    await layers(admin);
    await admin.getByRole("radio", { name: "Shared annotations", exact: true }).check();
    await closeLayers(admin);
    await expect(admin.getByText("You are now editing annotations visible to members.")).toHaveCount(0);
    await admin.getByRole("button", { name: "Delete mark", exact: true }).click();
    const sharedDeleted = waitForAnnotationRequest(admin, "DELETE");
    await clickNormalized(admin, overlay, 0.3, 0.08);
    await sharedDeleted;
    await expect(shared(admin)).toHaveCount(1);
    await expect(personal(admin)).toHaveCount(1);
    const sharedRestored = waitForAnnotationRequest(admin, "POST");
    await admin.getByRole("button", { name: "Undo", exact: true }).click();
    await sharedRestored;
    await admin.reload();
    await expect(personal(admin)).toHaveCount(1);
    await layers(admin);
    await admin.getByRole("checkbox", { name: "Shared annotations", exact: true }).check();
    await closeLayers(admin);
    await expect(shared(admin)).toHaveCount(2);
    await adminContext.setOffline(true);
    await layers(admin);
    await expect(admin.getByRole("radio", { name: "Shared annotations", exact: true })).toBeDisabled();
    await expect(admin.getByText("Connection required to edit shared annotations.")).toBeVisible();
    await adminContext.setOffline(false);

    await signIn(member, fixture.privacyEmail, fixture.privacyPassword);
    await member.goto(`${baseUrl}${piecePath}`);
    await expect(member.getByRole("button", { name: "Pen", exact: true })).toBeEnabled();
    await expect(personal(member)).toHaveCount(0);
    await expect(shared(member)).toHaveCount(0);
    await layers(member);
    await expect(member.getByRole("radio")).toHaveCount(0);
    await member.getByRole("checkbox", { name: "Shared annotations", exact: true }).check();
    await closeLayers(member);
    await expect(shared(member)).toHaveCount(2);
    await expect(member.locator(`[data-annotation-id="${sharedPenId}"] path`)).toHaveCount(2);
    await expect(member.locator(`[data-annotation-id="${privateId}"]`)).toHaveCount(0);
    const loaded = await (await member.request.get(api)).json();
    expect(loaded.annotations).toHaveLength(2);
    expect(loaded.annotations.every((a: {layerType:string;userId:string|null}) => a.layerType === "shared" && a.userId === null)).toBe(true);
    const forbidden = await member.request.post(api, { data: { ...loaded.annotations[0], id: crypto.randomUUID(), layerType: "shared" } });
    expect(forbidden.status()).toBe(403);
    await member.getByRole("button", { name: "Pen", exact: true }).click();
    const memberSaved = waitForAnnotationRequest(member, "POST");
    await drawStroke(member, member.locator("svg[data-annotation-tool]").first(), [[0.15,0.08],[0.45,0.08]]);
    const memberId = (await memberSaved).request().postDataJSON().id;
    await member.getByRole("button", { name: "Delete mark", exact: true }).click();
    const memberDeleted = waitForAnnotationRequest(member, "DELETE");
    await clickNormalized(member, member.locator("svg[data-annotation-tool]").first(), 0.3, 0.08);
    await memberDeleted;
    await expect(shared(member)).toHaveCount(2);
    const memberRestored = waitForAnnotationRequest(member, "POST");
    await member.getByRole("button", { name: "Undo", exact: true }).click();
    await memberRestored;
    await layers(member);
    await member.getByRole("checkbox", { name: "My annotations", exact: true }).uncheck();
    await closeLayers(member);
    await expect(personal(member)).toHaveCount(0);
    await expect(shared(member)).toHaveCount(2);
    await layers(member);
    await member.getByRole("checkbox", { name: "My annotations", exact: true }).check();
    await member.getByRole("checkbox", { name: "Shared annotations", exact: true }).uncheck();
    await closeLayers(member);
    await expect(personal(member)).toHaveCount(1);
    await expect(shared(member)).toHaveCount(0);
    await member.getByTestId("offline-piece-primary-action").click();
    await expect(member.getByTestId("offline-piece-status")).toContainText("Saved on this device");
    await memberContext.setOffline(true);
    await member.reload({ waitUntil: "domcontentloaded" });
    await expect(member.getByTestId("offline-saved-piece")).toBeVisible();
    await layers(member);
    await member.getByRole("checkbox", { name: "Shared annotations", exact: true }).check();
    await closeLayers(member);
    await expect(shared(member)).toHaveCount(2);
    await expect(personal(member)).toHaveCount(1);
    await expect(member.getByRole("button", { name: "Pen", exact: true })).toBeDisabled();
    await memberContext.setOffline(false);
    await member.goto(`${baseUrl}/o/${fixture.organizationId}/concerts/95000000-0000-4000-8000-000000000001/mode`);
    await expect(member.locator(`[data-annotation-id="${memberId}"]`)).toHaveCount(1);
    await member.getByText("Annotation tools", { exact: true }).click();
    await layers(member);
    await member.getByRole("checkbox", { name: "Shared annotations", exact: true }).check();
    await closeLayers(member);
    await expect(member.locator(`[data-annotation-id="${sharedPenId}"]`)).toHaveCount(1);
    await expect(member.locator(`[data-annotation-id="${privateId}"]`)).toHaveCount(0);
    await member.getByRole("button", { name: /Next item/u }).click();
    await member.getByRole("button", { name: /Previous item/u }).click();
    await expect(member.locator(`[data-annotation-id="${memberId}"]`)).toHaveCount(1);
    await member.getByRole("button", { name: "Offline", exact: true }).click();
    await member.getByRole("button", { name: "Prepare for offline", exact: true }).last().click();
    await expect(member.getByText("The complete program and every selected score are stored on this device.", { exact: true })).toBeVisible();
    const modeUrl = `${baseUrl}/o/${fixture.organizationId}/concerts/95000000-0000-4000-8000-000000000001/mode`;
    await memberContext.setOffline(true);
    await member.close();
    const cold = await memberContext.newPage();
    cold.setDefaultTimeout(15_000);
    await cold.goto(modeUrl, { waitUntil: "domcontentloaded" });
    await expect(cold.locator(`[data-annotation-id="${memberId}"]`)).toHaveCount(1);
    await cold.getByText("Annotation tools", { exact: true }).click();
    await layers(cold);
    await cold.getByRole("checkbox", { name: "Shared annotations", exact: true }).check();
    await closeLayers(cold);
    await expect(shared(cold)).toHaveCount(2);
    await expect(cold.locator(`[data-annotation-id="${privateId}"]`)).toHaveCount(0);
    await expect(cold.getByRole("button", { name: "Pen", exact: true })).toBeDisabled();
    const deleted = await admin.request.delete(`${api}/${sharedPenId}`);
    expect(deleted.status()).toBe(204);
    const pdfDownloads: string[] = [];
    memberContext.on("request", (request) => {
      if (request.url().includes(fileId) && (request.url().includes("/offline-assets/") || request.url().includes("/storage/v1/object/"))) pdfDownloads.push(request.url());
    });
    await memberContext.setOffline(false);
    await cold.goto(`${baseUrl}${piecePath}`);
    await expect.poll(() => cold.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("choirspace-offline-v1");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const records = await new Promise<Array<{packageKind?: string; manifest: {program?: Array<{score: {annotations: Array<{layerType?: string}>} | null}>}}>>((resolve, reject) => {
          const request = db.transaction("packages", "readonly").objectStore("packages").getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const concert = records.find((record) => record.packageKind === "concert");
        return concert?.manifest.program?.find((item) => item.score?.annotations.length)?.score?.annotations.filter((a) => a.layerType === "shared").length;
      } finally { db.close(); }
    }), { timeout: 20_000 }).toBe(1);
    expect(pdfDownloads).toEqual([]);
    await memberContext.setOffline(true);
    await cold.goto(modeUrl, { waitUntil: "domcontentloaded" });
    await cold.getByText("Annotation tools", { exact: true }).click();
    await layers(cold);
    await cold.getByRole("checkbox", { name: "Shared annotations", exact: true }).check();
    await closeLayers(cold);
    await expect(shared(cold)).toHaveCount(1);
    await expect(personal(cold)).toHaveCount(1);

  } finally {
    await adminContext.close().catch(() => undefined);
    await memberContext.close().catch(() => undefined);
  }
});

async function expectResponsiveToolbarLayout(
  page: Page,
  width: number,
  singleRow: boolean,
) {
  await page.setViewportSize({ height: 900, width });
  const pdfToolbar = page.getByTestId("pdf-toolbar");
  const [navigation, annotations, external] = await Promise.all([
    pdfToolbar.getByRole("button", { name: "Scroll" }).boundingBox(),
    pdfToolbar.getByRole("toolbar", { name: "Score annotations" }).boundingBox(),
    pdfToolbar.getByRole("link", { name: "Open externally" }).boundingBox(),
  ]);
  expect(navigation).not.toBeNull();
  expect(annotations).not.toBeNull();
  expect(external).not.toBeNull();

  const navigationCenter = navigation!.y + navigation!.height / 2;
  const annotationCenter = annotations!.y + annotations!.height / 2;
  const externalCenter = external!.y + external!.height / 2;
  expect(Math.abs(navigationCenter - externalCenter)).toBeLessThan(8);
  const annotationClipsHorizontally = await pdfToolbar
    .getByRole("toolbar", { name: "Score annotations" })
    .evaluate((element) => element.scrollWidth > element.clientWidth + 1);
  expect(annotationClipsHorizontally).toBe(false);
  if (singleRow) {
    expect(Math.abs(navigationCenter - annotationCenter)).toBeLessThan(8);
  } else {
    expect(annotations!.y).toBeGreaterThan(navigation!.y + navigation!.height);
  }
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/o/${fixture.organizationId}(?:/e/${fixture.ensembleId})?$`, "u"),
  );
  const language = page.getByRole("radio", { name: "English", exact: true });
  if (await language.isVisible()) {
    await language.check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("How would you like to be displayed in Choirspace?").fill("Annotation Member");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Continue in browser" }).click();
  }
}

async function useEnglish(context: BrowserContext) {
  await context.addCookies([{
    name: "choirspace-locale",
    url: baseUrl,
    value: "en",
  }]);
}

async function drawStroke(
  page: Page,
  overlay: ReturnType<Page["locator"]>,
  points: readonly (readonly [number, number])[],
) {
  const bounds = await overlay.boundingBox();
  if (!bounds) throw new Error("annotation_overlay_missing");
  const [first, ...rest] = points;
  // Let Playwright wait for the intended SVG target to be stable and reachable
  // before starting raw pointer input; toolbar/layout shifts can move it.
  await overlay.hover({ position: { x: bounds.width * first[0], y: bounds.height * first[1] } });
  const drawingBounds = await overlay.boundingBox();
  if (!drawingBounds) throw new Error("annotation_overlay_missing");
  await page.mouse.down();
  for (const [x, y] of rest) {
    await page.mouse.move(
      drawingBounds.x + drawingBounds.width * x,
      drawingBounds.y + drawingBounds.height * y,
      { steps: 5 },
    );
  }
  await page.mouse.up();
}

async function clickNormalized(
  page: Page,
  overlay: ReturnType<Page["locator"]>,
  x: number,
  y: number,
) {
  const bounds = await overlay.boundingBox();
  if (!bounds) throw new Error("annotation_overlay_missing");
  await page.mouse.click(
    bounds.x + bounds.width * x,
    bounds.y + bounds.height * y,
  );
}

function waitForAnnotationRequest(
  page: Page,
  method: "DELETE" | "POST",
  predicate: (request: Request) => boolean = () => true,
) {
  return page.waitForResponse((response) =>
    response.request().method() === method &&
      response.url().includes("/pdf-annotations/") &&
      predicate(response.request()),
    { timeout: 15_000 },
  ).then((response) => {
    expect(response.status()).toBeLessThan(400);
    return response;
  });
}
