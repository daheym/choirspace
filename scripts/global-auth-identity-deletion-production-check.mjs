// Phase 4.5: the production-capable global Auth identity deletion worker.
//
// Batch B built the worker and proved its protocol. Batch C put reconciliation
// in front of it and left one thing open, in writing: nothing production-capable
// executed it. Phase 4.5 closes that, and this suite proves the closure rather
// than describing it.
//
// It has five layers, and only the third needs a live stack:
//
//   1. the target guard -- every refusal the production runner must make,
//      decided from a plain environment object, with no I/O of any kind. This is
//      what makes "the example project is structurally refused"
//      provable without ever addressing that project;
//   2. the boundaries -- one Auth Admin deletion call site, no shipped surface
//      that can reach the worker, exactly one workflow execution host, no
//      SQL-side deletion path, and exactly one aggregate-only migration;
//   3. the real remote transport -- the production runner, executed as the
//      GitHub Action executes it, against a local Supabase over HTTP and
//      PostgREST RPC, deleting a real local GoTrue identity. No docker exec, no
//      psql, and no NEXT_PUBLIC_ configuration reaches the runner's environment;
//   4. the gates -- the runner's behaviour when the flag is off, the project is
//      wrong, or the credential is missing, each executed as a child process;
//   5. the queue semantics the production transport must preserve -- grace,
//      membership, invitation, departinganization, claim races, stale claims and
//      exhaustion.
//
// Local stack only. Nothing here contacts a hosted project, and the two hosted
// project refs appear solely as values a guard is asked to refuse.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

import {
  BATCH_SIZE_VARIABLE,
  DEFAULT_BATCH_SIZE,
  DeletionWorkerTargetError,
  EXECUTION_FLAG,
  EXPECTED_PROJECT_REF_VARIABLE,
  LOCAL_PROJECT_REF,
  MAX_BATCH_SIZE,
  TEST_MODE_FLAG,
  resolveDeletionWorkerTarget,
  resolveSupabaseProjectRef,
} from "./global-auth-identity-deletion-target.mjs";
import { loadGlobalIdentityDeletionWorker } from "./global-auth-identity-deletion-worker-loader.mjs";

import { disposableAuthStack } from "./lib/disposable-target.mjs";

const { container: CONTAINER, status } = disposableAuthStack();
const RUNNER = "scripts/run-global-auth-identity-deletion-remote.mjs";
const LOCAL_RUNNER = "scripts/run-global-auth-identity-deletion.mjs";
const WORKER_MODULE = "lib/privileged/global-identity-deletion.ts";
const WORKFLOW = ".github/workflows/database-rls-regression.yml";
const SERVICE_CONFIG = "lib/supabase/service-config.ts";
const SERVICE_CREDENTIAL = "lib/supabase/service-role-credential.mjs";
import { baseline, functionSql } from "./lib/schema-contract.mjs";

const LOCAL_API_URL = status.API_URL;
const LOCAL_SERVICE_ROLE_KEY = status.SERVICE_ROLE_KEY;
const LOCAL_ANON_KEY = status.PUBLISHABLE_KEY;

let checkCount = 0;
let failures = 0;

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8").replace(/\r\n/gu, "\n");
}

function withoutComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//gu, "")
    .replace(/^\s*\/\/.*$/gmu, "");
}

function check(name, run) {
  try {
    run();
    checkCount += 1;
    console.log(`PASS  ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL  ${name}\n      ${error.message}`);
  }
}

