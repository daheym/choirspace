// Regression coverage for the admin-invite onboarding regression: an invited
// recipient opened their email link, authenticated, and landed on
// /pending-approval with the invitation never consumed.
//
// Root cause (part 1, client): InvitationSessionHandler took the invitation id
// from useSearchParams() and keyed its effect on that value, then scrubbed the
// address bar with history.replaceState. Next.js patches replaceState and
// dispatches a router restore, so the scrub emptied the very search params the
// effect depended on: the run holding the invitation id was cancelled
// mid-flight and a second, context-free run started. Both redirected to
// /login, but the session cookies were already written, so the proxy bounced
// /login -> / and / -> /pending-approval.
//
// Root cause (part 2, ordering): nothing between "authenticated with a pending
// membership" and /pending-approval asked whether an admin invitation was
// still open, so a lost invitation context had no way back.
//
// The static checks below fail on the pre-fix source. The SQL harness proves
// the database contract the fixed flow depends on, against the deployed
// migration tip, and rolls everything back.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { build } from "esbuild";
import { localDatabaseContainer } from "./local-database-check.mjs";

async function importTypeScriptModule(relativePath) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [relativePath],
    format: "esm",
    platform: "node",
    target: "node20",
    conditions: ["react-server"],
    write: false,
  });

  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}

const organizationRoute = await importTypeScriptModule(
  "lib/access/organization-route.ts",
);
const CHOIR_ID = "00000000-0000-0000-0000-000000000001";

const CONTAINER = localDatabaseContainer([]);
import { functionSql } from "./lib/schema-contract.mjs";
const runSql = process.argv.includes("--sql") || process.argv.includes("--full");

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}

// Prose that *describes* the defect names the very identifiers these checks
// forbid, so the shape assertions run against code only.
function code(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//gu, "")
    .replace(/^\s*\/\/.*$/gmu, "");
}

let checkCount = 0;
function check(label, fn) {
  fn();
  checkCount += 1;
}

const invitationHandler = read("components/InvitationSessionHandler.tsx");
const invitationHandlerCode = code(invitationHandler);
const continuation = read("lib/onboarding/invitation-continuation.ts");
const acceptRoute = read("app/auth/invitation/accept/route.ts");
const homePage = read("app/page.tsx");
const pendingApprovalPage = read("app/pending-approval/page.tsx");
const authModule = read("lib/auth.ts");
const loginPage = read("app/login/page.tsx");
const proxy = read("proxy.ts");
const onboardingActions = read("lib/actions/member-onboarding.ts");
const memberControls = read("components/admin/AdminMemberControls.tsx");
const authenticationDestination = read(
  "lib/access/authentication-destination.ts",
);
const englishMessages = JSON.parse(read("messages/en.json"));
const germanMessages = JSON.parse(read("messages/de.json"));

// ---------------------------------------------------------------------------
// 1. The invitation context must survive the authentication round trip.
// ---------------------------------------------------------------------------

check(
  "the invitation id is read from the address bar, never from useSearchParams",
  () => {
    assert.doesNotMatch(
      invitationHandlerCode,
      /useSearchParams/u,
      "InvitationSessionHandler must not derive invitation context from router-synced search params",
    );
    assert.match(
      invitationHandlerCode,
      /new URLSearchParams\(window\.location\.search\)/u,
    );
    assert.match(invitationHandler, /query\.get\("invitation"\)/u);
  },
);

check("the flow never restarts when the URL changes", () => {
  const dependencyLists = [...invitationHandlerCode.matchAll(/\}, \[([^\]]*)\]\)/gu)]
    .map((match) => match[1].trim());
  assert.deepEqual(
    dependencyLists,
    ["hash, setupOnly"],
    "the invitation effect may react only to the browser hash and setup mode",
  );
  assert.match(invitationHandlerCode, /useSyncExternalStore/u);
  assert.match(invitationHandlerCode, /addEventListener\("hashchange"/u);
  // A component-level ref does not survive the remount a router restore or
  // refresh causes, so the guard has to live outside the component.
  assert.match(
    invitationHandlerCode,
    /^const startedInvitations = new Set<string>\(\);$/mu,
    "a module-scope guard is required: this component is remounted mid-flight",
  );
  assert.match(
    invitationHandlerCode,
    /if \(startedInvitations\.has\(runKey\)\) \{[\s\S]{0,200}?return;\s*\}\s*startedInvitations\.add\(runKey\);/u,
  );
});

