import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { validateInstallation } from "../lib/installation-config.mjs";
import { applicationProjectUrl, siteOrigin } from "../lib/supabase/project-target.mjs";
import { hostedConnection } from "./lib/operator-database.mjs";
import { ownerInput } from "./lib/first-owner.mjs";
import { approvedWorkerProject, validateTarget } from "./lib/project-guard.mjs";

// All examples are generated and validated offline. Never contact these hosts.
const ref = randomBytes(10).toString("hex");
const other = randomBytes(10).toString("hex");
const host = "https://" + ref + ".supabase.co";
const site = "https://choir.example.org";
const env = {
  NEXT_PUBLIC_SITE_URL: site,
  NEXT_PUBLIC_SUPABASE_URL: host,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_" + randomBytes(24).toString("base64url"),
  EXPECTED_SUPABASE_PROJECT_REF: ref,
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_" + randomBytes(24).toString("base64url"),
  CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
};
const config = validateInstallation(env);
const local = { ...env, EXPECTED_SUPABASE_PROJECT_REF: "local",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:29511" };
const input = ["--email", "Choir@example.invalid", "--name", "Example Director"];

test("one public origin, one project, optional integrations absent", () => {
  assert.deepEqual(config, { url: host, site, warnings: [config.warnings[0]] });
  assert.equal(validateInstallation(local).url, local.NEXT_PUBLIC_SUPABASE_URL);
  assert.equal(applicationProjectUrl(host + "/rest/v1/", ref), host);
  assert.equal(siteOrigin(site + "/"), site);
  assert.doesNotThrow(() => validateTarget(host, ref));
  assert.equal(approvedWorkerProject(env, ref), false);
  assert.equal(approvedWorkerProject({ ...env, CHOIRSPACE_WORKER_PROJECT_REF: ref }, ref), true);
  assert.equal(validateInstallation({ ...env, OPERATOR_NAME: "Example", OPERATOR_CONTACT_EMAIL: "office@example.org",
    OPERATOR_LEGAL_URL: site + "/legal", OPERATOR_PRIVACY_URL: site + "/privacy" }).warnings.length, 0);
});

test("reject missing configuration, placeholder targets and malformed origins", () => {
  for (const key of Object.keys(env)) {
    assert.throws(() => validateInstallation({ ...env, [key]: undefined }), /configuration is incomplete/u);
  }
  for (const origin of ["http://choir.example.org", site + "#x", site + "?x", site + "/app",
    "https://user@choir.example.org", "//example.org", " http://localhost:3000", "file:///tmp"]) {
    assert.throws(() => siteOrigin(origin), /NEXT_PUBLIC_SITE_URL/u);
  }
  for (const [url, expected] of [[host, other], [host + "/storage", ref], [host + ":1234", ref],
    [host + ".example.org", ref], [host.replace("https:", "http:"), ref],
    ["https://yourprojectreference.supabase.co", "yourprojectreference"],
    [local.NEXT_PUBLIC_SUPABASE_URL, ref]]) {
    assert.throws(() => applicationProjectUrl(url, expected), /Supabase|SUPABASE/u);
  }
  assert.throws(() => validateInstallation({ ...local, NEXT_PUBLIC_SITE_URL: site }), /loopback/u);
  assert.throws(() => validateInstallation({ ...env, SUPABASE_URL: local.NEXT_PUBLIC_SUPABASE_URL }), /SUPABASE/u);
});

test("configuration errors never contain credential values", () => {
  const jwt = (role) => ["eyJhbGciOiJub25lIn0", Buffer.from(JSON.stringify({ role })).toString("base64url"),
    randomBytes(8).toString("hex")].join(".");
  const anon = jwt("anon");
  const server = jwt("service_role");
  assert.doesNotThrow(() => validateInstallation({ ...env, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: server }));
  for (const override of [
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY },
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: server },
    { NEXT_PUBLIC_SUPABASE_ANON_KEY: server },
    { NEXT_PUBLIC_VALUE: env.CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY },
    { NEXT_PUBLIC_SERVICE_ROLE: anon },
    { SUPABASE_SERVICE_ROLE_KEY: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
    { SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY + "\n" },
    { CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64") },
    { CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY: env.CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY + " " },
    { NEXT_PUBLIC_SITE_URL: site + "/?token=" + server },
  ]) {
    assert.throws(() => validateInstallation({ ...env, ...override }), (error) =>
      error.message.startsWith("Choirspace configuration") &&
      ![env.SUPABASE_SERVICE_ROLE_KEY, env.CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY, server, anon]
        .some((value) => error.message.includes(value)));
  }
});

test("invalid optional settings fail before deployment", () => {
  for (const [key, value] of Object.entries({
    CHOIRSPACE_WRITE_FREEZE: "yes", MUSICXML_PLAYBACK_ROLLOUT: "preview",
    MUSICXML_SCORE_FOLLOWING_ROLLOUT: "preview", CHOIR_INVITATION_EXPIRY_HOURS: "169",
    OPERATOR_CONTACT_EMAIL: "x", OPERATOR_LEGAL_URL: "http://example.org", OPERATOR_PRIVACY_URL: site + "?contact=yes",
  })) assert.throws(() => validateInstallation({ ...env, [key]: value }), new RegExp(key, "u"));
});

test("owner setup requires project confirmation, canonical environment and valid input", () => {
  const args = [...input, "--project", ref];
  const normalized = { email: "choir@example.invalid", name: "Example Director", resend: false };
  assert.deepEqual(ownerInput(["--", ...args], config, env), normalized);
  assert.deepEqual(ownerInput(input, validateInstallation(local), local), normalized);
  assert.throws(() => ownerInput(input, config, env), /--project/u);
  assert.throws(() => ownerInput([...input, "--project", other], config, env), /--project/u);
  assert.throws(() => ownerInput(args, config, { ...env, VERCEL_ENV: "preview" }), /preview/u);
  assert.throws(() => ownerInput(args, config, { ...env, CHOIRSPACE_WRITE_FREEZE: "1" }), /freeze/u);
  assert.throws(() => ownerInput(args, { ...config, site: local.NEXT_PUBLIC_SITE_URL }, env), /matching/u);
  assert.throws(() => ownerInput(["--email", "invalid"], config, env), /valid email/u);
  assert.throws(() => ownerInput(["--email", input[1], "--name", "x\nx"], config, env), /display name/u);
  assert.throws(() => ownerInput([...args, "--password", randomBytes(32).toString("hex")], config, env), /Use pnpm/u);
});

test("operator DB requires the exact project, TLS-compatible connection mode and no overrides", () => {
  const random = randomBytes(24).toString("hex");
  const direct = "postgresql://postgres:" + random + "@db." + ref + ".supabase.co:5432/postgres";
  const pool = "postgres://postgres." + ref + ":" + random + "@aws-0-region.pooler.supabase.com:5432/postgres";
  for (const url of [direct, pool]) {
    assert.doesNotThrow(() => hostedConnection(url, ref));
    for (const unsafe of [url + "?sslmode=disable", url + "#x", url.replace(":5432/", ":6543/"),
      url.replace(ref, other), url.replace(".supabase.", ".example."), url.replace(random, "")]) {
      assert.throws(() => hostedConnection(unsafe, ref), (error) => !error.message.includes(random));
    }
  }
});
