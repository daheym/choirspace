import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const ORGANIZATION_A = "00000000-0000-0000-0000-000000000001";
const ORGANIZATION_B = "b2000000-0000-4000-8000-000000000002";
const USER_ID = "c3000000-0000-4000-8000-000000000003";
let importIndex = 0;

await check("only the Choirspace route can resolve the verified user", async () => {
  const scenario = createScenario({ memberships: [membership(ORGANIZATION_A, "member")] });
  const access = await importOrganizationAccess(scenario);
  const context = await settles(access.resolveOrganizationAccess(ORGANIZATION_A));
  await assert.rejects(settles(access.resolveOrganizationAccess(ORGANIZATION_B)), accessDenied);
  assert.equal(context.organizationId, ORGANIZATION_A);
  assert.equal(context.role, "member");
  assert.equal(scenario.clientCreations, 1);
  assert.equal(scenario.claimsReads, 1);
  assert.equal(scenario.deletionReads, 1);
  assert.deepEqual(scenario.membershipReads, [USER_ID]);
});

await check("membership revocation and role changes remain fresh", async () => {
  const row = membership(ORGANIZATION_A, "member");
  const scenario = createScenario({ memberships: [row] });
  const access = await importOrganizationAccess(scenario);

  assert.equal(
    (await settles(access.resolveOrganizationAccess(ORGANIZATION_A))).role,
    "member",
  );

  row.status = "inactive";
  await assert.rejects(
    settles(access.resolveOrganizationAccess(ORGANIZATION_A)),
    accessDenied,
  );

  row.status = "active";
  row.role = "owner";
  assert.equal(
    (await settles(access.resolveOrganizationAccess(ORGANIZATION_A))).role,
    "owner",
  );

  assert.equal(
    scenario.claimsReads,
    1,
    "only the verified identity is request-local; membership stays live",
  );
  assert.equal(scenario.membershipReads.length, 3);
});

await check("directly created accounts finish setup before tenant access", async () => {
  const row = membership(ORGANIZATION_A, "admin");
  row.onboarding_method = "admin_created";
  row.account_setup_status = "setup_required";
  const scenario = createScenario({ memberships: [row] });
  const access = await importOrganizationAccess(scenario);

  for (const accountSetupStatus of [
    "setup_required",
    "delivery_failed",
    "invited",
  ]) {
    row.account_setup_status = accountSetupStatus;
    await assert.rejects(
      settles(access.resolveOrganizationAccess(ORGANIZATION_A)),
      accessDenied,
      `admin-created ${accountSetupStatus} must not receive tenant access`,
    );
  }

  row.account_setup_status = "setup_required";
  assert.equal(
    (
      await settles(
        access.resolveOrganizationAccess(ORGANIZATION_A, undefined, {
          allowIncompleteAdminCreatedSetup: true,
        }),
      )
    ).role,
    "admin",
  );

  row.onboarding_method = "admin_invite";
  assert.equal(
    (await settles(access.resolveOrganizationAccess(ORGANIZATION_A))).role,
    "admin",
    "accepted invitations retain their intentional setup-continuation access",
  );
});

await check("a new request resolves auth and membership again", async () => {
  const first = createScenario({
    memberships: [membership(ORGANIZATION_A, "member")],
  });
  const firstAccess = await importOrganizationAccess(first);
  assert.equal(
    (await settles(firstAccess.resolveOrganizationAccess(ORGANIZATION_A))).role,
    "member",
  );

  const second = createScenario({
    memberships: [membership(ORGANIZATION_A, "admin")],
  });
  const secondAccess = await importOrganizationAccess(second);
  assert.equal(
    (await settles(secondAccess.resolveOrganizationAccess(ORGANIZATION_A))).role,
    "admin",
  );

  assert.equal(first.clientCreations, 1);
  assert.equal(first.claimsReads, 1);
  assert.equal(second.clientCreations, 1);
  assert.equal(second.claimsReads, 1);
  assert.equal(second.membershipReads.length, 1);
});

