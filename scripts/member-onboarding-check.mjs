import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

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

const onboarding = await importTypeScriptModule("lib/member-onboarding.ts");
const onboardingRepositoryModule = await importTypeScriptModule(
  "lib/privileged/member-onboarding-repository.ts",
);
const privilegedAuthModule = await importTypeScriptModule(
  "lib/supabase/privileged-client.ts",
);
import { baseline as migration, functionSql, tableSql } from "./lib/schema-contract.mjs";
const accept = functionSql("public.accept_member_invitation");
const createInvitation = functionSql("public.create_ensemble_aware_organization_invitation");
const cancel = functionSql("public.cancel_member_invitation");
const actions = read("lib/actions/member-onboarding.ts");
const creationAction = actions.slice(
  actions.indexOf("async function createOnboardingRecord"),
  actions.indexOf("async function markDeliveryFailure"),
);
const cancellationAction = actions.slice(
  actions.indexOf("export async function cancelMemberInvitationAction"),
  actions.indexOf("export async function deleteMemberInvitationAction"),
);
const failedInvitationCleanupAction = actions.slice(
  actions.indexOf("export async function deleteMemberInvitationAction"),
);
const adminActions = read("lib/actions/admin.ts");
const memberPage = [
  read("app/o/[organizationId]/admin/members/page.tsx"),
  read("components/admin/AdminMemberDirectory.tsx"),
  read("components/admin/AdminMemberControls.tsx"),
  read("lib/admin/members.ts"),
].join("\n");
const memberRoleForms = read("components/admin/AdminMemberControls.tsx");
const acceptanceRoute = read("app/auth/invitation/accept/route.ts");
const invitationHandler = read("components/InvitationSessionHandler.tsx");
const privilegedClient = read("lib/supabase/privileged-client.ts");
const serviceConfig = read("lib/supabase/service-config.ts");
const onboardingRepository = read("lib/privileged/member-onboarding-repository.ts");
const formClient = read("components/AdminMemberOnboardingForm.tsx");
const englishMessages = JSON.parse(read("messages/en.json"));
const germanMessages = JSON.parse(read("messages/de.json"));

const now = Date.parse("2026-08-01T12:00:00.000Z");
const membership = membershipFixture();
const invitation = invitationFixture();
const authUser = {
  id: membership.user_id,
  email: " Member@Example.com ",
  emailConfirmedAt: "2026-08-01T10:00:00.000Z",
};

assert.equal(
  privilegedAuthModule.validateOnboardingAuthUser(
    authUser,
    "MEMBER@example.com",
  ),
  authUser,
);
assert.match(actions, /instanceof OnboardingRecordPersistenceError/u);
assert.match(actions, /onboardingPersistenceMessageKey\(error\)/u);
for (const messages of [englishMessages, germanMessages]) {
  const onboardingMessages = messages.admin.memberOnboarding.messages;
  assert.equal(typeof onboardingMessages.record_failed, "string");
  assert.equal(
    typeof onboardingMessages.record_failed_after_auth_success,
    "string",
  );
  assert.notEqual(
    onboardingMessages.record_failed_after_auth_success,
    onboardingMessages.record_failed,
  );
}
assert.throws(
  () =>
    privilegedAuthModule.validateOnboardingAuthUser(
      { ...authUser, email: "other@example.com" },
      invitation.email_normalized,
    ),
  /invitation_auth_identity_mismatch/,
);

const invitedAuthUser = {
  ...authUser,
  id: "10000000-0000-4000-8000-000000000002",
};
const createdAuthUser = {
  ...authUser,
  id: "10000000-0000-4000-8000-000000000003",
};

const deliveryFailureAuthUserId = "10000000-0000-4000-8000-000000000010";
const deliveryFailureMembershipId = "20000000-0000-4000-8000-000000000010";
const deliveryFailureOrganizationId = "30000000-0000-4000-8000-000000000010";
const deliveryFailureInvitationId = "40000000-0000-4000-8000-000000000010";
const deliveryFailureQuery = {
  calls: [],
};
// Membership state is only reachable through the control-plane transition, so
// the stub exposes `rpc` and no table builder at all: a regression back to a
// direct service-role write would fail here rather than silently 42501 in
// production.
const deliveryFailureClient = {
  rpc(name, args) {
    deliveryFailureQuery.calls.push([name, args]);
    return {
      async single() {
        return {
          data: {
            membership_id: deliveryFailureMembershipId,
            membership_status: "active",
            membership_account_setup_status: "delivery_failed",
          },
          error: null,
        };
      },
    };
  },
};

await onboardingRepositoryModule.persistMembershipDeliveryFailure(
  deliveryFailureClient,
  deliveryFailureInvitationId,
  deliveryFailureAuthUserId,
  deliveryFailureOrganizationId,
);
assert.deepEqual(deliveryFailureQuery.calls, [
  [
    "apply_ensemble_onboarding_membership_state",
    {
      target_invitation_id: deliveryFailureInvitationId,

      target_auth_user_id: deliveryFailureAuthUserId,
      target_transition: "delivery_failed",
    },
  ],
]);
assert.notEqual(deliveryFailureMembershipId, deliveryFailureAuthUserId);

