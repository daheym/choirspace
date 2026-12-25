import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import {
  localDatabaseContainer,
  runLocalPsql,
} from "./local-database-check.mjs";

import { baseline as migration, functionSql } from "./lib/schema-contract.mjs";
const HARNESS_PATH =
  "supabase/tests/expired_guest_access_boundary_harness.sql";
const harness = read(HARNESS_PATH);
const auth = read("lib/auth.ts");
const inactiveAccount = read("app/inactive-account/page.tsx");
let importIndex = 0;

assert.match(functionSql("private.membership_allows_access"), /private\.membership_guest_access_is_current\(/u);
assert.match(functionSql("private.membership_guest_access_is_current"), /target_guest_access_expires_at > pg_catalog\.now\(\)/u);

for (const helper of [
  "has_org_role",
  "has_org_capability",
  "is_active_guest",
  "can_guest_view_sheet_music",
  "current_membership_id",
  "has_ensemble_membership",
  "current_ensemble_voice_group_id",
  "is_voice_audience_member",
  "current_active_membership",
]) {
  assert.match(
    functionDefinition(migration, helper),
    /private\.membership_allows_access\(/u,
    `${helper} must use the canonical choir membership predicate`,
  );
}

const activeMembership = functionDefinition(migration, "has_active_membership");
assert.match(activeMembership, /private\.membership_guest_access_is_current\(/u);
assert.doesNotMatch(
  activeMembership,
  /private\.membership_setup_allows_access\(/u,
  "the setup route still needs the narrow active relationship projection",
);
assert.match(migration, /REVOKE CREATE ON SCHEMA private, public FROM .*phase3_authorization_owner.*phase3_control_plane_owner/u);
assert.match(migration, /REVOKE .*phase3_authorization_owner.*phase3_control_plane_owner.* FROM postgres GRANTED BY postgres;/u);
assert.match(functionSql("public.update_profile_display_name"), /private\.membership_allows_access\(/u);
const completeSetup = functionDefinition(
  migration,
  "complete_account_setup_state",
  "public",
);
const completeRecoveredSetup = functionDefinition(
  migration,
  "complete_recovered_account_setup_state",
  "public",
);
for (const setupRpc of [completeSetup, completeRecoveredSetup]) {
  assert.match(setupRpc, /private\.membership_guest_access_is_current\(/u);
}
assert.match(
  completeSetup,
  /account_setup_status in \(\s*'setup_required', 'delivery_failed', 'ready'\s*\)/u,
  "setup-required bootstrap and ready idempotency must remain available",
);
assert.match(
  completeRecoveredSetup,
  /account_setup_status in \(\s*'setup_required', 'delivery_failed'\s*\)/u,
);
assert.match(migration, /GRANT EXECUTE ON FUNCTION private\.membership_guest_access_is_current\(.*\) TO phase3_control_plane_owner;/u);

assert.match(harness, /^begin;$/mu);
assert.match(harness, /^rollback;$/mu);
for (const contract of [
  "exact_expiry_boundary_denied",
  "expired_guest_structural_reads_denied",
  "current_guest_contracts_preserved",
  "member_and_setup_contracts_preserved",
  "other_ensemble_boundary_preserved",
  "anonymous_and_nonmember_denied",
  "direct_callable_paths_enforced",
  "setup_rpc_expiry_boundary_enforced",
  "self_lifecycle_and_exit_preserved",
]) {
  assert.match(
    harness,
    new RegExp(`EXPIRED_GUEST_ACCESS\\|PASS\\|${contract}`, "u"),
  );
}
for (const table of [
  "choir",
  "organization_settings",
  "ensembles",
  "voice_groups",
]) {
  assert.match(
    harness,
    new RegExp(`from public\\.${table}`, "u"),
    `${table} needs a direct RLS regression`,
  );
}
for (const actorContract of [
  "expired_",
  "future_guest_",
  "unlimited_guest_",
  "member_",
  "setup_",
  "anonymous_",
  "nonmember_",
]) {
  assert.match(harness, new RegExp(actorContract, "u"));
}
for (const directContract of [
  "expired_identity_and_voice_helpers_denied",
  "expired_profile_write_denied",
  "setup_profile_write_denied",
  "future_guest_profile_write_preserved",
  "unlimited_guest_profile_write_preserved",
  "member_profile_write_preserved",
  "expired_ready_setup_display_write_denied",
  "expired_recovered_setup_skipped",
  "current_guest_setup_bootstrap_preserved",
  "current_guest_recovered_setup_preserved",
  "member_setup_ready_idempotency_preserved",
  "member_recovered_setup_preserved",
]) {
  assert.match(harness, new RegExp(directContract, "u"));
}

assert.match(auth, /canonicalMembershipIsExpiredGuest[\s\S]+isExpiredGuest\(/u);
assert.doesNotMatch(
  auth,
  /new Date\(choirContext\.guestAccessExpiresAt\)/u,
  "application guest-expiry decisions must share isExpiredGuest",
);
assert.match(
  auth,
  /const status = canonicalMembershipIsExpiredGuest\s*\?\s*"inactive"\s*:\s*choirContext\?\.status/u,
  "the canonical expiry must override even a tenant context resolved just before expiry",
);
assert.match(
  auth,
  /!canonicalMembershipIsExpiredGuest\s*&&[\s\S]+accountSetupBlocksAccess\(/u,
  "guest expiry must take precedence over account-setup routing",
);
assert.match(
  inactiveAccount,
  /getUserAndProfile\(\{ allowPendingInactive: true \}\)[\s\S]+if \(status === "active"\)/u,
  "the inactive-account route must consume the effective membership status",
);

await verifyApplicationBoundary();
console.log("EXPIRED_GUEST_ACCESS|PASS|static_and_application_contract");

const argumentsWithoutSql = process.argv.slice(2).filter((argument) =>
  argument !== "--sql"
);
if (process.argv.includes("--sql")) {
  const container = localDatabaseContainer(argumentsWithoutSql);
  const output = runLocalPsql(harness, container);
  for (const contract of [
    "exact_expiry_boundary_denied",
    "expired_guest_structural_reads_denied",
    "current_guest_contracts_preserved",
    "member_and_setup_contracts_preserved",
    "other_ensemble_boundary_preserved",
    "anonymous_and_nonmember_denied",
    "direct_callable_paths_enforced",
    "setup_rpc_expiry_boundary_enforced",
    "self_lifecycle_and_exit_preserved",
  ]) {
    assert.match(
      output,
      new RegExp(`EXPIRED_GUEST_ACCESS\\|PASS\\|${contract}`, "u"),
    );
  }
  assert.match(
    output,
    /EXPIRED_GUEST_ACCESS\|RESULT\|transaction_rolling_back/u,
  );
  process.stdout.write(output);
}

async function verifyApplicationBoundary() {
  const expiredGuest = membership({
    account_setup_status: "setup_required",
    guest_access_expires_at: new Date(Date.now() - 60_000).toISOString(),
    onboarding_method: "admin_created",
    role: "guest",
  });
  const expiredAuth = await importAuth(expiredGuest);
  const inactive = await expiredAuth.getUserAndProfile({
    allowPendingInactive: true,
  });
  assert.equal(inactive.status, "inactive");
  assert.equal(inactive.isActive, false);
  assert.equal(inactive.isGuest, false);
  await assert.rejects(
    expiredAuth.getUserAndProfile(),
    (error) => error?.destination === "/inactive-account",
    "expired setup-required guests must land on the inactive route",
  );

  const staleChoirContextAuth = await importAuth(expiredGuest, {
    guestAccessExpiresAt: expiredGuest.guest_access_expires_at,
    membershipId: expiredGuest.id,
    organizationId: expiredGuest.organization_id,
    role: expiredGuest.role,
    status: "active",
  });
  const staleChoirContextResult =
    await staleChoirContextAuth.getUserAndProfile({
      allowPendingInactive: true,
    });
  assert.equal(
    staleChoirContextResult.status,
    "inactive",
    "the canonical expiry must win if a tenant lookup crossed the expiry instant",
  );

  const futureSetupGuest = membership({
    account_setup_status: "setup_required",
    guest_access_expires_at: new Date(Date.now() + 60_000).toISOString(),
    onboarding_method: "admin_created",
    role: "guest",
  });
  const futureAuth = await importAuth(futureSetupGuest);
  await assert.rejects(
    futureAuth.getUserAndProfile({ allowPendingInactive: true }),
    (error) => error?.destination ===
      "/account-setup",
    "an unexpired setup-required account must keep the setup route",
  );

  const unlimitedGuestAuth = await importAuth(membership({ role: "guest" }));
  assert.equal(
    (await unlimitedGuestAuth.getUserAndProfile({ allowPendingInactive: true }))
      .status,
    "active",
  );

  const memberAuth = await importAuth(membership({
    guest_access_expires_at: new Date(Date.now() - 60_000).toISOString(),
    role: "member",
  }));
  assert.equal(
    (await memberAuth.getUserAndProfile({ allowPendingInactive: true })).status,
    "active",
  );

  const organizationAccess = await importBundled(
    "lib/access/organization-access.ts",
  );
  assert.equal(organizationAccess.isExpiredGuest("guest", null), false);
  assert.equal(
    organizationAccess.isExpiredGuest(
      "guest",
      new Date(Date.now() + 60_000).toISOString(),
    ),
    false,
  );
  assert.equal(
    organizationAccess.isExpiredGuest("guest", new Date().toISOString()),
    true,
  );
  assert.equal(
    organizationAccess.isExpiredGuest("guest", "not-a-timestamp"),
    true,
  );
  assert.equal(
    organizationAccess.isExpiredGuest("member", "not-a-timestamp"),
    false,
  );
}

function membership(overrides = {}) {
  return {
    account_setup_status: "ready",
    display_name: "Expiry fixture",
    guest_access_expires_at: null,
    guest_can_view_sheet_music: true,
    id: "8e200000-0000-4000-8000-000000000002",
    onboarding_method: "self_signup",
    organization_id: "00000000-0000-0000-0000-000000000001",
    role: "guest",
    status: "active",
    user_id: "8e100000-0000-4000-8000-000000000002",
    ...overrides,
  };
}

async function importAuth(canonicalMembership, choirContext = null) {
  globalThis.__expiredGuestAuthScenario = {
    canonicalMembership,
    choirContext,
  };
  return importBundled("lib/auth.ts");
}

async function importBundled(entryPoint) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [entryPoint],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
    plugins: [authMockPlugin()],
  });
  importIndex += 1;
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}#${importIndex}`
  );
}

function authMockPlugin() {
  const namespace = "expired-guest-auth";
  const mocks = new Set([
    "server-only",
    "react",
    "next/navigation",
    "@/lib/account-deletion/pending-lock",
    "@/lib/onboarding/invitation-continuation",
    "@/lib/organization/lifecycle",
    "@/lib/supabase/request-auth",
    "@/lib/supabase/server",
    "@/lib/supabase/service-config",
    "@/lib/access/choir-context",
    "@/lib/write-freeze",
  ]);
  return {
    name: "expired-guest-auth",
    setup(context) {
      context.onResolve({ filter: /.*/ }, (args) =>
        mocks.has(args.path) ? { path: args.path, namespace } : undefined
      );
      context.onLoad({ filter: /.*/, namespace }, (args) => ({
        contents: mockedModule(args.path),
        loader: "js",
      }));
    },
  };
}

function mockedModule(name) {
  if (name === "server-only") return "export {};";
  if (name === "react") return "export const cache = (fn) => fn;";
  if (name === "next/navigation") {
    return `export function redirect(destination) {
      const error = new Error(\`redirected to \${destination}\`);
      error.name = "RedirectError";
      error.destination = destination;
      throw error;
    }`;
  }
  if (name === "@/lib/account-deletion/pending-lock") {
    return "export async function isAccountDeletionPending() { return false; }";
  }
  if (name === "@/lib/onboarding/invitation-continuation") {
    return "export async function resolveInvitationContinuationPath() { return null; }";
  }
  if (name === "@/lib/organization/lifecycle") {
    return `export const ACTIVE_ORGANIZATION_STATUS = "active";
      export function isOrganizationUsable(status) { return status === "active"; }`;
  }
  if (name === "@/lib/supabase/request-auth") {
    return `export async function getRequestAuth() {
      const supabase = createFixtureClient();
      return { userId: globalThis.__expiredGuestAuthScenario.canonicalMembership.user_id, supabase };
    } ${mockedModule("@/lib/supabase/server")}`;
  }
  if (
    name === "@/lib/supabase/server" ||
    name === "@/lib/supabase/service-config"
  ) {
    const exportName = name.endsWith("server")
      ? "createClient"
      : "createPrivilegedDatabaseClient";
    return `export ${name.endsWith("server") ? "async " : ""}function ${exportName}() {
      return createFixtureClient();
    }
    function createFixtureClient() {
      const scenario = globalThis.__expiredGuestAuthScenario;
      return {
        auth: { async getClaims() {
          return { data: { claims: { sub: scenario.canonicalMembership.user_id } } };
        } },
        from(table) {
          const builder = {
            select() { return builder; },
            eq() { return builder; },
            order() { return builder; },
            limit() { return builder; },
            async maybeSingle() {
              return {
                data: table === "organization_memberships"
                  ? scenario.canonicalMembership
                  : null,
                error: null,
              };
            },
          };
          return builder;
        },
      };
    }`;
  }
  if (name === "@/lib/access/choir-context") {
    return `export class ChoirContextError extends Error {}
      export class TenantSelectionRequiredError extends Error {}
      export async function resolveChoirContext() {
        const choirContext = globalThis.__expiredGuestAuthScenario.choirContext;
        if (choirContext) return choirContext;
        throw new ChoirContextError();
      }`;
  }
  if (name === "@/lib/write-freeze") {
    return "export function assertWritesEnabled() {}";
  }
  throw new Error(`unexpected mock ${name}`);
}

function functionDefinition(_source, name, schema = "private") {
  return functionSql(schema + "." + name);
}
function read(path) {
  return readFileSync(path, "utf8");
}