await check("validated setup status stays current", async () => {
  const first = membership(ORGANIZATION_A, "member");
  first.account_setup_status = "setup_required";
  first.onboarding_method = "admin_invite";
  const scenario = createScenario({ memberships: [first] });
  const access = await importOrganizationAccess(scenario);
  const contextA = await settles(access.resolveOrganizationAccess(ORGANIZATION_A));
  assert.equal(contextA.accountSetupStatus, "setup_required");
  assert.equal(contextA.organizationId, ORGANIZATION_A);
  first.account_setup_status = "ready";
  assert.equal((await settles(access.resolveOrganizationAccess(ORGANIZATION_A))).accountSetupStatus, "ready");
  assert.equal(contextA.accountSetupStatus, "setup_required", "an already resolved render snapshot is immutable");
  assert.deepEqual(scenario.membershipReads, [USER_ID, USER_ID]);
});

await check("unauthenticated and failed auth deny before tenant reads", async () => {
  for (const claimsResult of [
    { data: { claims: {} }, error: null },
    { data: null, error: { message: "invalid claims" } },
  ]) {
    const scenario = createScenario({ claimsResult });
    const access = await importOrganizationAccess(scenario);
    await assert.rejects(
      settles(access.resolveOrganizationAccess(ORGANIZATION_A)),
      accessDenied,
    );
    assert.equal(scenario.claimsReads, 1);
    assert.equal(scenario.deletionReads, 0);

    assert.equal(scenario.membershipReads.length, 0);
  }
});

await check("cross-Organization membership remains impossible", async () => {
  const scenario = createScenario({
    memberships: [membership(ORGANIZATION_A, "member")],
  });
  const access = await importOrganizationAccess(scenario);

  await assert.rejects(
    settles(access.resolveOrganizationAccess(ORGANIZATION_B)),
    accessDenied,
  );

  assert.deepEqual(scenario.membershipReads, []);
  assert.equal(scenario.claimsReads, 0);
});

await check("deletion lock still fails closed before tenant reads", async () => {
  for (const deletionResult of [
    { data: { deletion_pending: true, requested_at: null }, error: null },
    { data: null, error: { code: "XX000" } },
  ]) {
    const scenario = createScenario({ deletionResult });
    const access = await importOrganizationAccess(scenario);

    await assert.rejects(
      settles(access.resolveOrganizationAccess(ORGANIZATION_A)),
      accessDenied,
    );
    assert.equal(scenario.claimsReads, 1);
    assert.equal(scenario.deletionReads, 1);

    assert.equal(scenario.membershipReads.length, 0);
  }
});

await check("unexpected auth errors propagate", async () => {
  const failure = new Error("claims transport failed");
  const scenario = createScenario({ claimsFailure: failure });
  const access = await importOrganizationAccess(scenario);

  await assert.rejects(
    settles(access.resolveOrganizationAccess(ORGANIZATION_A)),
    (error) => error === failure,
  );
  assert.equal(scenario.claimsReads, 1);
  assert.equal(scenario.deletionReads, 0);

});