const flowInput = {
  email: invitation.email_normalized,
  displayName: invitation.display_name,
  role: invitation.intended_role,
  ensembleAssignments: [],
  guestAccessExpiresAt: invitation.guest_access_expires_at,
  guestCanViewSheetMusic: invitation.guest_can_view_sheet_music,
};

function createFlowHarness({ failAt } = {}) {
  const events = [];
  const counts = {
    createOnboardingRecord: 0,
    membershipWrites: 0,
    invitationStateWrites: 0,
    deliveryStateWrites: 0,
    retryStateWrites: 0,
  };
  const record = (name, counter) => {
    events.push(name);
    if (counter) counts[counter] += 1;
    if (failAt === name) throw new Error(`${name} failed`);
  };
  return {
    counts,
    events,
    dependencies: {
      createOnboardingRecord: async () => {
        record("createOnboardingRecord", "createOnboardingRecord");
        return invitation;
      },
      ensureMembership: async () => {
        record("ensureMembership", "membershipWrites");
        return membership;
      },
      linkAuthIdentity: async () => {
        record("linkAuthIdentity", "invitationStateWrites");
      },
      updateInvitedMembership: async () => {
        record("updateInvitedMembership", "membershipWrites");
      },
      activateDirectMembership: async () => {
        record("activateDirectMembership", "membershipWrites");
      },
      markDirectMembershipCreated: async () => {
        record("markDirectMembershipCreated", "invitationStateWrites");
      },
      sendMagicLink: async () => {
        record("sendMagicLink");
      },
      sendRecoveryLink: async () => {
        record("sendRecoveryLink");
      },
      markMembershipDeliveryFailure: async () => {
        record("markMembershipDeliveryFailure", "membershipWrites");
      },
      markDeliverySent: async () => {
        record("markDeliverySent", "deliveryStateWrites");
      },
      markDeliveryFailure: async () => {
        record("markDeliveryFailure", "deliveryStateWrites");
      },
    },
  };
}

function assertZeroApplicationMutations(counts, label) {
  assert.deepEqual(
    counts,
    {
      createOnboardingRecord: 0,
      membershipWrites: 0,
      invitationStateWrites: 0,
      deliveryStateWrites: 0,
      retryStateWrites: 0,
    },
    label,
  );
}

async function runProductionFlow({
  mode = "invite",
  resolveUser = async () => null,
  inviteUser = async () => invitedAuthUser,
  createUser = async () => createdAuthUser,
  harness = createFlowHarness(),
} = {}) {
  const events = harness.events;
  return {
    harness,
    result: await onboardingRepositoryModule.executeAdminOnboardingProductionFlow({
      mode,
      input: flowInput,
      auth: {
        resolveUser: async () => {
          events.push("resolveUser");
          return resolveUser();
        },
        inviteUser: async () => {
          events.push("inviteUser");
          return inviteUser();
        },
        createUser: async () => {
          events.push("createUser");
          return createUser();
        },
      },
      dependencies: harness.dependencies,
    }),
  };
}

async function captureProductionFlowError(options) {
  try {
    await runProductionFlow(options);
    assert.fail("Expected production onboarding flow to fail");
  } catch (error) {
    return error;
  }
}

function assertRecordPersistenceOutcome(error, expectedOutcome, expectedKey) {
  assert.ok(
    error instanceof onboardingRepositoryModule.OnboardingRecordPersistenceError,
  );
  assert.equal(error.authSideOutcome, expectedOutcome);
  assert.equal(
    onboardingRepositoryModule.onboardingPersistenceMessageKey(error),
    expectedKey,
  );
  assert.equal(
    onboardingRepositoryModule.onboardingFlowMessageKey(error),
    expectedKey,
  );
  assert.match(error.cause.message, /createOnboardingRecord failed/);
}

const existingFlow = await runProductionFlow({
  resolveUser: async () => authUser,
});
assert.equal(existingFlow.result.createdNow, false);
assert.equal(existingFlow.result.authSideOutcome, "existing_identity");
assert.deepEqual(existingFlow.harness.events, [
  "resolveUser",
  "createOnboardingRecord",
  "linkAuthIdentity",
  "ensureMembership",
  "sendMagicLink",
  "markDeliverySent",
]);

