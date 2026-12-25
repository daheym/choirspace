import { testLogin } from "./fixture-logins";
import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { devices, expect, test } from "@playwright/test";

const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const appUrl = new URL(baseUrl);
if (!["127.0.0.1", "localhost"].includes(appUrl.hostname)) {
  throw new Error("recovery_active_session_test_requires_local_server");
}

const supabaseUrl = process.env.SUPABASE_URL ??
  process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("recovery_active_session_test_requires_local_supabase");
}
if (!["127.0.0.1", "localhost"].includes(new URL(supabaseUrl).hostname)) {
  throw new Error("recovery_test_requires_disposable_local_supabase");
}

const fixture = Object.freeze({
  ensembleId: "91000000-0000-4000-8000-000000000003",
  organizationId: "00000000-0000-0000-0000-000000000001",
  ownerEmail: "offline-media-owner@example.invalid",
  ownerPassword: testLogin("owner"),
});

test("Android recovery tolerates a lost fragment and verifies the emailed code without a prior session", async ({ browser }) => {
  const context = await browser.newContext({ ...devices["Pixel 7"], locale: "en-US" });
  await context.addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  const page = await context.newPage();
  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const email = `mobile-recovery-${randomUUID()}@example.invalid`;
  const created = await service.auth.admin.createUser({ email, email_confirm: true });
  expect(created.error).toBeNull();
  const userId = created.data.user!.id;
  try {
    const generated = await service.auth.admin.generateLink({ type: "recovery", email });
    expect(generated.error).toBeNull();
    const credential = generated.data.properties!;
    const url = new URL(recoveryRedirectWithTestIntent(email));
    url.hash = new URLSearchParams({ token_hash: credential.hashed_token, type: "recovery" }).toString();
    let verifications = 0;
    page.on("request", request => {
      if (request.url().endsWith("/auth/recovery-session")) verifications += 1;
    });
    // Opening a signed app recovery email is inert, including on Android and
    // after reload; no expiry claim precedes verification.
    await page.goto(url.toString());
    await expect(page.getByRole("button", { name: "Continue securely" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Continue securely" })).toBeVisible();
    expect(verifications).toBe(0);

    // Reproduce a handoff that drops the fragment; the plain emailed fallback
    // retains the app's signed recovery purpose in its query.
    url.hash = "";
    await page.goto(url.toString());
    await expect(page.getByRole("button", { name: "Verify recovery code" })).toBeVisible();
    await expect(page).toHaveURL(`${baseUrl}/auth/recovery-redirect`);
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Recovery code", { exact: true }).fill(credential.email_otp);
    await page.getByRole("button", { name: "Verify recovery code" }).click();
    await expect(page).toHaveURL(`${baseUrl}/reset-password`);
    await expect(page.locator('input[name="password"][autocomplete="new-password"]')).toBeVisible();

    const headers = { origin: baseUrl };
    const replay = await context.request.post(`${baseUrl}/auth/recovery-session`, {
      headers, data: { email, token: credential.email_otp, recoveryIntent: url.searchParams.get("recovery_intent") },
    });
    expect(replay.status()).toBe(401);
    const sessionOnly = await context.request.post(`${baseUrl}/auth/recovery-session`, { headers, data: {} });
    expect(sessionOnly.status()).toBe(401);

    const password = `recovered-${randomUUID()}`;
    await page.locator('input[name="password"]').fill(password);
    await page.locator('input[name="password_confirmation"]').fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(`${baseUrl}/login?passwordUpdated=true`);
    const freshClient = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const signedIn = await freshClient.auth.signInWithPassword({ email, password });
    expect(signedIn.error).toBeNull();
    expect(signedIn.data.user?.id).toBe(userId);
    await freshClient.auth.signOut({ scope: "local" });
  } finally {
    await context.close();
    expect((await service.auth.admin.deleteUser(userId)).error).toBeNull();
  }
});

test("only an explicit same-origin recovery credential can mint password-reset proof", async ({ page }) => {
  await page.context().addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const email = `recovery-boundary-${randomUUID()}@example.invalid`;
  const created = await service.auth.admin.createUser({ email, email_confirm: true });
  expect(created.error).toBeNull();
  const userId = created.data.user!.id;
  try {
    const endpoint = `${baseUrl}/auth/recovery-session`;
    const recovery = await service.auth.admin.generateLink({ type: "recovery", email });
    expect(recovery.error).toBeNull();
    const tokenHash = recovery.data.properties!.hashed_token;
    const deniedOrigins: Record<string, string>[] = [{}, { origin: "https://attacker.invalid" }, { origin: baseUrl, "sec-fetch-site": "cross-site" }];
    for (const headers of deniedOrigins) {
      expect((await page.request.post(endpoint, { headers, data: { tokenHash, recoveryIntent: new URL(recoveryRedirectWithTestIntent(email)).searchParams.get("recovery_intent") } })).status()).toBe(403);
    }
    expect((await page.request.get(endpoint)).status()).toBe(405);
    const headers = { origin: baseUrl };
    expect((await page.request.post(endpoint, { headers, data: {} })).status()).toBe(401);
    expect((await page.request.post(endpoint, { headers, data: { tokenHash, email, token: "123456" } })).status()).toBe(400);
    const recoveryIntent = new URL(recoveryRedirectWithTestIntent(email)).searchParams.get("recovery_intent");
    expect((await page.request.post(endpoint, { headers, data: { tokenHash } })).status()).toBe(401);
    expect((await page.request.post(endpoint, { headers, data: { email: `wrong-${email}`, token: recovery.data.properties!.email_otp, recoveryIntent } })).status()).toBe(401);

    // Denied requests cannot consume the genuine app recovery token.
    await page.goto(`${recoveryRedirectWithTestIntent(email)}#token_hash=${tokenHash}&type=recovery`);
    await page.getByRole("button", { name: "Continue securely" }).click();
    await expect(page).toHaveURL(`${baseUrl}/reset-password`);
    expect((await page.request.post(endpoint, { headers, data: { tokenHash, recoveryIntent } })).status()).toBe(401);

    const magic = await service.auth.admin.generateLink({ type: "magiclink", email });
    expect(magic.error).toBeNull();
    expect((await page.request.post(endpoint, { headers, data: { tokenHash: magic.data.properties!.hashed_token, type: "magiclink" } })).status()).toBe(401);

    const forgedIntent = new URL(recoveryRedirectWithTestIntent("different@example.invalid")).searchParams.get("recovery_intent");
    expect((await page.request.post(endpoint, { headers, data: { tokenHash: magic.data.properties!.hashed_token, recoveryIntent: forgedIntent } })).status()).toBe(401);

    // Dashboard/root links have no app purpose proof: explain how to obtain an
    // app email without consuming the token or misreporting expiration.
    await page.goto(`${baseUrl}/#token_hash=${tokenHash}&type=recovery`);
    await expect(page).toHaveURL(new RegExp("/auth/recovery-redirect"));
    await expect(page.getByRole("link", { name: "Send reset link" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue securely" })).toHaveCount(0);
  } finally {
    expect((await service.auth.admin.deleteUser(userId)).error).toBeNull();
  }
});

function recoveryRedirectWithTestIntent(email: string) {
  // Playwright cannot import the production module because its `server-only`
  // marker intentionally rejects non-Next runtimes. Reproduce the local-only
  // email link signature so this test still exercises the real browser flow.
  const issuedAt = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", serviceRoleKey!)
    .update(
      `choirspace:password-recovery-intent:v1\n${email.trim().toLowerCase()}\n${issuedAt}`,
      "utf8",
    )
    .digest("base64url");
  const redirect = new URL("/auth/recovery-redirect", baseUrl);
  redirect.searchParams.set(
    "recovery_intent",
    `v1.${issuedAt}.${signature}`,
  );
  return redirect.toString();
}

test("an admin recovery link replaces an active session and requires password setup", async ({
  page,
}) => {
  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const recoveryEmail = `active-session-recovery-${randomUUID()}@example.invalid`;
  const created = await service.auth.admin.createUser({
    email: recoveryEmail,
    email_confirm: true,
  });
  expect(created.error).toBeNull();
  const recoveryUserId = created.data.user?.id;
  expect(recoveryUserId).toBeTruthy();

  try {
    const generated = await service.auth.admin.generateLink({
      email: recoveryEmail,
      options: {
        redirectTo: recoveryRedirectWithTestIntent(recoveryEmail),
      },
      type: "recovery",
    });
    expect(generated.error).toBeNull();
    const tokenHash = generated.data.properties?.hashed_token;
    expect(tokenHash).toBeTruthy();
    if (!tokenHash) throw new Error("recovery_token_hash_missing");
    const actionLink = new URL(recoveryRedirectWithTestIntent(recoveryEmail));
    actionLink.hash = new URLSearchParams({
      token_hash: tokenHash,
      type: "recovery",
    }).toString();

    await page.goto(`${baseUrl}/login`);
    const loginForm = page.locator("form");
    await loginForm.locator('input[name="email"]').fill(fixture.ownerEmail);
    await loginForm
      .locator('input[name="password"][autocomplete="current-password"]')
      .fill(fixture.ownerPassword);
    await loginForm.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(
      new RegExp(
        `/o/${fixture.organizationId}(?:/e/${fixture.ensembleId})?$`,
        "u",
      ),
    );

    await page.goto(actionLink.toString());
    await expect(
      page.getByRole("button", { name: "Continue securely" }),
    ).toBeVisible();
    // Opening or reloading the Choirspace boundary is deliberately inert. The
    // same token must still work once the recipient explicitly continues.
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Continue securely" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue securely" }).click();
    await expect(page).toHaveURL(`${baseUrl}/reset-password`);
    await expect(
      page.locator('input[name="password"][autocomplete="new-password"]'),
    ).toBeVisible();
  } finally {
    if (recoveryUserId) {
      const removed = await service.auth.admin.deleteUser(recoveryUserId);
      expect(removed.error).toBeNull();
    }
  }
});