check("the implementation is request-local and keeps the route dynamic", () => {
  const requestAuth = read("lib/supabase/request-auth.ts");
  const organizationAccess = read("lib/access/organization-access.ts");
  const deletionLock = read("lib/account-deletion/pending-lock.ts");

  assert.match(requestAuth, /^import "server-only";/u);
  assert.match(requestAuth, /export const getRequestAuth = cache\(async \(\) =>/u);
  assert.match(requestAuth, /const supabase = await createClient\(\)/u);
  assert.match(requestAuth, /await supabase\.auth\.getClaims\(\)/u);
  assert.doesNotMatch(
    requestAuth,
    /unstable_cache|["']use cache["']|globalThis|new Map|localStorage|sessionStorage/u,
  );
  assert.match(organizationAccess, /await getRequestAuth\(\)/u);
  assert.match(deletionLock, /await getRequestAuth\(\)/u);
  assert.doesNotMatch(
    `${organizationAccess}\n${deletionLock}`,
    /supabase\.auth\.getClaims\(\)/u,
  );
  assert.ok(
    organizationAccess.indexOf("await getRequestAuth()") <
      organizationAccess.indexOf("await isAccountDeletionPending()") &&
      organizationAccess.indexOf("await isAccountDeletionPending()") <
        organizationAccess.indexOf('.from("organization_memberships")'),
    "the existing authorization order must remain unchanged",
  );
});

console.log("Member RSC request-auth checks passed");

async function check(name, run) {
  try {
    await run();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
}

async function settles(promise) {
  let timeout;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("request auth did not settle")),
          1_000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

function accessDenied(error) {
  return error?.name === "ChoirContextError";
}

function createScenario({
  claimsFailure = null,
  claimsResult = {
    data: { claims: { sub: USER_ID } },
    error: null,
  },
  deletionResult = {
    data: { deletion_pending: false, requested_at: null },
    error: null,
  },
  memberships = [],
} = {}) {
  const scenario = {
    claimsFailure,
    claimsResult,
    deletionResult,
    memberships,
    claimsReads: 0,
    clientCreations: 0,
    deletionReads: 0,
    membershipReads: [],

  };
  scenario.client = createClient(scenario);
  return scenario;
}

function createClient(scenario) {
  return {
    auth: {
      async getClaims() {
        scenario.claimsReads += 1;
        if (scenario.claimsFailure) throw scenario.claimsFailure;
        return scenario.claimsResult;
      },
    },
    from(table) {
      const filters = [];
      const builder = {
        select() {
          return builder;
        },
        eq(column, value) {
          filters.push([column, value]);
          return builder;
        },
        async maybeSingle() {
          if (table === "organization_memberships") {
            assert.deepEqual(filters, [["user_id", USER_ID], ["status", "active"]]);
            scenario.membershipReads.push(USER_ID);
            const row = scenario.memberships.find((candidate) =>
              filters.every(([column, value]) => candidate[column] === value)
            );
            return { data: row ?? null, error: null };
          }
          throw new Error(`unexpected table ${table}`);
        },
      };
      return builder;
    },
    rpc(name) {
      assert.equal(name, "current_account_deletion_state");
      return {
        async maybeSingle() {
          scenario.deletionReads += 1;
          return scenario.deletionResult;
        },
      };
    },
  };
}

function membership(organizationId, role) {
  return {
    account_setup_status: "ready",
    display_name: "Fixture member",
    guest_access_expires_at: null,
    guest_can_view_sheet_music: false,
    id: `${organizationId.slice(0, 8)}-1111-4111-8111-111111111111`,

    onboarding_method: "self_signup",
    role,
    status: "active",
    user_id: USER_ID,
  };
}

async function importOrganizationAccess(scenario) {
  globalThis.__memberRscAuthScenario = scenario;
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: ["lib/access/organization-access.ts"],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
    plugins: [mockPlugin()],
  });
  importIndex += 1;
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}#${importIndex}`
  );
}

function mockPlugin() {
  return {
    name: "member-rsc-auth-context",
    setup(context) {
      context.onResolve({ filter: /^server-only$/ }, () => ({
        path: "server-only",
        namespace: "member-rsc-auth",
      }));
      context.onResolve({ filter: /^react$/ }, () => ({
        path: "react",
        namespace: "member-rsc-auth",
      }));
      context.onResolve({ filter: /^@\/lib\/supabase\/server$/ }, () => ({
        path: "supabase-server",
        namespace: "member-rsc-auth",
      }));
      context.onLoad(
        { filter: /.*/, namespace: "member-rsc-auth" },
        (args) => ({
          contents: mockedModule(args.path),
          loader: "js",
        }),
      );
    },
  };
}

function mockedModule(name) {
  if (name === "server-only") return "export {};";
  if (name === "react") {
    return `export function cache(fn) {
      const values = new Map();
      return (...args) => {
        const key = JSON.stringify(args);
        if (!values.has(key)) values.set(key, fn(...args));
        return values.get(key);
      };
    }`;
  }
  if (name === "supabase-server") {
    return `export async function createClient() {
      const scenario = globalThis.__memberRscAuthScenario;
      scenario.clientCreations += 1;
      return scenario.client;
    }`;
  }
  throw new Error(`unexpected mocked module ${name}`);
}

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}