// An unconfirmed identity receives another Admin invitation with signups
// closed. A magic link would try to sign it up and fail in GoTrue.
const unconfirmed = { ...invitedAuthUser, emailConfirmedAt: null };
const pendingRetry = await runProductionFlow({
  resolveUser: async () => unconfirmed,
  inviteUser: async () => unconfirmed,
});
assert.equal(pendingRetry.result.createdNow, false);
assert.deepEqual(pendingRetry.harness.events, [
  "resolveUser", "createOnboardingRecord", "linkAuthIdentity",
  "ensureMembership", "inviteUser", "markDeliverySent",
]);
await assert.rejects(() => runProductionFlow({
  resolveUser: async () => unconfirmed,
  inviteUser: async () => ({ ...unconfirmed, id: createdAuthUser.id }),
}), /invitation_auth_identity_mismatch/);
let unexpectedResends = 0;
await assert.rejects(
  () => onboardingRepositoryModule.resendUnconfirmedInvitation(
    authUser, authUser.email, () => { unexpectedResends += 1; },
  ),
  /invitation_auth_identity_mismatch/,
);
assert.equal(unexpectedResends, 0);
const existingUnconfirmedDirect = await runProductionFlow({
  mode: "create_user", resolveUser: async () => unconfirmed,
});
assert.ok(existingUnconfirmedDirect.harness.events.includes("sendRecoveryLink"));
assert.ok(!existingUnconfirmedDirect.harness.events.includes("sendMagicLink"));

const inviteFlow = await runProductionFlow();
assert.equal(inviteFlow.result.createdNow, true);
assert.equal(inviteFlow.result.authSideOutcome, "invitation_requested");
assert.deepEqual(inviteFlow.harness.events, [
  "resolveUser",
  "inviteUser",
  "createOnboardingRecord",
  "linkAuthIdentity",
  "ensureMembership",
  "updateInvitedMembership",
  "markDeliverySent",
]);

const createFlow = await runProductionFlow({ mode: "create_user" });
assert.equal(createFlow.result.createdNow, true);
assert.equal(createFlow.result.authSideOutcome, "auth_user_created");
assert.deepEqual(createFlow.harness.events, [
  "resolveUser",
  "createUser",
  "createOnboardingRecord",
  "linkAuthIdentity",
  "ensureMembership",
  "activateDirectMembership",
  "markDirectMembershipCreated",
  "sendRecoveryLink",
  "markDeliverySent",
]);

const invalidIdentityCases = [
  {
    name: "existing mismatched user",
    resolveUser: async () => ({ ...authUser, email: "other@example.com" }),
  },
  {
    name: "invite mismatched result",
    inviteUser: async () => ({ ...invitedAuthUser, email: "other@example.com" }),
  },
  {
    name: "create mismatched result",
    mode: "create_user",
    createUser: async () => ({ ...createdAuthUser, email: "other@example.com" }),
  },
  {
    name: "missing invite result",
    inviteUser: async () => null,
  },
  {
    name: "missing UUID",
    inviteUser: async () => ({ ...invitedAuthUser, id: "" }),
  },
  {
    name: "missing email",
    inviteUser: async () => ({ ...invitedAuthUser, email: null }),
  },
  {
    name: "malformed UUID",
    inviteUser: async () => ({ ...invitedAuthUser, id: "not-a-uuid" }),
  },
  {
    name: "malformed email",
    inviteUser: async () => ({ ...invitedAuthUser, email: "not-an-email" }),
  },
  {
    name: "ambiguous lookup",
    resolveUser: async () => {
      throw new privilegedAuthModule.InvitationAuthIdentityError(
        "invitation_auth_identity_ambiguous",
      );
    },
  },
  {
    name: "unexpected Auth failure",
    resolveUser: async () => {
      throw new Error("unexpected Auth failure");
    },
  },
];
for (const testCase of invalidIdentityCases) {
  const harness = createFlowHarness();
  await assert.rejects(
    runProductionFlow({ ...testCase, harness }),
    testCase.name === "unexpected Auth failure"
      ? /unexpected Auth failure/
      : /invitation_auth_identity_/,
    testCase.name,
  );
  assertZeroApplicationMutations(harness.counts, testCase.name);
}

const persistedLookupEvents = [];
const validPersistedUser =
  await onboardingRepositoryModule.resolveInvitationAuthUser(
    {
      findUserByEmail: async () => {
        throw new Error("persisted IDs must not fall back to email lookup");
      },
      findUserById: async (id, email) => {
        persistedLookupEvents.push(`id:${id}:${email}`);
        return privilegedAuthModule.validateOnboardingAuthUser(authUser, email);
      },
    },
    authUser.id,
    invitation.email_normalized,
  );
assert.equal(validPersistedUser, authUser);
assert.deepEqual(persistedLookupEvents, [
  `id:${authUser.id}:${invitation.email_normalized}`,
]);
await assert.rejects(
  onboardingRepositoryModule.resolveInvitationAuthUser(
    {
      findUserByEmail: async () => null,
      findUserById: async () => ({ ...authUser, email: "other@example.com" }),
    },
    authUser.id,
    invitation.email_normalized,
  ),
  /invitation_auth_identity_mismatch/,
);

const deliveryFailureHarness = createFlowHarness({ failAt: "sendMagicLink" });
await assert.rejects(
  runProductionFlow({
    resolveUser: async () => authUser,
    harness: deliveryFailureHarness,
  }),
  /sendMagicLink failed/,
);
assert.deepEqual(deliveryFailureHarness.events, [
  "resolveUser",
  "createOnboardingRecord",
  "linkAuthIdentity",
  "ensureMembership",
  "sendMagicLink",
  "markDeliveryFailure",
]);

