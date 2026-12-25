import { testLogin } from "./fixture-logins";
import { expect, test, type Page } from "@playwright/test";

const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ??
  "http://127.0.0.1:3199";
const fixture = Object.freeze({
  concertId: "95000000-0000-4000-8000-000000000001",
  ensembleId: "91000000-0000-4000-8000-000000000003",
  memberName: "Member A2",
  organizationId: "00000000-0000-0000-0000-000000000001",
  ownerEmail: "offline-media-owner@example.invalid",
  ownerPassword: testLogin("owner"),
  pieceSlug: "offline-protected-media-fixture",
});

async function signInAsOwner(page: Page) {
  await page.context().addCookies([
    { name: "choirspace-locale", value: "en", url: baseUrl },
  ]);
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("Email").fill(fixture.ownerEmail);
  await page.getByLabel("Password").fill(fixture.ownerPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/u);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1_000 });
  await signInAsOwner(page);
});

test("active Member controls hide guest settings and keep applicable actions ordered", async ({
  page,
}) => {
  await page.goto(
    `${baseUrl}/o/${fixture.organizationId}/admin/members?status=active`,
  );
  const card = page.locator("details").filter({
    has: page.getByRole("heading", { name: fixture.memberName, exact: true }),
  });
  await expect(card).toHaveCount(1);
  await card.locator("summary").click();

  const role = card.getByLabel("Choir role");
  await expect(role).toHaveValue("member");
  await expect(card.getByLabel("Can view concert sheet-music PDFs")).toHaveCount(0);
  await expect(card.getByLabel("Valid until (optional)")).toHaveCount(0);

  await role.selectOption("guest");
  await expect(card.getByLabel("Can view concert sheet-music PDFs")).toBeVisible();
  await expect(card.getByLabel("Valid until (optional)")).toBeVisible();
  await role.selectOption("member");
  await expect(card.getByLabel("Can view concert sheet-music PDFs")).toHaveCount(0);
  await expect(card.getByLabel("Valid until (optional)")).toHaveCount(0);

  const deactivate = card.getByRole("button", {
    name: "Deactivate member",
    exact: true,
  });
  const remove = card.getByRole("button", {
    name: "Remove member",
    exact: true,
  });
  const save = card.getByRole("button", { name: "Save changes", exact: true });
  const [deactivateBox, removeBox, saveBox] = await Promise.all([
    deactivate.boundingBox(),
    remove.boundingBox(),
    save.boundingBox(),
  ]);
  expect(deactivateBox).not.toBeNull();
  expect(removeBox).not.toBeNull();
  expect(saveBox).not.toBeNull();
  expect(removeBox!.x).toBeGreaterThan(deactivateBox!.x);
  expect(saveBox!.y).toBeGreaterThan(deactivateBox!.y);

  for (const inapplicable of [
    "Reject",
    "Resend email",
    "Withdraw invitation",
    "Transfer ownership",
  ]) {
    await expect(
      card.getByRole("button", { name: inapplicable, exact: true }),
    ).toHaveCount(0);
  }
});

test("Piece header actions share a height and Details fills its container", async ({
  page,
}) => {
  await page.goto(
    `${baseUrl}/o/${fixture.organizationId}/admin/pieces/${fixture.pieceSlug}`,
  );

  const actions = [
    page.getByRole("link", { name: "Member view", exact: true }),
    page.getByRole("link", { name: "Assign practice", exact: true }),
    page.getByRole("link", { name: "Measure map", exact: true }),
    page.getByRole("button", { name: "Delete piece", exact: true }),
  ];
  const actionBoxes = await Promise.all(
    actions.map(async (action) => {
      await expect(action).toBeVisible();
      return action.boundingBox();
    }),
  );
  const heights = actionBoxes.map((box) => box?.height ?? 0);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);

  const details = page.locator("#details");
  await expect(details).toBeVisible();
  const [detailsBox, containerBox] = await Promise.all([
    details.boundingBox(),
    details.locator("..").boundingBox(),
  ]);
  expect(detailsBox).not.toBeNull();
  expect(containerBox).not.toBeNull();
  expect(detailsBox!.width / containerBox!.width).toBeGreaterThan(0.98);

  await page.setViewportSize({ height: 900, width: 700 });
  const responsiveTitle = await page
    .getByRole("heading", {
      level: 1,
      name: "Offline Protected Media Fixture",
      exact: true,
    })
    .boundingBox();
  const responsiveActionBoxes = await Promise.all(
    actions.map((action) => action.boundingBox()),
  );
  expect(responsiveTitle).not.toBeNull();
  expect(responsiveTitle!.width).toBeGreaterThan(300);
  const responsiveRows = responsiveActionBoxes.map((box) => box?.y ?? 0);
  expect(Math.abs(responsiveRows[0] - responsiveRows[1])).toBeLessThanOrEqual(1);
  expect(Math.abs(responsiveRows[2] - responsiveRows[3])).toBeLessThanOrEqual(1);
  expect(responsiveRows[2]).toBeGreaterThan(responsiveRows[0]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test("Concert descriptions are inert and Ensemble settings keeps the Admin panel", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1_280 });
  await page.goto(
    `${baseUrl}/o/${fixture.organizationId}/admin/concerts`,
  );

  const title = page.getByRole("heading", {
    name: "Mixed Format Concert",
    exact: true,
  });
  const row = title.locator("xpath=ancestor::li[1]");
  await expect(row).toHaveCount(1);
  await expect(title.locator("xpath=ancestor::a")).toHaveCount(0);
  await expect(
    row.getByRole("link", { name: "Edit", exact: true }),
  ).toBeVisible();

  await page.goto(
    `${baseUrl}/o/${fixture.organizationId}/e/${fixture.ensembleId}/settings`,
  );
  const sideNavigation = page.locator("main aside nav");
  await expect(sideNavigation).toBeVisible();
  const ensembles = sideNavigation.getByRole("link", {
    name: "Ensembles",
    exact: true,
  });
  await expect(ensembles).toHaveAttribute("aria-current", "page");
  await expect(ensembles).toHaveAttribute(
    "href",
    `/o/${fixture.organizationId}/admin/ensembles`,
  );
});

test("Admin create forms fill the shared content column", async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1_280 });
  const routes = [
    `/o/${fixture.organizationId}/admin/calendar/new`,
    `/o/${fixture.organizationId}/admin/concerts/new`,
    `/o/${fixture.organizationId}/admin/learning/new`,
    `/o/${fixture.organizationId}/admin/pieces/new`,
    `/o/${fixture.organizationId}/admin/recordings/new`,
    `/o/${fixture.organizationId}/admin/calendar/retention`,
    `/o/${fixture.organizationId}/e/${fixture.ensembleId}/admin/practice/new`,
    `/o/${fixture.organizationId}/e/${fixture.ensembleId}/admin/rehearsals/new`,
  ];

  for (const route of routes) {
    await page.goto(`${baseUrl}${route}`);
    const form = page.locator("main form").first();
    await expect(form, route).toBeVisible();
    const surface = form.locator("xpath=ancestor::section[1]");
    const [surfaceBox, parentBox] = await Promise.all([
      surface.boundingBox(),
      surface.locator("..").boundingBox(),
    ]);
    expect(surfaceBox, route).not.toBeNull();
    expect(parentBox, route).not.toBeNull();
    expect(surfaceBox!.width / parentBox!.width, route).toBeGreaterThan(0.98);
  }
});
