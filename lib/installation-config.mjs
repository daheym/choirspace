// Shared by Next's server-side configuration and the operator commands.
// Validation is offline. No error may interpolate environment values.
import { applicationProjectUrl, loopback, siteOrigin } from "./supabase/project-target.mjs";
import { serviceRoleCredentialIssue } from "./supabase/service-role-credential.mjs";

function legacyRole(key) {
  if (!/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/u.test(key)) return null;
  try {
    // Format check only. Authentication is always done by Supabase.
    return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8")).role;
  } catch {
    return null;
  }
}

export function validateInstallation(env) {
  const issues = [];
  const warnings = [];
  let url;
  let site;
  const expected = env.EXPECTED_SUPABASE_PROJECT_REF;
  const browserKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const secret = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env.NEXT_PUBLIC_SUPABASE_URL) {
    issues.push("Set NEXT_PUBLIC_SUPABASE_URL to the Supabase Project URL.");
  } else {
    try {
      url = applicationProjectUrl(env.NEXT_PUBLIC_SUPABASE_URL, expected);
      if (env.SUPABASE_URL && applicationProjectUrl(env.SUPABASE_URL, expected) !== url) {
        issues.push("SUPABASE_URL must match NEXT_PUBLIC_SUPABASE_URL.");
      }
    } catch (error) {
      issues.push(error.message);
    }
  }

  try {
    site = siteOrigin(env.NEXT_PUBLIC_SITE_URL);
    if (url && loopback(new URL(url).hostname) && !loopback(new URL(site).hostname)) {
      issues.push("A public site cannot use a loopback Supabase project.");
    }
  } catch (error) {
    issues.push(error.message);
  }

  if (!browserKey || (!/^sb_publishable_[\w-]{16,}$/u.test(browserKey) && legacyRole(browserKey) !== "anon")) {
    issues.push("Use a publishable key in NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Never use a secret or service-role key.");
  }
  if (env.NEXT_PUBLIC_SUPABASE_ANON_KEY && legacyRole(env.NEXT_PUBLIC_SUPABASE_ANON_KEY) !== "anon"
      && env.NEXT_PUBLIC_SUPABASE_ANON_KEY !== browserKey) {
    issues.push("Remove NEXT_PUBLIC_SUPABASE_ANON_KEY when using a publishable key.");
  }
  if (serviceRoleCredentialIssue(secret) || (!/^sb_secret_[\w-]{16,}$/u.test(secret) && legacyRole(secret) !== "service_role")) {
    issues.push("Set SUPABASE_SERVICE_ROLE_KEY to the server-only secret key or legacy service-role key.");
  }
  if (Object.entries(env).some(([name, value]) => name.startsWith("NEXT_PUBLIC_") && value &&
      (value === secret || value === env.CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY ||
       /^sb_secret_/u.test(value) || legacyRole(value) === "service_role" ||
       /(?:SECRET|PRIVATE|SERVICE_ROLE|DATABASE_URL|PASSWORD|ENCRYPTION_KEY)/u.test(name)))) {
    issues.push("Remove server credentials from NEXT_PUBLIC_ variables and rotate any that were deployed.");
  }

  const calendarKey = env.CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY || "";
  const bytes = Buffer.from(calendarKey, "base64");
  if (bytes.length !== 32 || bytes.toString("base64") !== calendarKey || new Set(bytes).size < 2) {
    issues.push("Set CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY using pnpm setup:key and preserve it across upgrades.");
  }
  if (env.CHOIR_INVITATION_EXPIRY_HOURS && !/^(?:[1-9]|[1-9]\d|1[0-5]\d|16[0-8])$/u.test(env.CHOIR_INVITATION_EXPIRY_HOURS)) {
    issues.push("CHOIR_INVITATION_EXPIRY_HOURS must be an integer from 1 to 168.");
  }
  for (const [name, allowed] of [
    ["MUSICXML_PLAYBACK_ROLLOUT", ["general", "disabled"]],
    ["MUSICXML_SCORE_FOLLOWING_ROLLOUT", ["general", "admin_preview", "disabled"]],
    ["CHOIRSPACE_WRITE_FREEZE", ["0", "1"]],
  ]) {
    if (env[name] !== undefined && !allowed.includes(env[name])) issues.push(name + " must be one of " + allowed.join(", ") + ".");
  }
  if (env.OPERATOR_CONTACT_EMAIL && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(env.OPERATOR_CONTACT_EMAIL)) {
    issues.push("OPERATOR_CONTACT_EMAIL must be a public contact email address.");
  }
  for (const name of ["OPERATOR_LEGAL_URL", "OPERATOR_PRIVACY_URL"]) {
    if (!env[name]) continue;
    const link = URL.parse(env[name]);
    if (link?.protocol !== "https:" || link.username || link.password || link.search || link.hash) {
      issues.push(name + " must be a public HTTPS page without credentials, a query or a fragment.");
    }
  }
  if (!env.OPERATOR_CONTACT_EMAIL || !env.OPERATOR_NAME || !env.OPERATOR_PRIVACY_URL ||
      (!env.OPERATOR_ADDRESS && !env.OPERATOR_LEGAL_URL)) {
    warnings.push("Review public operator details and privacy information before inviting members.");
  }
  if (issues.length) throw new Error("Choirspace configuration is incomplete.\n- " + issues.join("\n- "));
  return Object.freeze({ url, site, warnings });
}