const membershipFailureHarness = createFlowHarness({ failAt: "ensureMembership" });
await assert.rejects(
  runProductionFlow({ harness: membershipFailureHarness }),
  /ensureMembership failed/,
);
assert.deepEqual(membershipFailureHarness.events, [
  "resolveUser",
  "inviteUser",
  "createOnboardingRecord",
  "linkAuthIdentity",
  "ensureMembership",
  "markDeliveryFailure",
]);

const inviteRecordFailureHarness = createFlowHarness({
  failAt: "createOnboardingRecord",
});
const inviteRecordFailure = await captureProductionFlowError({
  harness: inviteRecordFailureHarness,
});
assertRecordPersistenceOutcome(
  inviteRecordFailure,
  "invitation_requested",
  "record_failed_after_auth_success",
);
assert.deepEqual(inviteRecordFailureHarness.events, [
  "resolveUser",
  "inviteUser",
  "createOnboardingRecord",
]);
assert.deepEqual(inviteRecordFailureHarness.counts, {
  createOnboardingRecord: 1,
  membershipWrites: 0,
  invitationStateWrites: 0,
  deliveryStateWrites: 0,
  retryStateWrites: 0,
});

const createRecordFailureHarness = createFlowHarness({
  failAt: "createOnboardingRecord",
});
const createRecordFailure = await captureProductionFlowError({
  mode: "create_user",
  harness: createRecordFailureHarness,
});
assertRecordPersistenceOutcome(
  createRecordFailure,
  "auth_user_created",
  "record_failed_after_auth_success",
);
assert.deepEqual(createRecordFailureHarness.events, [
  "resolveUser",
  "createUser",
  "createOnboardingRecord",
]);

const existingRecordFailureHarness = createFlowHarness({
  failAt: "createOnboardingRecord",
});
const existingRecordFailure = await captureProductionFlowError({
  resolveUser: async () => authUser,
  harness: existingRecordFailureHarness,
});
assertRecordPersistenceOutcome(
  existingRecordFailure,
  "existing_identity",
  "record_failed",
);
assert.equal(
  onboardingRepositoryModule.onboardingPersistenceMessageKey(
    new onboardingRepositoryModule.OnboardingRecordPersistenceError(
      "none",
      new Error("no Auth-side success"),
    ),
  ),
  "record_failed",
);

const deliveryStateFailureHarness = createFlowHarness({
  failAt: "markDeliverySent",
});
const deliveryStateFailure = await captureProductionFlowError({
    resolveUser: async () => authUser,
    harness: deliveryStateFailureHarness,
});
assert.match(deliveryStateFailure.message, /markDeliverySent failed/);
assert.equal(
  onboardingRepositoryModule.onboardingFlowMessageKey(deliveryStateFailure),
  "delivery_failed",
);
assert.deepEqual(deliveryStateFailureHarness.events, [
  "resolveUser",
  "createOnboardingRecord",
  "linkAuthIdentity",
  "ensureMembership",
  "sendMagicLink",
  "markDeliverySent",
  "markDeliveryFailure",
]);

let retryInviteCalls = 0;
const firstAttemptHarness = createFlowHarness({
  failAt: "createOnboardingRecord",
});
const firstInviteRetryError = await captureProductionFlowError({
    inviteUser: async () => {
      retryInviteCalls += 1;
      return invitedAuthUser;
    },
    harness: firstAttemptHarness,
});
assertRecordPersistenceOutcome(
  firstInviteRetryError,
  "invitation_requested",
  "record_failed_after_auth_success",
);
const retryHarness = createFlowHarness();
const retried = await runProductionFlow({
  resolveUser: async () => invitedAuthUser,
  inviteUser: async () => {
    retryInviteCalls += 1;
    throw new Error("retry must rediscover the existing Auth identity");
  },
  harness: retryHarness,
});
assert.equal(retried.result.createdNow, false);
assert.equal(retried.result.authSideOutcome, "existing_identity");
assert.equal(retryInviteCalls, 1);
assert.deepEqual(retryHarness.events, [
  "resolveUser",
  "createOnboardingRecord",
  "linkAuthIdentity",
  "ensureMembership",
  "sendMagicLink",
  "markDeliverySent",
]);

let retryCreateCalls = 0;
const firstCreateAttemptHarness = createFlowHarness({
  failAt: "createOnboardingRecord",
});
const firstCreateRetryError = await captureProductionFlowError({
  mode: "create_user",
  createUser: async () => {
    retryCreateCalls += 1;
    return createdAuthUser;
  },
  harness: firstCreateAttemptHarness,
});
assertRecordPersistenceOutcome(
  firstCreateRetryError,
  "auth_user_created",
  "record_failed_after_auth_success",
);
const createRetryHarness = createFlowHarness();
const createRetried = await runProductionFlow({
  mode: "create_user",
  resolveUser: async () => createdAuthUser,
  createUser: async () => {
    retryCreateCalls += 1;
    throw new Error("retry must rediscover the created Auth identity");
  },
  harness: createRetryHarness,
});
assert.equal(createRetried.result.createdNow, false);
assert.equal(createRetried.result.authSideOutcome, "existing_identity");
assert.equal(retryCreateCalls, 1);
assert.deepEqual(createRetryHarness.events, [
  "resolveUser",
  "createOnboardingRecord",
  "linkAuthIdentity",
  "ensureMembership",
  "activateDirectMembership",
  "markDirectMembershipCreated",
  "sendMagicLink",
  "markDeliverySent",
]);