check("the query string survives until the flow leaves the page", () => {
  // Scrubbing the whole URL is what let a re-entry read an empty address bar
  // and report an accepted invitation as invalid. Only the fragment goes.
  assert.match(
    invitationHandlerCode,
    /window\.history\.replaceState\(\s*null,\s*"",\s*`\$\{window\.location\.pathname\}\$\{window\.location\.search\}`,?\s*\)/u,
  );
});

check("the flow exits with a document navigation, not the client router", () => {
  assert.match(
    invitationHandlerCode,
    /window\.location\.replace\(destination\)/u,
  );
  assert.doesNotMatch(
    invitationHandlerCode,
    /router\.refresh\(\)/u,
    "router.refresh() refetched this segment and remounted the handler mid-flight",
  );
  assert.doesNotMatch(
    invitationHandlerCode,
    /useRouter|router\.replace/u,
    "an auth handoff must hand the destination to a fresh server render",
  );
});

check(
  "the invitation id and the session tokens are captured before the URL is scrubbed",
  () => {
    const flowIndex = invitationHandlerCode.indexOf("async function establishSessionAndAccept");
    const searchIndex = invitationHandlerCode.indexOf("window.location.search", flowIndex);
    const hashIndex = invitationHandlerCode.indexOf("window.location.hash", flowIndex);
    const scrubIndex = invitationHandlerCode.indexOf("scrubLocationHash();", flowIndex);
    assert.notEqual(scrubIndex, -1);
    assert.ok(
      searchIndex !== -1 && searchIndex < scrubIndex,
      "the query string must be read before the address bar is cleared",
    );
    assert.ok(
      hashIndex !== -1 && hashIndex < scrubIndex,
      "the hash fragment must be read before the address bar is cleared",
    );
    const awaitBeforeScrub = invitationHandlerCode
      .slice(flowIndex, scrubIndex)
      .includes("await ");
    assert.equal(
      awaitBeforeScrub,
      false,
      "nothing may be awaited between entering the flow and capturing the URL",
    );
  },
);

check("an unmount can no longer be reported as an invalid invitation", () => {
  assert.doesNotMatch(
    invitationHandlerCode,
    /cancelled/u,
    "a React cleanup must not be conflated with an invalid invitation link",
  );
});

