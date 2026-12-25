import { testLogin } from "./fixture-logins";
import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const baseUrl = process.env.OFFLINE_MEDIA_E2E_BASE_URL ?? "http://127.0.0.1:3199";
const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (!["127.0.0.1", "localhost"].includes(new URL(baseUrl).hostname) ||
    !["127.0.0.1", "localhost"].includes(new URL(supabaseUrl).hostname)) {
  throw new Error("logout_regression_requires_local_services");
}
const organizationId = "00000000-0000-0000-0000-000000000001";
const email = "offline-media-owner@example.invalid";
const password = testLogin("owner");

test("ordinary logout expires retired project cookies on the retained origin", async ({ context }) => {
  const names = ["sb-retired-auth-token.0", "sb-retired-auth-token.1", "sb-retired-auth-token-code-verifier"];
  await context.addCookies([...names, "locale-choice"].map(name => ({ name, value: "synthetic", url: baseUrl })));
  const response = await context.request.post(baseUrl + "/logout", {
    headers: { Origin: baseUrl }, maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  const remaining = (await context.cookies(baseUrl)).map(cookie => cookie.name);
  expect(remaining).toContain("locale-choice");
  expect(remaining.filter(name => names.includes(name))).toEqual([]);
});

test("GET and cross-site POST cannot log out; same-origin cleanup preserves another device", async ({ page, context }) => {
  test.setTimeout(90_000);
  const otherDevice = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  expect((await otherDevice.auth.signInWithPassword({ email, password })).error).toBeNull();
  try {
    await context.addCookies([{ name: "choirspace-locale", value: "en", url: baseUrl }]);
    await page.goto(`${baseUrl}/login`);
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"][autocomplete="current-password"]').fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(new RegExp(`/o/${organizationId}`));

    expect((await page.request.get(`${baseUrl}/logout`)).status()).toBe(405);
    for (const suffix of ["", "?recoveryInvalid=true"]) {
      expect((await page.request.post(`${baseUrl}/logout${suffix}`, {
        headers: { Origin: "https://attacker.invalid" },
      })).status()).toBe(403);
    }
    await page.goto(`${baseUrl}/logout?recoveryInvalid=true`);
    await expect(page).toHaveURL(`${baseUrl}/logout/confirm`);
    await expect(page.getByRole("button", { name: "Sign out and return to login" })).toBeVisible();
    // Visiting confirmation has not changed Auth cookies or revoked this session.
    await page.goto(`${baseUrl}/o/${organizationId}`);
    await expect(page).toHaveURL(new RegExp(`/o/${organizationId}`));
    await page.goto(`${baseUrl}/logout/confirm`);
    await page.getByRole("button", { name: "Sign out and return to login" }).click();
    await expect(page).toHaveURL(`${baseUrl}/login?authError=recoverySessionInvalid`);
    await page.goto(`${baseUrl}/o/${organizationId}`);
    await expect(page).toHaveURL(/\/login/u);
    expect((await otherDevice.auth.refreshSession()).error).toBeNull();
  } finally {
    await otherDevice.auth.signOut({ scope: "local" });
  }
});