const successEvents = [];
await onboardingRepositoryModule.executeInvitationResendAttempt({
  attempt: async () => successEvents.push("deliver"),
  persistSuccess: async () => successEvents.push("retry"),
  persistFailure: async () => successEvents.push("unexpected-failure"),
});
assert.deepEqual(successEvents, ["deliver", "retry"]);

const deliveryFailure = new Error("delivery failed");
const failureEvents = [];
await assert.rejects(
  onboardingRepositoryModule.executeInvitationResendAttempt({
    attempt: async () => {
      failureEvents.push("deliver");
      throw deliveryFailure;
    },
    persistSuccess: async () => failureEvents.push("unexpected-success"),
    persistFailure: async (error) => {
      assert.equal(error, deliveryFailure);
      failureEvents.push("failure-and-retry");
    },
  }),
  (error) => error === deliveryFailure,
);
assert.deepEqual(failureEvents, ["deliver", "failure-and-retry"]);

const persistenceFailure = new Error("persistence failed");
const persistenceEvents = [];
await assert.rejects(
  onboardingRepositoryModule.executeInvitationResendAttempt({
    attempt: async () => persistenceEvents.push("deliver"),
    persistSuccess: async () => {
      persistenceEvents.push("persist-success");
      throw persistenceFailure;
    },
    persistFailure: async (error) => {
      assert.equal(error, persistenceFailure);
      persistenceEvents.push("persist-failure");
    },
  }),
  (error) => error === persistenceFailure,
);
assert.deepEqual(persistenceEvents, [
  "deliver",
  "persist-success",
  "persist-failure",
]);
assert.deepEqual(
  onboardingRepositoryModule.requireSingleMutation(
    { id: invitation.id },
    null,
    "zero mutation",
  ),
  { id: invitation.id },
);
assert.throws(
  () =>
    onboardingRepositoryModule.requireSingleMutation(
      null,
      null,
      "zero mutation",
    ),
  /zero mutation/,
);

// 1. Retained historical self_signup rows remain pending and keep their
// distinct lifecycle list state; this is not a public onboarding path.
assert.match(tableSql("public.organization_memberships"), /'self_signup'/u);
assert.match(read("supabase/config.toml"), /^enable_signup = false$/mu);
assert.equal(
  onboarding.memberListState(
    { ...membership, status: "pending", onboarding_method: "self_signup" },
    undefined,
    now,
  ),
  "pending_self_signup",
);

// 2. H2 approval accepts role and exact Ensemble assignments in one scoped RPC.
assert.match(adminActions, /approve_member_with_ensemble_assignments/);
assert.match(adminActions, /target_ensemble_assignments/);
assert.equal(
  onboarding.canManuallyApproveMembership({
    onboardingMethod: "self_signup",
    role: "member",
    status: "pending",
  }),
  true,
);
for (const onboardingMethod of ["admin_invite", "admin_created"]) {
  assert.equal(
    onboarding.canManuallyApproveMembership({
      onboardingMethod,
      role: "member",
      status: "pending",
    }),
    false,
  );
}
assert.match(adminActions, /onboardingMethod: target\.onboarding_method/u);
assert.match(memberRoleForms, /onboardingMethod: member\.onboardingMethod/u);

// 3. New-address invitations use the server-side Supabase invitation API.
assert.match(actions, /inviteOnboardingAuthUser/);
assert.match(privilegedClient, /\.auth\.admin\.inviteUserByEmail/);

// Invitation assignments and role come from server-persisted intent.
assert.match(tableSql("public.choir_invitations"), /intended_role text NOT NULL/u);
assert.match(accept, /public\.choir_invitation_ensemble_assignments/u);
assert.match(accept, /role = selected_invitation\.intended_role/u);
assert.match(accept, /status = 'active'/u);
assert.match(accept, /invitation\.id = target_invitation_id/u);
assert.match(accept, /invitation\.auth_user_id = requester_id/u);
assert.match(accept, /membership\.user_id = requester_id/u);
assert.match(accept, /selected_invitation\.cancelled_at is not null/u);
assert.match(accept, /selected_invitation\.expires_at <= pg_catalog\.now\(\)/u);
assert.match(accept, /if selected_invitation\.accepted_at is not null then[\s\S]+return query/u);
assert.match(accept, /Accepted invitation has no active membership/u);
assert.match(accept, /Only a pending invitation membership can be accepted/u);

// 9. Unaccepted invitations expose resend and cancellation actions.
assert.match(actions, /resendMemberInvitationAction/);
assert.match(memberPage, /actions\.resend/);
assert.match(memberPage, /cancelScopedMemberInvitationAction/);

