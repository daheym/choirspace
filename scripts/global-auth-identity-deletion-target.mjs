// Validate the operator's two independent project references and execution
// flag before the Auth worker can claim anything. No network calls here.
import { approvedWorkerProject, protectedProject } from "./lib/project-guard.mjs";
import { serviceRoleCredentialIssue } from "../lib/supabase/service-role-credential.mjs";

/**
 * The runtime execution gate, named once so the runner, the workflow and the
 * worker cannot drift apart on its spelling. Exact-string semantics: unset,
 * empty, "1", "TRUE" and everything else fail closed.
 */
export const EXECUTION_FLAG = "GLOBAL_AUTH_IDENTITY_DELETION_ENABLED";

/**
 * The explicit target declaration. Absent means "refuse", never "guess".
 */
export const EXPECTED_PROJECT_REF_VARIABLE = "EXPECTED_SUPABASE_PROJECT_REF";

/**
 * Opt-in for pointing the *production* runner at a local stack, which is how
 * scripts/global-auth-identity-deletion-production-check.mjs exercises the real
 * remote transport end to end. Without it a loopback URL is refused, so a
 * misconfigured production run cannot quietly succeed against nothing.
 */
export const TEST_MODE_FLAG = "GLOBAL_AUTH_IDENTITY_DELETION_TEST_MODE";

export const BATCH_SIZE_VARIABLE = "GLOBAL_AUTH_IDENTITY_DELETION_BATCH_SIZE";

/**
 * The project ref a loopback stack resolves to. It is a real value rather than
 * null so that test mode has to name its target as explicitly as production
 * does: EXPECTED_SUPABASE_PROJECT_REF=local, never an empty string.
 */
export const LOCAL_PROJECT_REF = "local";

// One invocation processes at most 25 entries. Postgres controls retries,
// claim lifetime, backoff and the attempt budget.
export const DEFAULT_BATCH_SIZE = 15;
export const MAX_BATCH_SIZE = 25;

export class DeletionWorkerTargetError extends Error {
  constructor(reason, detail) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = "DeletionWorkerTargetError";
    this.reason = reason;
  }
}

function refuse(reason, detail) {
  throw new DeletionWorkerTargetError(reason, detail);
}

function trimmed(value) {
  return typeof value === "string" ? value.trim() : "";
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/u;

/**
 * Resolves the Supabase project ref a URL addresses.
 *
 * Hosted Supabase projects are `https://<ref>.supabase.co`, where <ref> is
 * twenty lowercase letters or digits. Anything that is neither that shape nor a loopback
 * address is refused rather than parsed optimistically: a URL this function
 * cannot name is a URL the caller cannot prove anything about.
 */
export function resolveSupabaseProjectRef(rawUrl) {
  const value = trimmed(rawUrl);
  if (!value) refuse("missing_supabase_url");

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return refuse("malformed_supabase_url");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    refuse("unsupported_supabase_protocol", parsed.protocol);
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash ||
      !["/", "/rest/v1", "/rest/v1/"].includes(parsed.pathname)) {
    refuse("malformed_supabase_url");
  }
  const host = parsed.hostname.toLowerCase();

  if (LOOPBACK_HOSTS.has(host)) {
    if (parsed.protocol !== "http:") refuse("unsupported_supabase_protocol");
    return { host, loopback: true, projectRef: LOCAL_PROJECT_REF };
  }

  if (parsed.port) refuse("malformed_supabase_url");
  const hosted = /^([a-z0-9-]+)\.supabase\.co$/u.exec(host);
  if (!hosted) refuse("unrecognized_supabase_host", host);

  const projectRef = hosted[1];
  if (!PROJECT_REF_PATTERN.test(projectRef)) {
    refuse("unrecognized_supabase_project_ref", projectRef);
  }
  if (parsed.protocol !== "https:") refuse("unsupported_supabase_protocol");

  return { host, loopback: false, projectRef };
}

function resolveBatchSize(env) {
  const raw = trimmed(env[BATCH_SIZE_VARIABLE]);
  if (!raw) return DEFAULT_BATCH_SIZE;

  if (!/^[0-9]{1,3}$/u.test(raw)) refuse("malformed_batch_size", raw);

  const parsed = Number.parseInt(raw, 10);
  if (parsed < 1) refuse("batch_size_out_of_range", raw);
  // Clamped rather than refused at the top end: a configuration that asks for
  // more than the hard ceiling gets the ceiling, so the bound cannot be raised
  // by an environment variable.
  return Math.min(parsed, MAX_BATCH_SIZE);
}

/**
 * The complete production execution contract, decided before anything is
 * claimed.
 *
 * `requireExecutionFlag: false` reports the gate's state instead of enforcing
 * it, which is what lets the runner distinguish "deliberately disabled" (a safe
 * no-op) from "misconfigured" (a failure). It never softens any other refusal,
 * and the worker re-asserts the gate itself before it claims and again at the
 * Auth Admin call site regardless of what is passed here.
 */
export function resolveDeletionWorkerTarget(
  env = process.env,
  { requireExecutionFlag = true } = {},
) {
  const testMode = env[TEST_MODE_FLAG] === "true";

  const rawUrl = trimmed(env.SUPABASE_URL)
    || trimmed(env.NEXT_PUBLIC_SUPABASE_URL);
  if (!rawUrl) refuse("missing_supabase_url");

  const { host, loopback, projectRef } = resolveSupabaseProjectRef(rawUrl);

  const expectedProjectRef = trimmed(env[EXPECTED_PROJECT_REF_VARIABLE]);
  if (!expectedProjectRef) refuse("missing_expected_project_ref");

  if (protectedProject(expectedProjectRef) || protectedProject(projectRef)) {
    refuse("protected_legacy_project_refused");
  }

  if (expectedProjectRef !== projectRef) {
    refuse(
      "project_ref_mismatch",
      `expected ${expectedProjectRef}, configured ${projectRef}`,
    );
  }

  if (testMode) {
    // Test mode buys exactly one thing: permission to reach a loopback stack.
    // It cannot be used to reach a hosted project under a relaxed guard.
    if (!loopback) refuse("test_mode_requires_loopback_target", host);
  } else {
    if (loopback) refuse("loopback_target_requires_test_mode", host);
    if (!approvedWorkerProject(env, projectRef)) {
      refuse("unapproved_production_project_ref", projectRef);
    }
  }

  const serviceRoleKeyIssue = serviceRoleCredentialIssue(
    env.SUPABASE_SERVICE_ROLE_KEY,
  );
  if (serviceRoleKeyIssue) refuse(serviceRoleKeyIssue);

  const executionEnabled = env[EXECUTION_FLAG] === "true";
  if (requireExecutionFlag && !executionEnabled) {
    refuse("global_auth_identity_deletion_disabled");
  }

  const batchSize = resolveBatchSize(env);

  // Frozen, and carrying no credential. The runner logs this object; a key in
  // it would be a key in a workflow log.
  return Object.freeze({
    batchSize,
    executionEnabled,
    host,
    mode: testMode ? "test" : "production",
    projectRef,
    url: rawUrl.replace(/\/+$/u, ""),
  });
}