check("the recipient still reaches the acceptance endpoint", () => {
  assert.match(
    invitationHandler,
    /fetch\("\/auth\/invitation\/accept", \{[\s\S]*?body: JSON\.stringify\(\{ invitationId \}\)/u,
  );
  assert.match(invitationHandlerCode, /leaveFor\(result\.destination\)/u);
});

check("the invitation link an administrator sends carries the invitation id", () => {
  assert.match(
    onboardingActions,
    /function invitationRedirectUrl\([\s\S]*?new URL\("\/auth\/invitation", siteUrl\)[\s\S]*?searchParams\.set\("invitation", invitationId\)/u,
  );
  // Both delivery kinds of an admin invite -- the first invite mail and the
  // magic link an already-existing identity gets -- must target it.
  assert.match(
    onboardingActions,
    /inviteOnboardingAuthUser\(\{[\s\S]*?redirectTo: invitationRedirectUrl\(/u,
  );
  assert.match(
    onboardingActions,
    /sendExistingUserMagicLink\(\s*[\s\S]*?invitationRedirectUrl\(/u,
  );
});

check("the invitation route stays reachable without a session", () => {
  assert.match(proxy, /const publicRoutes = \[[\s\S]*?"\/auth\/invitation",/u);
});

// ---------------------------------------------------------------------------
// 2. Post-auth redirect precedence.
// ---------------------------------------------------------------------------

function assertContinuationPrecedes(name, source, approvalMarker) {
  const continuationIndex = source.indexOf("resolveInvitationContinuationPath(");
  const approvalIndex = source.indexOf(approvalMarker);
  assert.notEqual(
    continuationIndex,
    -1,
    `${name} must evaluate the invitation continuation`,
  );
  assert.notEqual(
    approvalIndex,
    -1,
    `${name} no longer reaches the generic approval outcome`,
  );
  assert.ok(
    continuationIndex < approvalIndex,
    `${name} reaches the generic approval outcome before resuming an open invitation`,
  );
}

check("invitation continuation is evaluated before generic pending approval", () => {
  assertContinuationPrecedes("app/page.tsx", homePage, '"/pending-approval"');
  assertContinuationPrecedes("lib/auth.ts", authModule, '"/pending-approval"');
  // The approval page itself has no redirect to compare against: its
  // "approval outcome" is rendering the approval shell.
  assertContinuationPrecedes(
    "app/pending-approval/page.tsx",
    pendingApprovalPage,
    "return (",
  );
});

check("the account-deletion lock still outranks everything else", () => {
  const deletionIndex = authenticationDestination.indexOf(
    "isAccountDeletionPending()",
  );
  const organizationIndex = authenticationDestination.indexOf(
    "resolveChoirContext()",
  );
  assert.ok(
    deletionIndex !== -1 && deletionIndex < organizationIndex,
    "a pending global deletion must be decided before any organization is resolved",
  );
  // And the entry point resolves that decision before it considers resuming an
  // invitation.
  const entryIndex = homePage.indexOf("isAccountDeletionPending()");
  assert.ok(
    entryIndex !== -1 &&
      entryIndex < homePage.indexOf("resolveInvitationContinuationPath("),
    "app/page.tsx must resolve the deletion/organization decision first",
  );
});

check("the continuation only ever offers an internal invitation path", () => {
  assert.match(
    continuation,
    /return `\$\{INVITATION_CONTINUATION_PATH\}\?invitation=\$\{encodeURIComponent\(invitation\.id\)\}`/u,
  );
  assert.match(
    continuation,
    /export const INVITATION_CONTINUATION_PATH = "\/auth\/invitation";/u,
  );
});

check("the continuation lookup runs on the caller's own request client", () => {
  assert.match(continuation, /from "@\/lib\/supabase\/server"/u);
  assert.doesNotMatch(
    continuation,
    /service-config|privileged-client|SERVICE_ROLE/u,
    "resuming an invitation must not need a privileged client",
  );
  for (const filter of [
    /\.eq\("auth_user_id", userId\)/u,
    /\.eq\("onboarding_method", "admin_invite"\)/u,
    /\.eq\("delivery_status", "sent"\)/u,
    /\.is\("accepted_at", null\)/u,
    /\.is\("cancelled_at", null\)/u,
  ]) {
    assert.match(continuation, filter);
  }
  assert.match(continuation, /expires_at[\s\S]*?getTime\(\) <= Date\.now\(\)/u);
});

// ---------------------------------------------------------------------------
// 3. Failure outcomes stay safe and stay legible.
// ---------------------------------------------------------------------------

check("acceptance uses the choir invitation RPC", () => {
  assert.match(
    acceptRoute,
    /supabase\.rpc\("accept_member_invitation", \{\s*target_invitation_id: invitationId,/u,
  );
  assert.match(acceptRoute, /if \(!user\?\.email\) \{/u);
});

check("a link opened as the wrong account fails without consuming anything", () => {
  const wrongAccountIndex = acceptRoute.indexOf("invitation_wrong_account");
  assert.notEqual(wrongAccountIndex, -1);
  assert.match(
    acceptRoute,
    /normalizedMessage\.includes\("invitation was not found"\)[\s\S]*?"invitation_wrong_account"[\s\S]*?status: 403/u,
  );
  assert.match(invitationHandler, /"invitation_wrong_account"[\s\S]*?"invitationWrongAccount"/u);
  assert.match(
    invitationHandler,
    /signOut\(\{ scope: "local" \}\)/u,
    "a failed acceptance must drop the local session so the invited address can be used",
  );
});

check("a spent invitation is reported as spent, not as invalid", () => {
  assert.match(acceptRoute, /includes\("not eligible for acceptance"\)/u);
  assert.match(acceptRoute, /expired \? "invitation_expired" : "invitation_invalid"/u);
});

check("every invitation outcome has a message on the login page", () => {
  for (const key of [
    "invitationExpired",
    "invitationInvalid",
    "invitationWrongAccount",
  ]) {
    assert.match(
      loginPage,
      new RegExp(`"${key}"`, "u"),
      `the login page does not render ${key}`,
    );
    assert.equal(
      typeof englishMessages.auth[key],
      "string",
      `messages/en.json is missing auth.${key}`,
    );
    assert.equal(
      typeof germanMessages.auth[key],
      "string",
      `messages/de.json is missing auth.${key}`,
    );
  }
  // Anti-enumeration: the wrong-account message must talk about the link and
  // the invited address, never about whether an account exists.
  for (const messages of [englishMessages, germanMessages]) {
    assert.doesNotMatch(
      messages.auth.invitationWrongAccount,
      /registriert|registered|exists|vorhanden/iu,
    );
  }
});

// ---------------------------------------------------------------------------
// 4. Neighbouring flows must not have moved.
// ---------------------------------------------------------------------------

check("Create Member and Create Guest keep their own delivery path", () => {
  // Direct creation delivers a recovery link to /auth/recovery-redirect and
  // never enters the invitation page.
  assert.match(
    onboardingActions,
    /sendOnboardingRecoveryLink\(\{[\s\S]*?new URL\("\/auth\/recovery-redirect", siteUrl\)/u,
  );
  assert.match(
    onboardingActions,
    /markDirectMembershipCreated\(/u,
  );
  assert.match(proxy, /"\/auth\/recovery-redirect",/u);
});

check("invitation continuation has no registration dependency", () => {
  assert.doesNotMatch(
    continuation,
    /registerAction|request_organization_self_signup/u,
  );
  assert.doesNotMatch(
    invitationHandlerCode,
    /registerAction|request_organization_self_signup/u,
  );
});

check("unfinished invited and directly created accounts can resume accepted setup", () => {
  // Both entry methods can leave an active membership without a password.
  assert.match(
    onboardingActions,
    /\["admin_created", "admin_invite"\]\.includes\(data\.onboarding_method\)[\s\S]*"setup_required", "delivery_failed"[\s\S]*invitation_resend_accepted/u,
  );
  for (const messages of [englishMessages, germanMessages]) {
    assert.equal(
      typeof messages.admin.feedback.invitation_resend_accepted,
      "string",
    );
  }
  // The UI offers that setup retry but still removes empty controls from
  // completed invitations.
  assert.match(
    code(memberControls),
    /function invitationControlState[\s\S]*canResend:[\s\S]*isOpen \|\|[\s\S]*allowAcceptedSetupResend/u,
  );
  assert.match(code(memberControls), /actions\.resendSetup/u);
  assert.match(code(memberControls), /if \(!canResend && !canCancel && !canDelete\)/u);
  assert.match(
    code(memberControls),
    /const mayManageInvitation =\s*invitation\.intendedRole !== "admin" \|\| canManageAdminAuthority/u,
    "accepted setup resends must retain the admin-authority UI gate",
  );
});

check("an expired session answers a Server Action POST in a shape the router can show", () => {
  // A redirect is followed by the browser and arrives as HTML, which the App
  // Router rejects with "An unexpected response was received from the server".
  const proxyCode = code(proxy);
  const guardIndex = proxyCode.indexOf(
    'if (request.method === "POST" && request.headers.has("next-action"))',
  );
  assert.notEqual(
    guardIndex,
    -1,
    "the proxy has no Server Action branch for a missing session",
  );
  const guard = proxyCode.slice(guardIndex, guardIndex + 400);
  assert.match(guard, /status: 401/u);
  // Next compares the header with `===`, so a charset suffix silently
  // downgrades the message back to the generic one.
  assert.match(guard, /"Content-Type": "text\/plain"/u);
  assert.doesNotMatch(guard, /text\/plain;/u);
  assert.ok(
    guardIndex < proxyCode.indexOf('const redirectUrl = new URL("/login"'),
    "the Server Action branch must be reached before the page redirect",
  );
});

check("a missing session is never reported as an invalid invitation", () => {
  const accountSetup = code(read("app/account-setup/page.tsx"));
  assert.doesNotMatch(
    accountSetup,
    /authError=invitationInvalid/u,
    "/account-setup must not blame the invitation for a session it cannot read",
  );
  assert.match(
    accountSetup,
    /if \(!user\) \{[\s\S]*<ForgotPasswordForm setup/u,
  );
});

check("an accepted invitation is not removable as a failed record", () => {
  // cancel_member_invitation only matches a row that is neither accepted nor
  // cancelled, so attempting it returned "not found" -> "already changed".
  assert.match(
    onboardingActions,
    /invitation\.cancelled_at \|\|\s*invitation\.accepted_at \|\|\s*invitation\.delivery_status !== "failed"/u,
  );
  assert.match(
    code(memberControls),
    /canDelete: isOpen && invitation\.deliveryStatus === "failed"/u,
  );
  assert.match(
    code(memberControls),
    /\{canDelete \? \(/u,
  );
});

check("each failure branch names itself in the console", () => {
  const handler = code(read("components/InvitationSessionHandler.tsx"));
  // Every login exit goes through the one helper that records the branch; a
  // literal one elsewhere would leave that outcome unattributable.
  assert.doesNotMatch(
    handler,
    /leaveFor\("\/login\?authError=/u,
    "a login exit must go through leaveForLogin so the branch is recorded",
  );
  assert.ok(
    [...handler.matchAll(/leaveForLogin\(/gu)].length >= 6,
    "every failure branch needs a named stage",
  );
  // The recipient's URL carries the message and nothing else: no diagnostic
  // vocabulary, no branch names.
  assert.match(handler, /leaveFor\(`\/login\?authError=\$\{authError\}`\)/u);
  assert.doesNotMatch(
    handler,
    /stage=/u,
    "branch names belong in the console, not in the recipient's address bar",
  );
  // Never the token, the address, or the invitation id.
  assert.doesNotMatch(
    handler,
    /traceInvitationOutcome\([^)]*(accessToken|refreshToken|invitationId)/u,
  );
});

check("the fixed Choirspace ID is a valid route target", () => {
  // The existing Choirspace ID predates the RFC 4122 version and variant check.
  assert.equal(
    organizationRoute.parseOrganizationRouteId(CHOIR_ID).ok,
    true,
  );
  assert.equal(
    organizationRoute.buildOrganizationRootPath(CHOIR_ID),
    `/o/${CHOIR_ID}`,
  );
  const rfc4122 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
  assert.equal(
    rfc4122.test(CHOIR_ID),
    false,
    "if this ever passes, the two checks have converged and the guard below is moot",
  );
});

check("accepted invitations use the singleton destination", () => {
  const routeCode = code(acceptRoute);
  assert.match(routeCode, /buildOrganizationRootPath\(ORGANIZATION_SETTINGS_ID\)/u);
  assert.doesNotMatch(routeCode, /accepted\.organization_id/u);
  assert.match(routeCode, /const invitationIdPattern =/u);
  const migration = read("supabase/migrations/20261223084618_choirspace.sql");
  assert.match(migration, /selected_invitation\.accepted_at is not null/iu);
  assert.match(migration, /private\.replace_organization_member_ensemble_assignments/iu);
});

check("the reviewed acceptance function preserves lifecycle and assignment guards", () => {
  const acceptance = functionSql("public.accept_member_invitation");
  assert.match(acceptance, /perform private\.lock_member_invitation_for_invitation\(target_invitation_id\)/iu);
  assert.match(acceptance, /perform private\.assert_organization_accepts_onboarding/iu);
  assert.match(acceptance, /selected_invitation\.accepted_at is not null/iu);
  assert.match(acceptance, /private\.replace_organization_member_ensemble_assignments/iu);
  assert.match(acceptance, /set accepted_at = pg_catalog\.now\(\)/iu);
  for (const name of readdirSync(path.resolve("supabase/migrations")).filter(name => name.endsWith(".sql"))) {
    if (name !== "20261223084618_choirspace.sql") {
      assert.doesNotMatch(read(path.join("supabase/migrations", name)),
        /(?:create(?:\s+or\s+replace)?|drop)\s+function\s+public\.accept_member_invitation/iu,
        "Review any change to invitation acceptance with the authorization tests");
    }
  }
});
// ---------------------------------------------------------------------------
// 5. Database contract, against the deployed tip.
// ---------------------------------------------------------------------------

const harnessPath = "supabase/tests/admin_invite_continuation_harness.sql";
const harness = read(harnessPath);

check("the SQL harness stays local and rollback-only", () => {
  assert.match(harness, /^\\set ON_ERROR_STOP on/mu);
  assert.match(harness, /\bbegin;/iu);
  assert.match(harness, /insert into public\.choir_invitations/iu);
  assert.match(harness, /rollback;\s*$/iu);
  assert.doesNotMatch(
    harness,
    /\bcommit;/iu,
    "the harness must remain rollback-only",
  );
});

const EXPECTED_MARKERS = [
  "new_user_invite",
  "already_signed_in_invitee",
  "returning_invitee",
  "wrong_user_protection",
  "ineligible_invite_safe_failure",
  "no_default_org_assignment",
];

if (runSql) {
  const result = spawnSync(
    "docker",
    ["exec", "-i", CONTAINER, "psql", "-X", "-q", "-U", "postgres", "-d", "postgres"],
    { input: harness, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  assert.equal(
    result.status,
    0,
    (result.stderr || result.stdout || "invitation harness failed").trim(),
  );
  for (const marker of EXPECTED_MARKERS) {
    check(`SQL: ${marker}`, () => {
      assert.ok(
        result.stdout.includes(`ADMIN_INVITE_CONTINUATION|PASS|${marker}`),
        `missing harness result: ${marker}\n${result.stdout}`,
      );
    });
  }

  check("the harness leaves no fixture residue", () => {
    const residue = spawnSync(
      "docker",
      [
        "exec", "-i", CONTAINER, "psql", "-X", "-q", "-U", "postgres",
        "-d", "postgres", "-At", "-c",
        "select (select count(*) from public.choir_invitations where id::text like '0aa30000-%')"
          + " + (select count(*) from auth.users where id::text like '0aa10000-%');",
      ],
      { encoding: "utf8" },
    );
    assert.equal(residue.status, 0, residue.stderr);
    assert.equal(residue.stdout.trim(), "0");
  });
} else {
  check("SQL harness markers are declared", () => {
    for (const marker of EXPECTED_MARKERS) {
      assert.ok(
        harness.includes(`ADMIN_INVITE_CONTINUATION|PASS|${marker}`),
        `the harness does not emit ${marker}`,
      );
    }
  });
}

console.log(
  `admin invite continuation: ${checkCount} checks passed${runSql ? " (with local SQL harness)" : " (static only; pass --sql for the database harness)"}`,
);