// 10. Direct creation uses the server-only Auth admin create API.
assert.match(actions, /createOnboardingAuthUser/);
assert.match(privilegedClient, /\.auth\.admin\.createUser/);

// 11. Secure setup links are the direct-creation default.
assert.match(actions, /sendOnboardingRecoveryLink/);
assert.match(privilegedClient, /\.auth\.resetPasswordForEmail/);
assert.match(formClient, /name="setup_method" type="hidden" value="secure_link"/);

// 12. Direct guests are active choir memberships with guest-only fields.
const guestData = new FormData();
guestData.set("email", " GUEST@Example.com ");
guestData.set("display_name", "Guest Singer");
guestData.set("guest_can_view_sheet_music", "on");
const parsedGuest = onboarding.parseAdminOnboardingInput(
  "create_guest",
  guestData,
);
assert.equal(parsedGuest.data?.role, "guest");
assert.equal(parsedGuest.data?.email, "guest@example.com");
assert.equal(parsedGuest.data?.guestCanViewSheetMusic, true);

// 13. Guest permissions continue through the existing scoped helper.
assert.match(functionSql("private.can_guest_view_sheet_music"), /role = 'guest'[\s\S]+guest_can_view_sheet_music/u);

// 14. Existing Auth users gain a choir membership without a global Auth scan.
assert.match(actions, /resolveExactAuthUserByEmail/);
assert.match(onboardingRepository, /\.select\("user_id, email_normalized"\)/);
assert.match(onboardingRepository, /\.eq\("email_normalized", normalizedEmail\)/);
assert.match(privilegedClient, /\.auth\.admin\.getUserById/);
// The routine resolution path still never scans the Auth directory. Exactly
// one scan exists, in findOnboardingAuthUserByEmail, and it is only reachable
// from a resend whose invitation is in the orphan state a failed first attempt
// leaves behind: no auth_user_id, no membership, never delivered.
assert.equal(
  (privilegedClient.match(/\.auth\.admin\.listUsers/gu) ?? []).length,
  1,
  "the Auth directory may only be scanned from the single recovery lookup",
);
assert.match(
  privilegedClient,
  /export async function findOnboardingAuthUserByEmail/,
);
assert.match(
  actions,
  /findUserInAuthDirectory:\s*\n\s*invitationNeedsAuthIdentityRecovery\(invitation\)\s*\n\s*\? findOnboardingAuthUserByEmail\s*\n\s*: undefined,/,
  "the recovery lookup must stay gated on the orphan invitation state",
);
// The first-attempt flow reaches the directory through exactly one channel,
// recoverExistingUser, and only after Auth itself has refused the address as
// one it already owns. Privacy-safe removal deletes the membership row that
// used to carry the email -> identity mapping, so without this a re-invitation
// would collide with its own earlier identity forever. It is still not a
// routine scan: a genuinely new invitee never triggers it, because nothing
// refuses their address.
const firstAttemptFlow = actions.slice(
  actions.indexOf("async function runAdminOnboarding"),
  actions.indexOf("export async function inviteMemberAction"),
);
assert.doesNotMatch(
  firstAttemptFlow,
  /findUserInAuthDirectory/u,
  "the first-attempt flow must not take the resend path's directory channel",
);
assert.equal(
  (firstAttemptFlow.match(/findOnboardingAuthUserByEmail/gu) ?? []).length,
  1,
  "the first-attempt flow may reference the directory lookup exactly once",
);
assert.match(
  firstAttemptFlow,
  /recoverExistingUser:\s*\(\)\s*=>\s*findOnboardingAuthUserByEmail\(input\.email\),/u,
  "the first-attempt directory lookup must be the gated recovery channel",
);
assert.match(
  onboardingRepository,
  /if \(!recoverExistingUser \|\| !isAuthEmailExistsError\(error\)\) \{\s*\n\s*throw error;\s*\n\s*\}\s*\n\s*\n\s*const recovered = await recoverExistingUser\(\);/u,
  "recovery may only run after Auth refuses the address as already registered",
);
assert.match(
  onboardingRepository,
  /invitation\.auth_user_id === null &&[\s\S]{0,400}?invitation\.delivery_status === "preparing"/u,
);
// Each invitation transition must bind the invitation and Auth user.
for (const transition of [
  "ensure_ensemble_onboarding_membership",
  "apply_ensemble_onboarding_membership_state",
]) {
  assert.match(
    actions,
    new RegExp(
      `\\.rpc\\("${transition}", \\{[\\s\\S]{0,180}?target_invitation_id: invitationId,[\\s\\S]{0,120}?target_auth_user_id:`,
      "u",
    ),
    `${transition} must bind both invitation and identity`,
  );
}
assert.doesNotMatch(tableSql("public.organization_memberships"), /\borganization_id\b/u);
assert.match(migration, /UNIQUE \(user_id\)/u);
assert.match(functionSql("private.current_active_membership"), /private\.current_auth_user_id\(\)/u);

// 15. Duplicate memberships and active invitations are constrained per choir.
assert.match(migration, /profiles_organization_email_normalized_key/);
assert.match(migration, /choir_invitations_active_email_key/);