async function asyncCheck(name, run) {
  try {
    await run();
    checkCount += 1;
    console.log(`PASS  ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL  ${name}\n      ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// 1. The target guard. No I/O, no network, no project contacted.
// ---------------------------------------------------------------------------

import { exampleProjectRef, placeholderProjectRef } from "./lib/project-guard.mjs";
const workerProjectRef = "zzzzzzzzzzzzzzzzzzzz";
const PRODUCTION_URL = `https://${workerProjectRef}.supabase.co`;
const LEGACY_URL = `https://${exampleProjectRef}.supabase.co`;

function productionEnv(overrides = {}) {
  const env = {
    [EXECUTION_FLAG]: "true",
    CHOIRSPACE_WORKER_PROJECT_REF: workerProjectRef,
    [EXPECTED_PROJECT_REF_VARIABLE]: workerProjectRef,
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key-placeholder",
    SUPABASE_URL: PRODUCTION_URL,
    ...overrides,
  };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete env[key];
  }
  return env;
}

function expectRefusal(label, env, reason, options) {
  let thrown = null;
  try {
    resolveDeletionWorkerTarget(env, options);
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown, `${label}: the guard accepted a target it must refuse`);
  assert.ok(
    thrown instanceof DeletionWorkerTargetError,
    `${label}: refusal was not a target error (${thrown?.name})`,
  );
  assert.equal(thrown.reason, reason, `${label}: unexpected refusal reason`);
}

check("the approved Choirspace target resolves", () => {
  const target = resolveDeletionWorkerTarget(productionEnv());
  assert.equal(target.projectRef, workerProjectRef);
  assert.equal(target.mode, "production");
  assert.equal(target.executionEnabled, true);
  assert.equal(target.batchSize, DEFAULT_BATCH_SIZE);
  // The frozen description is what the runner prints into a workflow log.
  assert.doesNotMatch(
    JSON.stringify(target),
    /service-role-key-placeholder|SERVICE_ROLE/u,
    "the target description carries a credential",
  );
  assert.throws(() => {
    "use strict";
    target.projectRef = exampleProjectRef;
  });
});

check("the example project is structurally refused", () => {
  // As the configured target, as the expected target, and as both at once --
  // including in test mode, which relaxes nothing here.
  expectRefusal(
    "legacy configured and expected",
    productionEnv({
      [EXPECTED_PROJECT_REF_VARIABLE]: exampleProjectRef,
      SUPABASE_URL: LEGACY_URL,
    }),
    "protected_legacy_project_refused",
  );
  expectRefusal(
    "legacy configured only",
    productionEnv({ SUPABASE_URL: LEGACY_URL }),
    "protected_legacy_project_refused",
  );
  expectRefusal(
    "legacy expected only",
    productionEnv({ [EXPECTED_PROJECT_REF_VARIABLE]: exampleProjectRef }),
    "protected_legacy_project_refused",
  );
  expectRefusal(
    "legacy under test mode",
    productionEnv({
      [EXPECTED_PROJECT_REF_VARIABLE]: exampleProjectRef,
      [TEST_MODE_FLAG]: "true",
      SUPABASE_URL: LEGACY_URL,
    }),
    "protected_legacy_project_refused",
  );

  expectRefusal("second placeholder", productionEnv({
    CHOIRSPACE_WORKER_PROJECT_REF: placeholderProjectRef,
    [EXPECTED_PROJECT_REF_VARIABLE]: placeholderProjectRef,
    SUPABASE_URL: `https://${placeholderProjectRef}.supabase.co`,
  }), "protected_legacy_project_refused");
  expectRefusal("missing pin", productionEnv({
    CHOIRSPACE_WORKER_PROJECT_REF: undefined,
  }), "unapproved_production_project_ref");
});

check("an arbitrary Supabase project is refused even when named consistently", () => {
  const arbitrary = "abcdefghijklmnopqrst";
  expectRefusal(
    "arbitrary hosted project",
    productionEnv({
      [EXPECTED_PROJECT_REF_VARIABLE]: arbitrary,
      SUPABASE_URL: `https://${arbitrary}.supabase.co`,
    }),
    "unapproved_production_project_ref",
  );
});

check("a mismatch between the configured and expected project is refused", () => {
  expectRefusal(
    "mismatch",
    productionEnv({ [EXPECTED_PROJECT_REF_VARIABLE]: "abcdefghijklmnopqrst" }),
    "project_ref_mismatch",
  );
});

check("a missing expected project ref is refused rather than inferred", () => {
  for (const value of [undefined, "", "   "]) {
    expectRefusal(
      `expected ref ${JSON.stringify(value)}`,
      productionEnv({ [EXPECTED_PROJECT_REF_VARIABLE]: value }),
      "missing_expected_project_ref",
    );
  }
});

check("loopback is refused for a production runner unless test mode is explicit", () => {
  expectRefusal(
    "loopback without test mode",
    productionEnv({
      [EXPECTED_PROJECT_REF_VARIABLE]: LOCAL_PROJECT_REF,
      SUPABASE_URL: LOCAL_API_URL,
    }),
    "loopback_target_requires_test_mode",
  );

  // Test mode is not a general relaxation: it *only* permits loopback, and a
  // hosted target under test mode is refused.
  expectRefusal(
    "hosted under test mode",
    productionEnv({ [TEST_MODE_FLAG]: "true" }),
    "test_mode_requires_loopback_target",
  );

  const local = resolveDeletionWorkerTarget(
    productionEnv({
      [EXPECTED_PROJECT_REF_VARIABLE]: LOCAL_PROJECT_REF,
      [TEST_MODE_FLAG]: "true",
      SUPABASE_URL: LOCAL_API_URL,
    }),
  );
  assert.equal(local.mode, "test");
  assert.equal(local.projectRef, LOCAL_PROJECT_REF);
});

check("test mode has exact-string semantics", () => {
  for (const value of ["1", "TRUE", "yes", "True", " true"]) {
    expectRefusal(
      `test mode ${JSON.stringify(value)}`,
      productionEnv({
        [EXPECTED_PROJECT_REF_VARIABLE]: LOCAL_PROJECT_REF,
        [TEST_MODE_FLAG]: value,
        SUPABASE_URL: LOCAL_API_URL,
      }),
      "loopback_target_requires_test_mode",
    );
  }
});

check("a missing service role key is refused", () => {
  for (const value of [undefined, "", "  "]) {
    expectRefusal(
      `key ${JSON.stringify(value)}`,
      productionEnv({ SUPABASE_SERVICE_ROLE_KEY: value }),
      "missing_service_role_key",
    );
  }
});

check("a missing or unrecognizable Supabase URL is refused", () => {
  expectRefusal(
    "no url",
    productionEnv({ SUPABASE_URL: undefined }),
    "missing_supabase_url",
  );
  expectRefusal(
    "not a url",
    productionEnv({ SUPABASE_URL: "not-a-url" }),
    "malformed_supabase_url",
  );
  expectRefusal(
    "unknown host",
    productionEnv({ SUPABASE_URL: "https://example.invalid" }),
    "unrecognized_supabase_host",
  );
  // A hosted project must be reached over TLS. Plain http to a real project ref
  // would leak the service role key.
  expectRefusal(
    "plaintext hosted project",
    productionEnv({ SUPABASE_URL: `http://${workerProjectRef}.supabase.co` }),
    "unsupported_supabase_protocol",
  );
});

check("the deletion flag is enforced with exact-string semantics", () => {
  for (const value of [undefined, "", "false", "1", "TRUE", "True", " true"]) {
    expectRefusal(
      `flag ${JSON.stringify(value)}`,
      productionEnv({ [EXECUTION_FLAG]: value }),
      "global_auth_identity_deletion_disabled",
    );
  }

  // Reporting the gate instead of enforcing it never softens another refusal.
  const reported = resolveDeletionWorkerTarget(
    productionEnv({ [EXECUTION_FLAG]: "false" }),
    { requireExecutionFlag: false },
  );
  assert.equal(reported.executionEnabled, false);
  expectRefusal(
    "legacy under a reported gate",
    productionEnv({ [EXECUTION_FLAG]: "false", SUPABASE_URL: LEGACY_URL }),
    "protected_legacy_project_refused",
    { requireExecutionFlag: false },
  );
});

check("the batch is bounded and cannot be raised by configuration", () => {
  const at = (value) =>
    resolveDeletionWorkerTarget(productionEnv({ [BATCH_SIZE_VARIABLE]: value }))
      .batchSize;

  assert.equal(at(""), DEFAULT_BATCH_SIZE);
  assert.equal(at("1"), 1);
  assert.equal(at(String(MAX_BATCH_SIZE)), MAX_BATCH_SIZE);
  assert.equal(at("999"), MAX_BATCH_SIZE, "the hard ceiling was raised");
  assert.ok(DEFAULT_BATCH_SIZE <= MAX_BATCH_SIZE && MAX_BATCH_SIZE <= 25);

  expectRefusal(
    "zero batch",
    productionEnv({ [BATCH_SIZE_VARIABLE]: "0" }),
    "batch_size_out_of_range",
  );
  for (const value of ["-1", "ten", "1.5", "0x10"]) {
    expectRefusal(
      `batch ${JSON.stringify(value)}`,
      productionEnv({ [BATCH_SIZE_VARIABLE]: value }),
      "malformed_batch_size",
    );
  }
  // Surrounding whitespace is a configuration accident, not a hostile value.
  assert.equal(at(" 10 "), 10);
});

check("project refs are resolved from the URL, never assumed", () => {
  assert.equal(
    resolveSupabaseProjectRef(PRODUCTION_URL).projectRef,
    workerProjectRef,
  );
  assert.equal(resolveSupabaseProjectRef(LOCAL_API_URL).loopback, true);
  assert.equal(resolveSupabaseProjectRef("http://localhost:54321").loopback, true);
  // A lookalike host is not the project. Neither is a subdomain of it.
  for (const url of [
    `https://${workerProjectRef}.supabase.co.example.invalid`,
    `https://evil.${workerProjectRef}.supabase.co`,
    "https://supabase.co",
  ]) {
    assert.throws(() => resolveSupabaseProjectRef(url), undefined, url);
  }
});

// ---------------------------------------------------------------------------
// 2. Boundaries.
// ---------------------------------------------------------------------------

function* sourceFiles(root) {
  for (const entry of readdirSync(root)) {
    const full = path.join(root, entry);
    if (statSync(full).isDirectory()) {
      yield* sourceFiles(full);
      continue;
    }
    if (/\.(?:ts|tsx|mjs|js)$/u.test(entry)) yield full;
  }
}

const SHIPPED_ROOTS = ["app", "components", "lib", "types", "config", "i18n"];

const TYPE_DECLARATION_FILES = new Set([
  "types/database.ts",
  "types/database.generated.ts",
]);

check("the Auth Admin deletion API has one production path and named test cleanup", () => {
  // The exhaustive repository-wide inventory belongs to
  // scripts/global-auth-deletion-gate-check.mjs, which owns that allowlist.
  // What is asserted here is the property Phase 4.5 must not have changed: the
  // production runner did not become a second call site.
  const runner = withoutComments(read(RUNNER));
  assert.doesNotMatch(
    runner,
    /admin\s*\.\s*deleteUser|auth\.admin/u,
    "the production runner implements Auth deletion itself",
  );
  assert.doesNotMatch(
    read(WORKFLOW),
    /deleteUser|auth\.admin|createClient/u,
    "the workflow implements Auth deletion itself",
  );

  const callers = [];
  for (const root of [...SHIPPED_ROOTS, "scripts"]) {
    for (const file of sourceFiles(root)) {
      const normalized = file.split(path.sep).join("/");
      const source = withoutComments(read(file));
      if (/await\s+[\w.()]*\.auth\.admin\.deleteUser\s*\(/u.test(source)) {
        callers.push(normalized);
      }
    }
  }
  assert.deepEqual(callers.sort(), [
    WORKER_MODULE,
    "scripts/invitation-password-auth-check.mjs",
    "scripts/password-recovery-session-check.mjs",
    "scripts/storage-objects-e2e-check.mjs",
    "scripts/storage-operation-gate-check.mjs",
  ].sort());
  for (const cleanup of callers.filter((caller) => caller !== WORKER_MODULE)) {
    const source = read(cleanup);
    assert.match(source, /finally\s*\{/u, `${cleanup} cleanup must run in finally`);
    assert.match(source, /disposableAuthStack\(\)/u, `${cleanup} must verify the local project`);
    const mediaTest = cleanup === "scripts/storage-objects-e2e-check.mjs" ||
      cleanup === "scripts/storage-operation-gate-check.mjs";
    if (mediaTest) assert.match(source, /prepareOfflineMediaFixture\(\)/u);
    else assert.match(source, /--confirm-disposable-auth-stack=AUTH-SESSION-TESTS/u);
    const targets = [...withoutComments(source).matchAll(/\.auth\.admin\.deleteUser\s*\(([^)]*)\)/gu)];
    assert.deepEqual(targets.map((call) => call[1]), [mediaTest ? "intruderId" : "userId"],
      `${cleanup} may delete only its generated disposable test identity`);
  }
});

check("no shipped application surface can reach the worker or the runner", () => {
  const offenders = [];
  for (const root of SHIPPED_ROOTS) {
    for (const file of sourceFiles(root)) {
      const normalized = file.split(path.sep).join("/");
      if (normalized === WORKER_MODULE) continue;
      // The two database type files necessarily name every RPC that exists --
      // the generated one mechanically, the hand-maintained one because an RPC
      // absent from it cannot be called at all. Both are declaration-only, a
      // property scripts/global-auth-deletion-gate-check.mjs asserts, so
      // neither is a surface that could return a value to anybody.
      if (TYPE_DECLARATION_FILES.has(normalized)) continue;
      const body = withoutComments(read(file));
      for (const forbidden of [
        "global-identity-deletion",
        "runGlobalAuthIdentityDeletionBatch",
        "run-global-auth-identity-deletion",
        "CHOIRSPACE_WORKER_PROJECT_REF",
        EXECUTION_FLAG,
        "claim_auth_identity_deletion_batch",
        "revalidate_auth_identity_deletion_claim",
        "record_auth_identity_deletion_result",
      ]) {
        if (body.includes(forbidden)) offenders.push(`${normalized}: ${forbidden}`);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "the deployed Choirspace application must not be able to invoke, "
      + "configure, or name the global Auth deletion worker",
  );
});

check("no client component names the worker protocol or its credentials", () => {
  const offenders = [];
  for (const root of ["app", "components"]) {
    for (const file of sourceFiles(root)) {
      const source = read(file);
      if (!/^\s*["']use client["']/mu.test(source)) continue;
      const body = withoutComments(source);
      if (/SUPABASE_SERVICE_ROLE_KEY|auth_identity|claim_token|eligible_after|deleteUser/u
        .test(body)) {
        offenders.push(file.split(path.sep).join("/"));
      }
    }
  }
  assert.deepEqual(offenders, []);
});

check("no built browser bundle carries the worker, its protocol, or a service key", () => {
  const bundleRoot = ".next/static";
  if (!existsSync(bundleRoot)) {
    // Reported rather than silently skipped: this assertion is only meaningful
    // after `pnpm build`, and the Phase 4.5 validation runs the build first.
    console.log("      (no .next/static; run pnpm build to include this scan)");
    return;
  }
  const offenders = [];
  for (const file of sourceFiles(bundleRoot)) {
    const source = readFileSync(file, "utf8");
    for (const forbidden of [
      "SUPABASE_SERVICE_ROLE_KEY",
      "CHOIRSPACE_WORKER_PROJECT_REF",
      EXECUTION_FLAG,
      "claim_auth_identity_deletion_batch",
      "revalidate_auth_identity_deletion_claim",
      "record_auth_identity_deletion_result",
      "runGlobalAuthIdentityDeletionBatch",
    ]) {
      if (source.includes(forbidden)) {
        offenders.push(`${file.split(path.sep).join("/")}: ${forbidden}`);
      }
    }
  }
  assert.deepEqual(offenders, [], "a browser bundle carries the deletion worker");
});

check("the production runner needs no browser configuration", () => {
  // The point of the Phase 4.5 configuration split. A server-only execution
  // host must not have to be handed a publishable key it cannot use.
  const serviceConfig = withoutComments(read(SERVICE_CONFIG));
  assert.match(serviceConfig, /^import "server-only";/mu);
  assert.match(serviceConfig, /process\.env\.SUPABASE_URL/u);
  assert.doesNotMatch(
    serviceConfig,
    /PUBLISHABLE_KEY|ANON_KEY|getSupabaseConfig/u,
    "privileged server configuration still depends on the browser half",
  );

  for (const file of [RUNNER, "scripts/global-auth-identity-deletion-target.mjs"]) {
    assert.doesNotMatch(
      withoutComments(read(file)),
      /PUBLISHABLE_KEY|ANON_KEY/u,
      `${file} requires browser configuration`,
    );
  }
});

check("ordinary CI has no identity worker, schedule or hosted credentials", () => {
  for (const file of readdirSync(".github/workflows")) {
    const workflow = read(".github/workflows/" + file);
    assert.match(workflow, /permissions:\s+contents: read/u);
    assert.doesNotMatch(workflow, /schedule:|pull_request_target|secrets\.|GLOBAL_AUTH_IDENTITY_DELETION_ENABLED|run-global-auth-identity-deletion-remote/u);
  }
});

check("the service role key is consumed byte-exactly and rejects CR/LF/BOM", () => {
  assert.equal(
    resolveDeletionWorkerTarget(productionEnv()).projectRef,
    workerProjectRef,
  );
  for (const [label, value, reason] of [
    [
      "CR",
      "service-role-key-placeholder\r",
      "service_role_key_contains_line_break",
    ],
    [
      "LF",
      "service-role-key-placeholder\n",
      "service_role_key_contains_line_break",
    ],
    [
      "CRLF",
      "service-role-key-placeholder\r\n",
      "service_role_key_contains_line_break",
    ],
    [
      "leading BOM",
      "\uFEFFservice-role-key-placeholder",
      "service_role_key_contains_bom",
    ],
    [
      "trailing BOM",
      "service-role-key-placeholder\uFEFF",
      "service_role_key_contains_bom",
    ],
  ]) {
    expectRefusal(
      label,
      productionEnv({ SUPABASE_SERVICE_ROLE_KEY: value }),
      reason,
    );
  }

  const targetSource = withoutComments(
    read("scripts/global-auth-identity-deletion-target.mjs"),
  );
  const serviceSource = withoutComments(read(SERVICE_CONFIG));
  assert.match(targetSource, /serviceRoleCredentialIssue/u);
  assert.match(serviceSource, /serviceRoleCredentialIssue/u);
  assert.doesNotMatch(
    targetSource,
    /trimmed\(env\.SUPABASE_SERVICE_ROLE_KEY\)/u,
    "the target guard still normalizes the key before destructive use",
  );
  assert.match(
    read(SERVICE_CREDENTIAL),
    /service_role_key_contains_line_break/u,
  );
  assert.match(
    read(SERVICE_CREDENTIAL),
    /service_role_key_contains_bom/u,
  );
});

check("the installed preflight is read-only and the service APIs are narrowly granted", () => {
  const service = baseline;
  for (const wrapper of [
    "public.claim_auth_identity_deletion_batch",
    "public.revalidate_auth_identity_deletion_claim",
    "public.record_auth_identity_deletion_result",
  ]) {
    const grants = service.split("\n").filter(line =>
      line.startsWith("GRANT EXECUTE ON FUNCTION " + wrapper + "("));
    assert.equal(grants.length, 1);
    assert.ok(grants[0].endsWith(" TO service_role;"));
  }
  assert.match(service, /GRANT SELECT ON TABLE public\.organization_memberships TO service_role;/u);
  assert.doesNotMatch(service, /GRANT .*(?:INSERT|UPDATE|DELETE).* ON TABLE public\.organization_memberships TO service_role;/u);
  const dryRunMigration = functionSql("public.get_auth_identity_deletion_dry_run_summary");
  assert.match(
    dryRunMigration,
    /private\.auth_identity_deletion_blocker\(queue_snapshot\.user_id\)/u,
  );
  assert.match(dryRunMigration, /language sql\s+stable\s+security definer/iu);
  assert.doesNotMatch(
    dryRunMigration.replace(/^\s*--.*$/gmu, ""),
    /\b(?:insert|update|delete|merge|truncate)\b/iu,
  );
});

check("nothing outside the worker decides whether an identity may be deleted", () => {
  for (const file of [RUNNER, LOCAL_RUNNER, WORKFLOW]) {
    assert.doesNotMatch(
      withoutComments(read(file)),
      /organization_memberships|choir_invitations|platform_admins|auth_identity_deletion_blocker/u,
      `${file} re-implements the authoritative blocker`,
    );
  }
});

// ---------------------------------------------------------------------------
// 3. The live sections. Local stack only.
// ---------------------------------------------------------------------------

function psql(input) {
  return spawnSync(
    "docker",
    [
      "exec", "-i", CONTAINER, "psql", "-X", "-q",
      "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres", "-At",
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      input,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    },
  );
}

function query(sql) {
  const result = psql(sql);
  assert.equal(result.status, 0, (result.stderr || result.stdout).trim());
  return result.stdout.trim();
}

// The runner's environment, built from nothing. Every inherited SUPABASE_ and
// NEXT_PUBLIC_ variable is dropped, which is itself part of the proof: a linked
// .env pointing somewhere else cannot reach the child, and the worker runs with
// no browser configuration at all.
const INHERITED_ENV_KEYS = [
  "APPDATA", "COMSPEC", "ComSpec", "HOME", "LOCALAPPDATA", "PATH", "Path",
  "PATHEXT", "SYSTEMROOT", "SystemRoot", "TEMP", "TMP", "TMPDIR", "USERPROFILE",
  "windir",
];

function runnerEnv(overrides = {}) {
  const env = {};
  for (const key of INHERITED_ENV_KEYS) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  Object.assign(env, {
    [EXECUTION_FLAG]: "true",
    [EXPECTED_PROJECT_REF_VARIABLE]: LOCAL_PROJECT_REF,
    [TEST_MODE_FLAG]: "true",
    SUPABASE_SERVICE_ROLE_KEY: overrides.SUPABASE_URL && overrides.SUPABASE_URL !== LOCAL_API_URL
      ? "service-role-key-placeholder" : LOCAL_SERVICE_ROLE_KEY,
    SUPABASE_URL: LOCAL_API_URL,
    SUPABASE_DB_CONTAINER: process.env.SUPABASE_DB_CONTAINER,
    OFFLINE_MEDIA_SUPABASE_WORKDIR: process.env.OFFLINE_MEDIA_SUPABASE_WORKDIR,
    ...overrides,
  });
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete env[key];
  }
  return env;
}

function runProductionRunner(overrides = {}, args = []) {
  const result = spawnSync(process.execPath, [RUNNER, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: runnerEnv(overrides),
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  const events = (result.stdout || "")
    .split(/\r?\n/u)
    .filter((line) => line.trim().startsWith("{"))
    .map((line) => JSON.parse(line));
  return {
    events,
    event: (name) => events.find((entry) => entry.event === name),
    status: result.status,
    stderr: result.stderr ?? "",
    stdout: result.stdout ?? "",
  };
}

async function authAdmin(method, pathname, body) {
  const response = await fetch(`${LOCAL_API_URL}/auth/v1${pathname}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      apikey: LOCAL_SERVICE_ROLE_KEY,
      authorization: `Bearer ${LOCAL_SERVICE_ROLE_KEY}`,
      "content-type": "application/json",
    },
    method,
  });
  const text = await response.text();
  return {
    body: text ? JSON.parse(text) : null,
    ok: response.ok,
    status: response.status,
  };
}

async function rpc(name, body, key = LOCAL_SERVICE_ROLE_KEY) {
  const response = await fetch(`${LOCAL_API_URL}/rest/v1/rpc/${name}`, {
    body: JSON.stringify(body),
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    method: "POST",
  });
  const text = await response.text();
  return { body: text ? JSON.parse(text) : null, status: response.status };
}

const OWNER_ID = query("select user_id from public.organization_memberships where role='owner' and status='active' order by id limit 1;");
assert.match(OWNER_ID, /^[a-f0-9-]{36}$/u, "Run this suite after the synthetic choir fixture");

// Fixture identities carry deterministic ids rather than whatever GoTrue would
// generate. That is what makes teardown exact and idempotent: a run that dies
// after deleting an identity leaves platform audit rows whose target no longer
// exists in auth.users, and only a fixed id set can still find them. GoTrue
// accepts an explicit id on admin creation, so these are real GoTrue identities
// -- never hand-written auth.users rows, which GoTrue cannot load or delete.
const FIXTURES = {
  deletable: ["c45a0000-0000-4000-8000-000000000001", "p45-deletable@example.invalid"],
  exhausted: ["c45a0000-0000-4000-8000-000000000002", "p45-exhausted@example.invalid"],
  fresh: ["c45a0000-0000-4000-8000-000000000003", "p45-fresh@example.invalid"],
  invited: ["c45a0000-0000-4000-8000-000000000004", "p45-invited@example.invalid"],
  member: ["c45a0000-0000-4000-8000-000000000005", "p45-member@example.invalid"],
  departing: ["c45a0000-0000-4000-8000-000000000006", "p45-departing@example.invalid"],
  raced: ["c45a0000-0000-4000-8000-000000000007", "p45-raced@example.invalid"],
  revalidated: ["c45a0000-0000-4000-8000-000000000008", "p45-revalidated@example.invalid"],
  stale: ["c45a0000-0000-4000-8000-000000000009", "p45-stale@example.invalid"],
};

const identityIds = new Map();
const allFixtureIds = new Set([
  ...Object.values(FIXTURES).map(([fixtureId]) => fixtureId),
]);

function uuidList(values) {
  const list = [...values];
  return list.length
    ? list.map((value) => `'${value}'::uuid`).join(",")
    : "'00000000-0000-0000-0000-000000000000'::uuid";
}

function cleanUpFixtures() {
  const ids = uuidList(allFixtureIds);
  query(`begin;
    delete from public.choir_invitations where auth_user_id in (${ids});
    delete from public.organization_memberships where user_id in (${ids});
    delete from public.profiles where id in (${ids});
    delete from private.auth_identity_evaluation_queue where user_id in (${ids});
    delete from private.identity_audit_events where target_id in (${ids});
    delete from auth.users where id in (${ids});
  commit;`);
}

// Never let a fixture worker process a queue from another test.
assert.equal(query("select count(*) from private.auth_identity_evaluation_queue;"), "0");
assert.equal(query(`select count(*) from auth.users where id in (${uuidList(allFixtureIds)});`), "0");
{
  try {
    // Identities are created through GoTrue's own Admin API, never by SQL
    // insert: a hand-written auth.users row is not loadable by GoTrue, so a SQL
    // fixture would test the worker against a state the real system never
    // produces.
    for (const [name, [fixtureId, email]] of Object.entries(FIXTURES)) {
      const created = await authAdmin("POST", "/admin/users", {
        email,
        email_confirm: true,
        id: fixtureId,
        user_metadata: { onboarding_source: "admin" },
      });
      assert.ok(created.ok, `fixture ${name}: ${JSON.stringify(created)}`);
      assert.equal(created.body.id, fixtureId, `fixture ${name}: id not honoured`);
      identityIds.set(name, created.body.id);
    }

    const id = (name) => identityIds.get(name);
    const managed = Object.keys(FIXTURES).map((name) => id(name));

    // Past the identity-creation grace the predicate measures from auth.users.
    query(`update auth.users set created_at = now() - interval '30 days'
      where id in (${uuidList(managed)});`);

    // -----------------------------------------------------------------------
    // 3a. The 24-hour grace period is database-authoritative.
    // -----------------------------------------------------------------------

    await asyncCheck("a fresh orphan is not claimable before the grace expires", async () => {
      // Enqueued with the real default stamp -- now() + the configured grace --
      // and nothing here backdates it.
      query(`select private.enqueue_orphaned_auth_identity('${id("fresh")}'::uuid);`);

      const stamped = query(`select
        (eligible_after > now())::text || ' ' ||
        (eligible_after >= now() + interval '23 hours')::text
      from private.auth_identity_evaluation_queue
      where user_id = '${id("fresh")}'::uuid;`);
      assert.equal(stamped, "true true", "the 24-hour grace stamp changed");

      const claimed = await rpc("claim_auth_identity_deletion_batch", {
        batch_limit: 50,
      });
      assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
      assert.equal(
        claimed.body.some((row) => row.claimed_user_id === id("fresh")),
        false,
        "an identity inside its grace period was claimed",
      );

      // Release anything the probe took, so later sections start clean.
      query(`update private.auth_identity_evaluation_queue
        set status = 'pending', claimed_at = null, claim_token = null,
            attempt_count = 0
        where user_id in (${uuidList(managed)});`);
    });

    await asyncCheck("an eligible orphan older than the grace is claimable", async () => {
      query(`select private.enqueue_orphaned_auth_identity('${id("deletable")}'::uuid);
      update private.auth_identity_evaluation_queue
      set eligible_after = now() - interval '1 minute'
      where user_id = '${id("deletable")}'::uuid;`);

      const claimable = query(`select count(*)::text
        from private.auth_identity_evaluation_queue
        where user_id = '${id("deletable")}'::uuid
          and status = 'pending' and eligible_after <= now();`);
      assert.equal(claimable, "1");
    });

    // -----------------------------------------------------------------------
    // 3b. The real remote transport: HTTP/RPC, no psql, real GoTrue deletion.
    // -----------------------------------------------------------------------

    await asyncCheck("the production runner deletes a real local identity over HTTP", async () => {
      for (const args of [[], ["--dryrun"], ["--execute", "--dry-run"], ["--execute", "--force"],
        ["--execute", "--limit=0"], ["--execute", "--limit=1", "--limit=2"]]) {
        const denied = runProductionRunner({}, args);
        assert.equal(denied.status, 1);
        assert.ok(denied.event("failed"));
        assert.equal(denied.event("summary"), undefined);
        assert.equal(query("select count(*)::text from auth.users where id='" + id("deletable") + "'::uuid;"), "1");
      }
      const run = runProductionRunner({}, ["--execute", "--limit=5"]);
      assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);

      const target = run.event("target");
      assert.ok(target, `no target event: ${run.stdout}`);
      assert.equal(target.mode, "test");
      assert.equal(target.projectRef, LOCAL_PROJECT_REF);
      assert.equal(target.executionEnabled, true);

      const summary = run.event("summary");
      assert.ok(summary, `no summary event: ${run.stdout}`);
      assert.equal(summary.claimed, 1, run.stdout);
      assert.equal(summary.deleted, 1, run.stdout);
      assert.equal(summary.failed, 0, run.stdout);
      assert.equal(summary.unrecorded, 0, run.stdout);

      // Gone from GoTrue's own view, not only from the table.
      const lookup = await authAdmin("GET", `/admin/users/${id("deletable")}`);
      assert.equal(lookup.status, 404, "GoTrue still knows the identity");
      assert.equal(
        query(`select count(*)::text from auth.users
          where id = '${id("deletable")}'::uuid;`),
        "0",
      );
      // The queue row cascaded away with the identity.
      assert.equal(
        query(`select count(*)::text
          from private.auth_identity_evaluation_queue
          where user_id = '${id("deletable")}'::uuid;`),
        "0",
      );
      // The private audit trail survived, actor-less and address-free.
      assert.equal(
        query(`select string_agg(distinct action, ',' order by action)
          from private.identity_audit_events
          where target_id = '${id("deletable")}'::uuid
            and actor_user_id is null
            and target_type = 'auth_user';`),
        "platform.auth_identity_deleted,platform.auth_identity_deletion_queued",
      );
      assert.equal(
        query(`select count(*)::text from private.identity_audit_events
          where target_id = '${id("deletable")}'::uuid
            and metadata::text ~ '@';`),
        "0",
        "an address reached the private audit trail",
      );
    });

    check("the runner's output carries no identifier and no credential", () => {
      const run = runProductionRunner({}, ["--dry-run"]);
      assert.equal(run.status, 0, run.stderr);
      const output = run.stdout;
      assert.doesNotMatch(output, /[0-9a-f]{8}-[0-9a-f]{4}-/iu, "a uuid was logged");
      assert.doesNotMatch(output, /@/u, "an address was logged");
      assert.ok(
        !output.includes(LOCAL_SERVICE_ROLE_KEY),
        "the service role key was logged",
      );
      assert.match(output, /"event":"dry_run"/u);
      assert.match(output, /"auth_admin_probe":"pass"/u);
      assert.match(output, /"queue_probe":"pass"/u);
      assert.match(output, /"claims":0/u);
      assert.match(output, /"deletions":0/u);
    });

    // -----------------------------------------------------------------------
    // 3c. Relationship blockers, through the production transport.
    // -----------------------------------------------------------------------

    await asyncCheck("a membership created after enqueue prevents deletion", async () => {
      query(`select private.enqueue_orphaned_auth_identity('${id("member")}'::uuid);
      update private.auth_identity_evaluation_queue
      set eligible_after = now() - interval '1 minute'
      where user_id = '${id("member")}'::uuid;
      insert into public.organization_memberships (
        id, user_id, email_normalized, display_name, role,
        status, onboarding_method, account_setup_status, approved_at
      ) values (
        'c45d0000-0000-4000-8000-000000000001'::uuid,
        '${id("member")}'::uuid, '${FIXTURES.member[1]}', 'Rejoined Person',
        'member', 'active', 'admin_created', 'ready', now()
      );`);

      const run = runProductionRunner({}, ["--execute", "--limit=5"]);
      assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);

      assert.equal(
        query(`select count(*)::text from auth.users
          where id = '${id("member")}'::uuid;`),
        "1",
        "an identity with a live membership was deleted",
      );
      // Whether the queue refused to hand it over or revalidation caught it,
      // the identity survives. Both are correct; deletion is not.
      const summary = run.event("summary");
      assert.equal(summary.deleted, 0, run.stdout);
    });

    await asyncCheck("an open invitation created after enqueue prevents deletion", async () => {
      query(`select private.enqueue_orphaned_auth_identity('${id("invited")}'::uuid);
      update private.auth_identity_evaluation_queue
      set eligible_after = now() - interval '1 minute'
      where user_id = '${id("invited")}'::uuid;
      insert into public.choir_invitations (
        id, email_normalized, display_name, intended_role,
        onboarding_method, requires_password_setup, invited_by, expires_at,
        auth_user_id, delivery_status
      ) values (
        'c45e0000-0000-4000-8000-000000000001'::uuid,
        '${FIXTURES.invited[1]}', 'Invited Person', 'member', 'admin_invite', true,
        '${OWNER_ID}'::uuid, now() + interval '7 days',
        '${id("invited")}'::uuid, 'sent'
      );`);

      const run = runProductionRunner({}, ["--execute", "--limit=5"]);
      assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
      assert.equal(
        query(`select count(*)::text from auth.users
          where id = '${id("invited")}'::uuid;`),
        "1",
        "an identity with an open invitation was deleted",
      );
      assert.equal(run.event("summary").deleted, 0, run.stdout);
    });

    await asyncCheck("a relationship created after the claim is caught by revalidation", async () => {
      // The precise race the production transport must preserve: claim, then a
      // membership appears, then the worker asks again immediately before the
      // Auth Admin call. Driven entirely over HTTP/RPC.
      query(`select private.enqueue_orphaned_auth_identity('${id("revalidated")}'::uuid);
      update private.auth_identity_evaluation_queue
      set eligible_after = now() - interval '1 minute'
      where user_id = '${id("revalidated")}'::uuid;`);

      const claimed = await rpc("claim_auth_identity_deletion_batch", {
        batch_limit: 50,
      });
      assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
      const claim = claimed.body.find(
        (row) => row.claimed_user_id === id("revalidated"),
      );
      assert.ok(claim, "the eligible identity was not claimed");

      const before = await rpc("revalidate_auth_identity_deletion_claim", {
        target_claim_token: claim.claimed_claim_token,
        target_user_id: claim.claimed_user_id,
      });
      assert.equal(before.status, 200, JSON.stringify(before.body));
      assert.equal(before.body, null, "a true orphan was refused before deletion");

      query(`insert into public.organization_memberships (
        id, user_id, email_normalized, display_name, role,
        status, onboarding_method, account_setup_status, approved_at
      ) values (
        'c45d0000-0000-4000-8000-000000000002'::uuid,
        '${id("revalidated")}'::uuid, '${FIXTURES.revalidated[1]}', 'Late Joiner',
        'member', 'active', 'admin_created', 'ready', now()
      );`);

      const after = await rpc("revalidate_auth_identity_deletion_claim", {
        target_claim_token: claim.claimed_claim_token,
        target_user_id: claim.claimed_user_id,
      });
      assert.equal(after.status, 200, JSON.stringify(after.body));
      assert.ok(
        typeof after.body === "string" && after.body.length > 0,
        "revalidation missed a relationship created after the claim",
      );

      // And the result recorder accepts the skip over the same transport.
      const recorded = await rpc("record_auth_identity_deletion_result", {
        target_claim_token: claim.claimed_claim_token,
        target_outcome: "skipped",
        target_reason_code: `skipped_${after.body}`.slice(0, 60),
        target_user_id: claim.claimed_user_id,
      });
      assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
      assert.equal(recorded.body, true);
      assert.equal(
        query(`select count(*)::text from auth.users
          where id = '${id("revalidated")}'::uuid;`),
        "1",
      );
    });

    await asyncCheck("deletion requires removal of both profile and membership", async () => {
      query(`insert into public.organization_memberships (
        id, user_id, email_normalized, display_name, role,
        status, onboarding_method, account_setup_status, approved_at
      ) values (
        'c45d0000-0000-4000-8000-000000000003'::uuid,
        '${id("departing")}'::uuid, '${FIXTURES.departing[1]}', 'Shared Person',
        'member', 'active', 'admin_created', 'ready', now()
      );
      select private.enqueue_orphaned_auth_identity('${id("departing")}'::uuid);
      update private.auth_identity_evaluation_queue
      set eligible_after = now() - interval '1 minute'
      where user_id = '${id("departing")}'::uuid;`);

      assert.equal(
        query(`select private.auth_identity_deletion_blocker('${id("departing")}'::uuid);`),
        "membership_exists",
        "the blocker no longer reports a surviving membership",
      );

      const run = runProductionRunner({}, ["--execute", "--limit=5"]);
      assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
      assert.equal(
        query(`select count(*)::text from auth.users
          where id = '${id("departing")}'::uuid;`),
        "1",
        "a departinganization identity was deleted",
      );

      // Now drop the last membership. Only then does it become deletable.
      query(`delete from public.organization_memberships
        where user_id = '${id("departing")}'::uuid;
      delete from public.profiles where id = '${id("departing")}'::uuid;
      select private.enqueue_orphaned_auth_identity('${id("departing")}'::uuid);
      update private.auth_identity_evaluation_queue
      set status = 'pending', claimed_at = null, claim_token = null,
          attempt_count = 0, eligible_after = now() - interval '1 minute'
      where user_id = '${id("departing")}'::uuid;`);

      assert.equal(
        query(`select coalesce(
          private.auth_identity_deletion_blocker('${id("departing")}'::uuid),
          'deletable');`),
        "deletable",
      );

      const final = runProductionRunner({}, ["--execute", "--limit=5"]);
      assert.equal(final.status, 0, `${final.stdout}\n${final.stderr}`);
      assert.equal(final.event("summary").deleted, 1, final.stdout);
      assert.equal(
        (await authAdmin("GET", `/admin/users/${id("departing")}`)).status,
        404,
      );
    });

    // -----------------------------------------------------------------------
    // 3d. Claim races, stale claims, exhaustion.
    // -----------------------------------------------------------------------

    await asyncCheck("two concurrent production runs cannot both delete an identity", async () => {
      query(`select private.enqueue_orphaned_auth_identity('${id("raced")}'::uuid);
      update private.auth_identity_evaluation_queue
      set status = 'pending', claimed_at = null, claim_token = null,
          attempt_count = 0, eligible_after = now() - interval '1 minute'
      where user_id = '${id("raced")}'::uuid;`);

      // Two genuinely separate processes, exactly as two overlapping workflow
      // runs would be.
      const [first, second] = await Promise.all([
        Promise.resolve().then(() => runProductionRunner({}, ["--execute", "--limit=5"])),
        Promise.resolve().then(() => runProductionRunner({}, ["--execute", "--limit=5"])),
      ]);

      for (const run of [first, second]) {
        assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
      }
      const deleted = [first, second]
        .map((run) => run.event("summary")?.deleted ?? 0)
        .reduce((total, value) => total + value, 0);
      assert.equal(deleted, 1, "the same identity was deleted twice");
      assert.equal(
        (await authAdmin("GET", `/admin/users/${id("raced")}`)).status,
        404,
      );
      // Exactly one deletion event, whichever run won.
      assert.equal(
        query(`select count(*)::text from private.identity_audit_events
          where target_id = '${id("raced")}'::uuid
            and action = 'platform.auth_identity_deleted';`),
        "1",
      );
    });

    await asyncCheck("a stale claim is recoverable by a later run", async () => {
      query(`select private.enqueue_orphaned_auth_identity('${id("stale")}'::uuid);
      update private.auth_identity_evaluation_queue
      set eligible_after = now() - interval '1 minute'
      where user_id = '${id("stale")}'::uuid;`);

      const claimed = await rpc("claim_auth_identity_deletion_batch", {
        batch_limit: 50,
      });
      assert.ok(
        claimed.body.some((row) => row.claimed_user_id === id("stale")),
        "the fixture was not claimed",
      );

      // A worker that died holding the claim: still 'claiming', never recorded.
      assert.equal(
        query(`select status from private.auth_identity_evaluation_queue
          where user_id = '${id("stale")}'::uuid;`),
        "claiming",
      );
      const abandoned = runProductionRunner({}, ["--execute", "--limit=5"]);
      assert.equal(abandoned.event("summary").claimed, 0, abandoned.stdout);

      // Age the claim past its TTL. The database releases it; no runner-side
      // retry controller is involved.
      query(`update private.auth_identity_evaluation_queue
        set claimed_at = now()
          - private.auth_identity_deletion_claim_ttl()
          - interval '1 minute'
        where user_id = '${id("stale")}'::uuid;`);

      const recovered = runProductionRunner({}, ["--execute", "--limit=5"]);
      assert.equal(recovered.status, 0, recovered.stderr);
      assert.equal(recovered.event("summary").deleted, 1, recovered.stdout);
      assert.equal(
        (await authAdmin("GET", `/admin/users/${id("stale")}`)).status,
        404,
      );
    });

    await asyncCheck("an exhausted job is never retried", async () => {
      query(`select private.enqueue_orphaned_auth_identity('${id("exhausted")}'::uuid);
      update private.auth_identity_evaluation_queue
      set status = 'pending', claimed_at = null, claim_token = null,
          eligible_after = now() - interval '1 minute',
          attempt_count = private.auth_identity_deletion_max_attempts()
      where user_id = '${id("exhausted")}'::uuid;`);

      const run = runProductionRunner({}, ["--execute", "--limit=5"]);
      assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
      assert.equal(run.event("summary").claimed, 0, run.stdout);
      assert.equal(
        query(`select count(*)::text from auth.users
          where id = '${id("exhausted")}'::uuid;`),
        "1",
      );

      // And it is visible to the operator health surface as exhausted, which is
      // the documented way back: reset, never an automatic retry.
      assert.equal(
        query(`select count(*)::text
          from private.auth_identity_evaluation_queue
          where user_id = '${id("exhausted")}'::uuid
            and attempt_count >= private.auth_identity_deletion_max_attempts();`),
        "1",
      );
    });

    // -----------------------------------------------------------------------
    // 3e. The gates, executed.
    // -----------------------------------------------------------------------

    await asyncCheck("the runner refuses to claim anything when the flag is off", async () => {
      query(`update private.auth_identity_evaluation_queue
        set status = 'pending', claimed_at = null, claim_token = null,
            attempt_count = 0, eligible_after = now() - interval '1 minute'
        where user_id = '${id("exhausted")}'::uuid;`);

      const before = query(`select attempt_count::text
        from private.auth_identity_evaluation_queue
        where user_id = '${id("exhausted")}'::uuid;`);

      for (const value of [undefined, "false", "TRUE", "1"]) {
        const run = runProductionRunner({ [EXECUTION_FLAG]: value }, ["--execute"]);
        // A deliberate refusal, not an infrastructure failure: the workflow may
        // be committed and scheduled long before activation.
        assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
        const refused = run.event("refused");
        assert.ok(refused, `no refusal for ${String(value)}: ${run.stdout}`);
        assert.equal(refused.reason, "global_auth_identity_deletion_disabled");
        assert.equal(refused.claimed, 0);
        assert.equal(run.event("summary"), undefined, "a batch ran while disabled");
      }

      // Nothing was claimed, so no attempt was consumed and no audit event was
      // written for work that was never permitted.
      assert.equal(
        query(`select attempt_count::text
          from private.auth_identity_evaluation_queue
          where user_id = '${id("exhausted")}'::uuid;`),
        before,
        "a refused run still incremented an attempt",
      );
      assert.equal(
        query(`select count(*)::text from auth.users
          where id = '${id("exhausted")}'::uuid;`),
        "1",
      );
    });

    await asyncCheck("the worker itself refuses before claiming, whatever the runner does", async () => {
      // Gate 2 and gate 3, proved against the worker module rather than the
      // runner, so that a future runner cannot become the only thing enforcing
      // the flag.
      const worker = await loadGlobalIdentityDeletionWorker();
      const previous = process.env[EXECUTION_FLAG];
      delete process.env[EXECUTION_FLAG];
      // The production port factory builds a privileged client, so it needs the
      // server-side configuration -- and only that. No publishable key is set
      // here, which is itself part of the Phase 4.5 contract.
      process.env.SUPABASE_URL = LOCAL_API_URL;
      process.env.SUPABASE_SERVICE_ROLE_KEY = LOCAL_SERVICE_ROLE_KEY;
      try {
        let claimed = 0;
        const ports = {
          claimBatch: async () => {
            claimed += 1;
            return [];
          },
          deleteAuthIdentity: async () => ({ status: "deleted" }),
          recordResult: async () => true,
          revalidateClaim: async () => null,
        };
        await assert.rejects(
          () => worker.runGlobalAuthIdentityDeletionBatch({ limit: 5, ports }),
          (error) => error.name === "GlobalAuthIdentityDeletionDisabledError",
        );
        assert.equal(claimed, 0, "the worker claimed before checking the gate");

        // And again at the Auth Admin call site: the production port re-asserts
        // both gates itself, so reaching the port directly enables nothing.
        const productionPorts = worker.createGlobalAuthIdentityDeletionPorts();
        await assert.rejects(
          () => productionPorts.deleteAuthIdentity(id("exhausted")),
          (error) => error.name === "GlobalAuthIdentityDeletionDisabledError",
        );
        assert.equal(
          query(`select count(*)::text from auth.users
            where id = '${id("exhausted")}'::uuid;`),
          "1",
        );
      } finally {
        if (previous === undefined) delete process.env[EXECUTION_FLAG];
        else process.env[EXECUTION_FLAG] = previous;
      }
    });

    await asyncCheck("the runner fails closed on a wrong or missing target", async () => {
      const cases = [
        [
          "placeholder project",
          {
            [EXPECTED_PROJECT_REF_VARIABLE]: exampleProjectRef,
            [TEST_MODE_FLAG]: undefined,
            SUPABASE_URL: LEGACY_URL,
          },
          "protected_legacy_project_refused",
        ],
        [
          "arbitrary project",
          {
            [EXPECTED_PROJECT_REF_VARIABLE]: "abcdefghijklmnopqrst",
            [TEST_MODE_FLAG]: undefined,
            SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
          },
          "unapproved_production_project_ref",
        ],
        [
          "missing expected ref",
          { [EXPECTED_PROJECT_REF_VARIABLE]: undefined },
          "missing_expected_project_ref",
        ],
        [
          "missing service role key",
          { SUPABASE_SERVICE_ROLE_KEY: undefined },
          "missing_service_role_key",
        ],
        [
          "localhost as a production runner",
          { [TEST_MODE_FLAG]: undefined },
          "loopback_target_requires_test_mode",
        ],
      ];

      for (const [label, overrides, reason] of cases) {
        const run = runProductionRunner(overrides, ["--execute"]);
        assert.equal(run.status, 1, `${label}: expected exit 1\n${run.stdout}`);
        const failed = run.event("failed");
        assert.ok(failed, `${label}: no failure event\n${run.stdout}`);
        assert.equal(failed.reason, reason, label);
        assert.equal(run.event("summary"), undefined, `${label}: a batch ran`);
        assert.ok(
          !run.stdout.includes(LOCAL_SERVICE_ROLE_KEY),
          `${label}: the service role key was logged`,
        );
      }
    });

    await asyncCheck("a dry run proves both credentials and changes nothing", async () => {
      const before = query(`select pg_catalog.jsonb_build_object(
        'auth_count', (select count(*) from auth.users),
        'queue', (select coalesce(jsonb_agg(to_jsonb(queue) order by queue.user_id), '[]'::jsonb)
          from private.auth_identity_evaluation_queue as queue),
        'audit', (select coalesce(jsonb_agg(to_jsonb(event) order by event.id), '[]'::jsonb)
          from private.identity_audit_events as event)
      )::text;`);

      const run = runProductionRunner(
        { [EXECUTION_FLAG]: undefined, [BATCH_SIZE_VARIABLE]: "1" },
        ["--dry-run"],
      );
      assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
      assert.equal(run.event("target").executionEnabled, false);
      const dryRunResult = run.event("dry_run");
      assert.equal(dryRunResult.target_ref, LOCAL_PROJECT_REF);
      assert.equal(dryRunResult.auth_admin_probe, "pass");
      assert.equal(dryRunResult.queue_probe, "pass");
      assert.equal(dryRunResult.requested_batch_size, 1);
      assert.equal(dryRunResult.execution_enabled, false);
      assert.equal(dryRunResult.claims, 0);
      assert.equal(dryRunResult.deletions, 0);
      assert.equal(
        dryRunResult.eligible_rows + dryRunResult.blocked_rows,
        dryRunResult.within_attempt_budget_rows,
      );
      assert.equal(run.event("summary"), undefined);

      const after = query(`select pg_catalog.jsonb_build_object(
        'auth_count', (select count(*) from auth.users),
        'queue', (select coalesce(jsonb_agg(to_jsonb(queue) order by queue.user_id), '[]'::jsonb)
          from private.auth_identity_evaluation_queue as queue),
        'audit', (select coalesce(jsonb_agg(to_jsonb(event) order by event.id), '[]'::jsonb)
          from private.identity_audit_events as event)
      )::text;`);
      assert.equal(after, before, "dry-run mutated Auth, queue, or audit state");

      const badCredential = runProductionRunner(
        { SUPABASE_SERVICE_ROLE_KEY: "invalid-service-role-key" },
        ["--dry-run"],
      );
      assert.equal(badCredential.status, 1, badCredential.stdout);
      assert.equal(
        badCredential.event("failed").reason,
        "auth_admin_probe_failed",
      );
      assert.equal(badCredential.event("dry_run"), undefined);

      // Even a dry run refuses a wrong target.
      const wrong = runProductionRunner({
        [EXPECTED_PROJECT_REF_VARIABLE]: exampleProjectRef,
        [TEST_MODE_FLAG]: undefined,
        SUPABASE_URL: LEGACY_URL,
      }, ["--dry-run"]);
      assert.equal(wrong.status, 1, wrong.stdout);
      assert.equal(wrong.event("failed").reason, "protected_legacy_project_refused");
    });

    await asyncCheck("the service-role RPC surface is reachable and service-only", async () => {
      // The destructive wrappers plus the read-only preflight, over PostgREST, as
      // service_role -- and refused for an anonymous caller.
      for (const [name, body] of [
        ["get_auth_identity_deletion_dry_run_summary", {}],
        ["claim_auth_identity_deletion_batch", { batch_limit: 1 }],
        [
          "revalidate_auth_identity_deletion_claim",
          {
            target_claim_token: "00000000-0000-4000-8000-000000000000",
            target_user_id: "00000000-0000-4000-8000-000000000000",
          },
        ],
        [
          "record_auth_identity_deletion_result",
          {
            target_claim_token: "00000000-0000-4000-8000-000000000000",
            target_outcome: "skipped",
            target_user_id: "00000000-0000-4000-8000-000000000000",
          },
        ],
      ]) {
        const asService = await rpc(name, body);
        assert.equal(asService.status, 200, `${name}: ${JSON.stringify(asService.body)}`);

        const asAnon = await rpc(name, body, LOCAL_ANON_KEY);
        assert.ok(
          asAnon.status >= 400,
          `${name} is reachable by an anonymous caller`,
        );
      }

      // Release anything the claim probe took.
      query(`update private.auth_identity_evaluation_queue
        set status = 'pending', claimed_at = null, claim_token = null,
            attempt_count = 0
        where user_id in (${uuidList(allFixtureIds)});`);
    });
  } finally {
    cleanUpFixtures();
  }

  check("no fixture survives this suite", () => {
    const ids = uuidList(allFixtureIds);
    assert.equal(
      query(`select (
        (select count(*) from auth.users where id in (${ids})) +
        (select count(*) from private.auth_identity_evaluation_queue
          where user_id in (${ids})) +
        (select count(*) from private.identity_audit_events
          where target_id in (${ids}))
      )::text;`),
      "0",
    );
  });
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}

console.log(
  `\n${checkCount} production Auth identity deletion worker checks passed`,
);