// 16. Every administrative entry point requires an active admin context.
assert.match(actions, /requireAdmin\(/g);
assert.match(createInvitation, /private\.control_plane_actor\(\s*'membership_administration'[\s\S]+membership\.role in \('owner', 'admin'\)/u);
assert.match(cancel, /actor_membership\.role in \('owner', 'admin'\)/u);

// 17. Client role input cannot assign unsupported elevated roles.
const forbiddenRole = new FormData();
forbiddenRole.set("email", "person@example.com");
forbiddenRole.set("role", "system_admin");
assert.equal(
  onboarding.parseAdminOnboardingInput("invite", forbiddenRole).error,
  "invalid_role",
);

// 18. Service-role credentials remain inside a server-only module/action.
assert.match(privilegedClient, /import "server-only"/);
assert.match(serviceConfig, /SUPABASE_SERVICE_ROLE_KEY/);
assert.match(onboardingRepository, /constructor\(readonly choirContext: ChoirContext\)/);
assert.doesNotMatch(actions, /auth\.admin/);
assert.doesNotMatch(onboardingRepository, /auth\.admin|createAuthAdminClient/);
// The Auth Admin client is exported for exactly one consumer: the privileged
// global identity deletion worker (privacy-safe deletion, Batch B), which is
// the only place in the application allowed to call auth.admin.deleteUser.
// Onboarding still reaches GoTrue only through the named operations above.
assert.match(privilegedClient, /export function createAuthAdminClient/);
{
  const adminClientImporters = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(?:ts|tsx)$/u.test(entry)) continue;
      const normalized = full.split(path.sep).join("/");
      if (normalized === "lib/supabase/privileged-client.ts") continue;
      if (read(normalized).includes("createAuthAdminClient")) {
        adminClientImporters.push(normalized);
      }
    }
  };
  for (const root of ["app", "components", "lib"]) walk(root);
  assert.deepEqual(
    adminClientImporters,
    ["lib/privileged/global-identity-deletion.ts"],
    "the Auth Admin client must stay reachable from one privileged module only",
  );
}
assert.doesNotMatch(formClient, /SUPABASE_SERVICE_ROLE_KEY|supabase\/admin/);

// 19. Delivery failures remain visible and retryable instead of becoming orphans.
assert.equal(
  onboarding.memberListState(
    { ...membership, account_setup_status: "delivery_failed" },
    undefined,
    now,
  ),
  "invitation_failed",
);
assert.match(actions, /delivery_status: "failed"/);
assert.match(actions, /retry_count: invitation\.retry_count \+ 1/);

// 20. Member-list state rendering covers every requested onboarding variant.
assert.equal(
  onboarding.memberListState(membership, invitation, now),
  "invited",
);
assert.equal(
  onboarding.memberListState(
    membership,
    { ...invitation, expires_at: "2026-07-31T12:00:00.000Z" },
    now,
  ),
  "invitation_expired",
);
assert.equal(onboarding.memberListState(membership, undefined, now), "active");
assert.equal(
  onboarding.memberListState(
    { ...membership, role: "guest", guest_access_expires_at: "2026-08-08T12:00:00.000Z" },
    undefined,
    now,
  ),
  "guest_expiring",
);
assert.match(memberPage, /MemberStateChip/);
assert.match(acceptanceRoute, /target_invitation_id: invitationId/);
assert.match(invitationHandler, /JSON\.stringify\(\{ invitationId \}\)/);

// 21. Email is shown only while a membership is pending; the backend value is
// retained for identity matching, invitations, and a possible later rollout.
assert.equal(
  onboarding.shouldDisplayMemberEmail({ status: "pending" }),
  true,
);
for (const status of ["active", "inactive", "rejected", "blocked"]) {
  assert.equal(onboarding.shouldDisplayMemberEmail({ status }), false);
}
assert.match(memberPage, /membership\.status === "pending"/);
assert.match(memberPage, /invitationByEmail\.get\(membership\.email_normalized\)/);

// 22. Invitation creation, cancellation, optional pending withdrawal, and audit
// attribution are delegated to membership-specific transactional RPCs. Neither
// flow deletes the global Auth identity.
assert.match(
  creationAction,
  /\.rpc\("create_ensemble_aware_organization_invitation", \{/,
);
assert.doesNotMatch(creationAction, /target_organization_id/);
assert.match(creationAction, /target_invitation_id: invitationId/);
assert.match(creationAction, /target_email_normalized: input\.email/);
assert.match(creationAction, /target_ensemble_assignments:/);
assert.match(creationAction, /target_onboarding_method: onboardingMethodForMode\(mode\)/);
assert.match(creationAction, /\.single\(\)/);
assert.doesNotMatch(creationAction, /\.from\("choir_invitations"\)|appendAudit/);

assert.match(cancellationAction, /\.rpc\("cancel_member_invitation", \{/);
assert.doesNotMatch(cancellationAction, /target_organization_id/);
assert.match(cancellationAction, /target_invitation_id: invitationId/);
assert.match(cancellationAction, /target_failed_record: false/);
assert.doesNotMatch(cancellationAction, /\.from\("choir_invitations"\)|update_member_status|appendAudit/);

assert.match(failedInvitationCleanupAction, /\.rpc\("cancel_member_invitation", \{/);
assert.doesNotMatch(failedInvitationCleanupAction, /target_organization_id/);
assert.match(failedInvitationCleanupAction, /target_invitation_id: invitationId/);
assert.match(failedInvitationCleanupAction, /target_failed_record: true/);
assert.doesNotMatch(failedInvitationCleanupAction, /\.from\("choir_invitations"\)|update_member_status|appendAudit/);
assert.doesNotMatch(actions, /\.auth\.admin\.deleteUser|deleteUser\s*\(/);
assert.match(createInvitation, /SECURITY DEFINER\s+SET search_path TO ''/u);
assert.match(createInvitation, /target_invitation_id uuid[\s\S]+insert into public\.choir_invitations \([\s\S]+id,[\s\S]+target_invitation_id/u);
assert.match(createInvitation, /organization\.invitation_created/u);
assert.match(cancel, /perform public\.update_member_status\([\s\S]+organization\.invitation_cancelled/u);
assert.doesNotMatch(createInvitation + cancel, /delete\s+from\s+auth\.users/iu);
assert.match(memberPage, /deleteScopedMemberInvitationAction/);
assert.match(
  memberPage,
  /canDelete: isOpen && invitation\.deliveryStatus === "failed"/,
);
assert.match(
  memberPage,
  /\{canDelete \? \([\s\S]+action=\{deleteFailed\}/,
);

// 23. The server-only onboarding client has only the table privileges used by
// membership creation/update and voice-group validation.
const serviceGrants = migration.split("\n").filter(line =>
  /^GRANT .* ON TABLE public\.(?:profiles|voice_groups|organization_memberships) TO service_role;/u.test(line));
assert.deepEqual(serviceGrants.sort(), [
  "GRANT SELECT,INSERT,UPDATE ON TABLE public.profiles TO service_role;",
  "GRANT SELECT ON TABLE public.voice_groups TO service_role;",
  "GRANT SELECT ON TABLE public.organization_memberships TO service_role;",
].sort());

// 24. Guest management stays compact and uses the shared exact Ensemble model.
assert.match(memberPage, /EnsembleAssignmentFields/u);
assert.match(memberPage, /ensembleAssignments/u);
assert.doesNotMatch(memberPage, /legacyOnboardingVoiceGroupId/u);
assert.doesNotMatch(memberPage, /updateScopedMemberVoiceAction/u);
assert.match(
  memberPage,
  /member\.status === "active" &&\s*member\.role !== "owner"/,
);
assert.match(memberRoleForms, /useScopedAdminAction/u);
assert.match(memberRoleForms, /updateScopedMemberRoleAction/u);
assert.match(memberRoleForms, /guest_access_expires_at/u);
assert.match(memberRoleForms, /guest_can_view_sheet_music/u);
assert.doesNotMatch(memberRoleForms, /updateMemberRoleAction|convertGuestToMemberAction/u);

console.log("24 hybrid member-onboarding checks passed");

function membershipFixture() {
  return {
    id: "20000000-0000-4000-8000-000000000001",
    user_id: "10000000-0000-4000-8000-000000000001",
    organization_id: "00000000-0000-0000-0000-000000000001",
    email_normalized: "member@example.com",
    display_name: "Member",
    role: "member",
    status: "active",
    onboarding_method: "self_signup",
    account_setup_status: "ready",
    guest_can_view_sheet_music: false,
    guest_access_expires_at: null,
    approved_at: null,
    approved_by: null,
    deactivated_at: null,
    deactivated_by: null,
    deactivation_reason: null,
    rejected_at: null,
    rejected_by: null,
    reject_reason: null,
    created_at: "2026-08-01T10:00:00.000Z",
    updated_at: "2026-08-01T10:00:00.000Z",
  };
}

function invitationFixture() {
  return {
    id: "30000000-0000-4000-8000-000000000001",
    organization_id: "00000000-0000-0000-0000-000000000001",
    email_normalized: "member@example.com",
    display_name: "Member",
    intended_role: "member",
    intended_status: "active",
    guest_can_view_sheet_music: false,
    guest_access_expires_at: null,
    onboarding_method: "admin_invite",
    delivery_kind: "invite",
    delivery_status: "sent",
    delivery_error: null,
    requires_password_setup: true,
    auth_user_id: membership.user_id,
    invited_by: "40000000-0000-4000-8000-000000000001",
    invited_at: "2026-08-01T10:00:00.000Z",
    last_sent_at: "2026-08-01T10:00:00.000Z",
    expires_at: "2026-08-02T12:00:00.000Z",
    accepted_at: null,
    cancelled_at: null,
    retry_count: 0,
    created_at: "2026-08-01T10:00:00.000Z",
    updated_at: "2026-08-01T10:00:00.000Z",
  };
}

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}
