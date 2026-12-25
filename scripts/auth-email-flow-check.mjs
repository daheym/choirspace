import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}

const authEmailErrors = await importTypeScriptModule(
  "lib/supabase/auth-email-errors.ts",
);
const onboarding = await importTypeScriptModule("lib/member-onboarding.ts");
const onboardingRepositoryModule = await importTypeScriptModule(
  "lib/privileged/member-onboarding-repository.ts",
);
const emailActionLinks = await importTypeScriptModule(
  "lib/supabase/email-action-link.ts",
);

const privilegedClient = read("lib/supabase/privileged-client.ts");
const memberOnboardingActions = read("lib/actions/member-onboarding.ts");
const adminFeedback = read("lib/admin-feedback.ts");
const adminFeedbackComponent = read("components/AdminFeedback.tsx");
const adminMemberControls = read("components/admin/AdminMemberControls.tsx");
const callbackRoute = read("app/auth/callback/route.ts");
const invitationHandler = read("components/InvitationSessionHandler.tsx");
const recoveryHandler = read("components/RecoverySessionHandler.tsx");
const recoveryHashHandler = read("components/RecoveryHashHandler.tsx");
const recoveryRedirectPage = read("app/auth/recovery-redirect/page.tsx");
const recoverySessionRoute = read("app/auth/recovery-session/route.ts");
const resetPasswordPage = read("app/reset-password/page.tsx");
const resetPasswordAction = read("lib/actions/password-recovery.ts");
const requestPasswordRecoveryAction = read(
  "lib/actions/request-password-recovery.ts",
);
const recoveryActiveSessionSpec = read("tests/recovery-active-session.spec.ts");
const databaseSecurityWorkflow = read(
  ".github/workflows/database-rls-regression.yml",
);
const disposableDatabase = read("scripts/lib/disposable-database.mjs");
const forgotPasswordForm = read("components/ForgotPasswordForm.tsx");
const proxy = read("proxy.ts");
const englishMessages = JSON.parse(read("messages/en.json"));
const germanMessages = JSON.parse(read("messages/de.json"));
const supabaseConfig = read("supabase/config.toml");
const authEmailTemplates = {
  invite: read("supabase/templates/invite.html"),
  magiclink: read("supabase/templates/magic-link.html"),
  recovery: read("supabase/templates/recovery.html"),
};

let checkCount = 0;
let browserImportIndex = 0;
function check(label, fn) {
  fn();
  checkCount += 1;
}

// ---------------------------------------------------------------------------
// Part 1: Supabase Auth email-cooldown (429 over_email_send_rate_limit)
// ---------------------------------------------------------------------------

check("cooldown error is detected only for the exact status+code pair", () => {
  const cooldownError = Object.assign(
    new Error(
      "For security purposes, you can only request this after 21 seconds.",
    ),
    { status: 429, code: "over_email_send_rate_limit" },
  );
  assert.equal(authEmailErrors.isAuthEmailRateLimitError(cooldownError), true);

  const messageOnlyFallback = Object.assign(
    new Error(
      "For security purposes, you can only request this after 40 seconds.",
    ),
    { status: 429 },
  );
  assert.equal(
    authEmailErrors.isAuthEmailRateLimitError(messageOnlyFallback),
    true,
    "a 429 with the known message shape is still recognized without .code",
  );

  const unrelated404 = Object.assign(new Error("not found"), {
    status: 404,
    code: "user_not_found",
  });
  assert.equal(authEmailErrors.isAuthEmailRateLimitError(unrelated404), false);

  const otherRateLimit = Object.assign(
    new Error("email rate limit exceeded"),
    { status: 429, code: "over_email_send_rate_limit" },
  );
  assert.equal(authEmailErrors.isAuthEmailRateLimitError(otherRateLimit), true);

  assert.equal(authEmailErrors.isAuthEmailRateLimitError(null), false);
  assert.equal(authEmailErrors.isAuthEmailRateLimitError("string"), false);
});

check("AuthEmailRateLimitError parses the retry-after seconds", () => {
  const cause = Object.assign(
    new Error(
      "For security purposes, you can only request this after 21 seconds.",
    ),
    { status: 429, code: "over_email_send_rate_limit" },
  );
  const wrapped = authEmailErrors.toAuthEmailRateLimitError(cause);
  assert.ok(wrapped instanceof authEmailErrors.AuthEmailRateLimitError);
  assert.equal(wrapped.retryAfterSeconds, 21);
  assert.equal(wrapped.cause, cause);

  assert.equal(
    authEmailErrors.toAuthEmailRateLimitError(
      Object.assign(new Error("boom"), { status: 500 }),
    ),
    null,
  );
});

check(
  "privileged Auth calls that can send email translate the cooldown before any generic wrapping",
  () => {
    assert.match(
      privilegedClient,
      /toAuthEmailRateLimitError\(error\)\s*\?\?\s*error/,
    );
    assert.match(
      privilegedClient,
      /const rateLimitError = toAuthEmailRateLimitError\(error\);\s*\n\s*if \(rateLimitError\) throw rateLimitError;/,
    );
    // Every function that reaches GoTrue's email-sending endpoints is covered.
    for (const fn of [
      "sendOnboardingMagicLink",
      "sendOnboardingRecoveryLink",
      "inviteOnboardingAuthUser",
    ]) {
      const start = privilegedClient.indexOf(`function ${fn}(`);
      assert.ok(start > -1, `${fn} not found`);
      const nextFunctionStart = privilegedClient.indexOf(
        "\nexport async function",
        start + 1,
      );
      const body = privilegedClient.slice(
        start,
        nextFunctionStart === -1 ? undefined : nextFunctionStart,
      );
      assert.match(
        body,
        /toAuthEmailRateLimitError|rateLimitError/,
        `${fn} does not check for the email-send cooldown`,
      );
    }
  },
);

check(
  "onboardingFlowMessageKey maps the cooldown to its own dedicated key, not delivery_failed",
  () => {
    const cooldownError = new onboardingRepositoryModule.AuthEmailRateLimitError(
      Object.assign(new Error("cooldown"), {
        status: 429,
        code: "over_email_send_rate_limit",
      }),
    );
    assert.equal(
      onboardingRepositoryModule.onboardingFlowMessageKey(cooldownError),
      "email_send_cooldown",
    );
    assert.notEqual(
      onboardingRepositoryModule.onboardingFlowMessageKey(cooldownError),
      onboardingRepositoryModule.onboardingFlowMessageKey(new Error("other")),
    );
  },
);

for (const messages of [englishMessages, germanMessages]) {
  check("email_send_cooldown and invitation_resend_cooldown are localized", () => {
    assert.equal(
      typeof messages.admin.memberOnboarding.messages.email_send_cooldown,
      "string",
    );
    assert.equal(
      typeof messages.admin.feedback.invitation_resend_cooldown,
      "string",
    );
    assert.equal(
      typeof messages.admin.memberOnboarding.actions.resendCooldown,
      "string",
    );
    assert.match(
      messages.admin.memberOnboarding.actions.resendCooldown,
      /\{seconds\}/,
    );
  });
}

check(
  "invitation_resend_cooldown is a distinct, non-error feedback key",
  () => {
    assert.match(adminFeedback, /invitation_resend_cooldown: "invitation_resend_cooldown"/);
    assert.doesNotMatch(
      adminFeedback.slice(
        adminFeedback.indexOf("adminFeedbackErrorKeys"),
        adminFeedback.indexOf("adminFeedbackInfoKeys"),
      ),
      /invitation_resend_cooldown/,
      "the cooldown key must not be tagged as an error",
    );
    assert.match(adminFeedback, /adminFeedbackInfoKeys[\s\S]*invitation_resend_cooldown/);
    assert.match(adminFeedbackComponent, /adminFeedbackInfoKeys\.has\(feedbackKey\)/);
  },
);

// --- First attempt (invite / create_user) production flow -----------------

function invitationFixture() {
  return {
    id: "30000000-0000-4000-8000-000000000001",
    email_normalized: "member@example.com",
    display_name: "Member",
    intended_role: "member",
    voice_group_id: null,
    onboarding_method: "admin_invite",
    delivery_kind: "invite",
    delivery_status: "preparing",
    delivery_error: null,
    requires_password_setup: true,
    auth_user_id: null,
    retry_count: 0,
  };
}

const flowInput = {
  email: "member@example.com",
  displayName: "Member",
  role: "member",
  voiceGroupId: null,
  guestAccessExpiresAt: null,
  guestCanViewSheetMusic: false,
};
const invitedAuthUser = {
  id: "10000000-0000-4000-8000-000000000002",
  email: "member@example.com",
  emailConfirmedAt: null,
};
const createdAuthUser = {
  id: "10000000-0000-4000-8000-000000000003",
  email: "member@example.com",
  emailConfirmedAt: "2026-08-01T10:00:00.000Z",
};

function createFlowHarness({ throwFrom } = {}) {
  const events = [];
  const record = (name) => {
    events.push(name);
    if (throwFrom === name) {
      throw new onboardingRepositoryModule.AuthEmailRateLimitError(
        Object.assign(
          new Error(
            "For security purposes, you can only request this after 21 seconds.",
          ),
          { status: 429, code: "over_email_send_rate_limit" },
        ),
      );
    }
  };
  return {
    events,
    dependencies: {
      createOnboardingRecord: async () => {
        record("createOnboardingRecord");
        return invitationFixture();
      },
      ensureMembership: async () => {
        record("ensureMembership");
        return {};
      },
      linkAuthIdentity: async () => {
        record("linkAuthIdentity");
      },
      updateInvitedMembership: async () => {
        record("updateInvitedMembership");
      },
      activateDirectMembership: async () => {
        record("activateDirectMembership");
      },
      markDirectMembershipCreated: async () => {
        record("markDirectMembershipCreated");
      },
      sendMagicLink: async () => {
        record("sendMagicLink");
      },
      sendRecoveryLink: async () => {
        record("sendRecoveryLink");
      },
      markMembershipDeliveryFailure: async () => {
        record("markMembershipDeliveryFailure");
      },
      markDeliverySent: async () => {
        record("markDeliverySent");
      },
      markDeliveryFailure: async () => {
        record("markDeliveryFailure");
      },
    },
  };
}

async function runProductionFlow({
  mode = "invite",
  resolveUser = async () => null,
  inviteUser = async () => invitedAuthUser,
  createUser = async () => createdAuthUser,
  harness = createFlowHarness(),
} = {}) {
  return {
    harness,
    result: await onboardingRepositoryModule.executeAdminOnboardingProductionFlow({
      mode,
      input: flowInput,
      auth: { resolveUser, inviteUser, createUser },
      dependencies: harness.dependencies,
    }),
  };
}

// 1. First invite succeeds end to end.
const firstInvite = await runProductionFlow();
check("first invite succeeds", () => {
  assert.equal(firstInvite.result.createdNow, true);
  assert.deepEqual(firstInvite.harness.events, [
    "createOnboardingRecord",
    "linkAuthIdentity",
    "ensureMembership",
    "updateInvitedMembership",
    "markDeliverySent",
  ]);
});

// First direct-create attempt also succeeds through to sendRecoveryLink.
const firstCreate = await runProductionFlow({ mode: "create_user" });
check("first create_user onboarding succeeds", () => {
  assert.equal(firstCreate.result.createdNow, true);
  assert.deepEqual(firstCreate.harness.events, [
    "createOnboardingRecord",
    "linkAuthIdentity",
    "ensureMembership",
    "activateDirectMembership",
    "markDirectMembershipCreated",
    "sendRecoveryLink",
    "markDeliverySent",
  ]);
});

// 2 & 3. A cooldown on the follow-up send is a dedicated outcome, and
// existing membership/invitation state is left exactly as it was: no
// markMembershipDeliveryFailure / markDeliveryFailure / retry bookkeeping
// runs, and no second identity-acquisition call happens.
const cooldownHarness = createFlowHarness({ throwFrom: "sendRecoveryLink" });
let cooldownRejection;
try {
  await runProductionFlow({ mode: "create_user", harness: cooldownHarness });
  assert.fail("expected the cooldown to reject the flow");
} catch (error) {
  cooldownRejection = error;
}
check(
  "a cooldown on the follow-up send is surfaced as AuthEmailRateLimitError and mutates nothing further",
  () => {
    assert.ok(
      cooldownRejection instanceof
        onboardingRepositoryModule.AuthEmailRateLimitError,
    );
    assert.equal(
      onboardingRepositoryModule.onboardingFlowMessageKey(cooldownRejection),
      "email_send_cooldown",
    );
    assert.deepEqual(cooldownHarness.events, [
      "createOnboardingRecord",
      "linkAuthIdentity",
      "ensureMembership",
      "activateDirectMembership",
      "markDirectMembershipCreated",
      "sendRecoveryLink",
    ]);
    assert.ok(
      !cooldownHarness.events.includes("markMembershipDeliveryFailure"),
      "cooldown must not mark the membership as delivery-failed",
    );
    assert.ok(
      !cooldownHarness.events.includes("markDeliveryFailure"),
      "cooldown must not record a delivery failure / bump retry_count",
    );
  },
);

// A non-cooldown delivery error is unaffected and still goes through the
// existing failure-persistence path.
const genuineFailureHarness = createFlowHarness();
genuineFailureHarness.dependencies.sendRecoveryLink = async () => {
  genuineFailureHarness.events.push("sendRecoveryLink");
  throw new Error("smtp exploded");
};
await assert.rejects(
  runProductionFlow({ mode: "create_user", harness: genuineFailureHarness }),
  /smtp exploded/,
);
check("a genuine (non-cooldown) delivery failure still persists failure state", () => {
  assert.deepEqual(genuineFailureHarness.events, [
    "createOnboardingRecord",
    "linkAuthIdentity",
    "ensureMembership",
    "activateDirectMembership",
    "markDirectMembershipCreated",
    "sendRecoveryLink",
    "markMembershipDeliveryFailure",
    "markDeliveryFailure",
  ]);
});

// --- Resend action wiring (static: the action module composes the pieces
// above around the real Server Action, including the client-visible feedback
// redirect and the retry_count/delivery_status skip for cooldowns). ---------

check(
  "resendMemberInvitationAction treats a cooldown as a dedicated, non-persisted outcome",
  () => {
    const resendSection = memberOnboardingActions.slice(
      memberOnboardingActions.indexOf(
        "async function runInvitationResend",
      ),
      memberOnboardingActions.indexOf(
        "export async function cancelMemberInvitationAction",
      ),
    );
    assert.match(
      resendSection,
      /shouldPersistFailure: \(error\) =>\s*\n\s*!\(error instanceof InvitationAuthIdentityError\) &&\s*\n\s*!\(error instanceof AuthEmailRateLimitError\)/,
    );
    assert.match(
      resendSection,
      /if \(error instanceof AuthEmailRateLimitError\) \{\s*\n\s*return adminFeedbackUrl\("admin:\/members", "invitation_resend_cooldown"\)/,
    );
    assert.match(memberOnboardingActions, /redirect\(await runInvitationResend\(formData\)\)/);
  },
);

// ---------------------------------------------------------------------------
// 4. Client-side resend cooldown becomes available again once it elapses.
// The React hook itself is not rendered here (no DOM test runner in this
// repo); this exercises the exact pure timing function the component's
// countdown is built on, plus a static check that the component wires it up
// and disables/relabels the button while cooling.
// ---------------------------------------------------------------------------

check("resend cooldown countdown reaches zero exactly when the window elapses", () => {
  const now = Date.parse("2026-08-16T12:00:00.000Z");
  const cooldownEndsAt =
    now + onboarding.RESEND_INVITATION_CLIENT_COOLDOWN_SECONDS * 1000;

  assert.equal(
    onboarding.resendCooldownRemainingSeconds(cooldownEndsAt, now),
    onboarding.RESEND_INVITATION_CLIENT_COOLDOWN_SECONDS,
  );
  assert.equal(
    onboarding.resendCooldownRemainingSeconds(cooldownEndsAt, cooldownEndsAt - 1),
    1,
  );
  assert.equal(
    onboarding.resendCooldownRemainingSeconds(cooldownEndsAt, cooldownEndsAt),
    0,
  );
  assert.equal(
    onboarding.resendCooldownRemainingSeconds(cooldownEndsAt, cooldownEndsAt + 5_000),
    0,
    "never goes negative once the cooldown is over",
  );
});

check("the resend button disables and relabels itself while cooling, using the shared constant", () => {
  assert.match(
    adminMemberControls,
    /RESEND_INVITATION_CLIENT_COOLDOWN_SECONDS,\s*\n\s*resendCooldownRemainingSeconds,/,
  );
  assert.match(
    adminMemberControls,
    /disabled=\{pending \|\| cooling\}/,
  );
  assert.match(
    adminMemberControls,
    /t\("actions\.resendCooldown", \{ seconds: remainingSeconds \}\)/,
  );
  assert.match(adminMemberControls, /<ResendInvitationButton setupLink=\{!isOpen\} \/>/);
});

// ---------------------------------------------------------------------------
// Part 2: recovery-link flow and session-proof alignment
// ---------------------------------------------------------------------------

check("email-action fragments are strict, typed and inert until a handler uses them", () => {
  const tokenHash = "a".repeat(64);
  assert.deepEqual(
    emailActionLinks.readEmailActionCredential(
      `#token_hash=${tokenHash}&type=invite`,
      ["invite", "magiclink"],
    ),
    { status: "ready", credential: { tokenHash, type: "invite" } },
  );
  assert.deepEqual(
    emailActionLinks.readEmailActionCredential("#access_token=legacy", ["invite"]),
    { status: "absent" },
  );
  for (const fragment of [
    `#token_hash=${tokenHash}&type=recovery`,
    `#token_hash=${tokenHash}&type=invite&next=https://attacker.invalid`,
    `#token_hash=${tokenHash}&token_hash=${tokenHash}&type=invite`,
    "#token_hash=short&type=invite",
  ]) {
    assert.deepEqual(
      emailActionLinks.readEmailActionCredential(fragment, ["invite", "magiclink"]),
      { status: "invalid" },
    );
  }
});

check("all Supabase-delivered onboarding emails use the explicit fragment gate", () => {
  assert.match(supabaseConfig, /otp_expiry = 86400/u);
  for (const [section, file] of [
    ["invite", "invite.html"],
    ["magic_link", "magic-link.html"],
    ["recovery", "recovery.html"],
  ]) {
    assert.match(
      supabaseConfig,
      new RegExp(`\\[auth\\.email\\.template\\.${section}\\][\\s\\S]*?content_path = "\\./supabase/templates/${file}"`, "u"),
    );
  }
  for (const [name, template] of Object.entries(authEmailTemplates)) {
    assert.match(template, /href="\{\{ \.RedirectTo \}\}#token_hash=\{\{ \.TokenHash \}\}/u, name);
    assert.doesNotMatch(template, /href="\{\{ \.ConfirmationURL \}\}"/u, name);
  }
  assert.match(authEmailTemplates.invite, /type=invite/u);
  assert.match(authEmailTemplates.magiclink, /type=magiclink/u);
  assert.match(authEmailTemplates.recovery, /type=recovery/u);
  assert.match(authEmailTemplates.recovery, /\{\{ \.Token \}\}/u);
});

check("the disposable Auth replay carries the configured email templates", () => {
  assert.match(disposableDatabase, /\[local_smtp\]/u);
  assert.doesNotMatch(disposableDatabase, /\[inbucket\]/u);
  assert.match(
    disposableDatabase,
    /copyFileSync\(path.join\(root, "supabase\/templates", file\), path.join\(workdir, "supabase\/templates", file\)\)/u,
  );
  for (const filename of ["invite.html", "magic-link.html", "recovery.html"]) {
    assert.match(disposableDatabase, new RegExp(`"${filename}"`, "u"));
  }
});

check("invitation, setup and recovery handlers verify token hashes only from a button", () => {
  for (const handler of [invitationHandler, recoveryHandler]) {
    assert.match(handler, /readEmailActionCredential/u);
    assert.match(handler, /onClick=\{confirmEmailAction\}/u);
  }
  assert.match(invitationHandler, /auth\.verifyOtp\(\{/u);
  assert.match(invitationHandler, /token_hash: credential\.tokenHash/u);
  assert.match(recoverySessionRoute, /auth\.verifyOtp\(verification\)/u);
  assert.match(recoverySessionRoute, /type: "recovery"/u);
  assert.match(recoveryHandler, /JSON\.stringify\(\{ next, tokenHash, recoveryIntent \}\)/u);
  assert.match(invitationHandler, /\["invite", "magiclink"\]/u);
  assert.match(recoveryHandler, /\["recovery"\]/u);
});

check(
  "privileged clients set flowType explicitly (a documented choice, not an accidental default)",
  () => {
    assert.match(privilegedClient, /flowType: "implicit"/);
    assert.match(
      privilegedClient,
      /exchange can only succeed when the same client holds/,
    );
  },
);

check(
  "self-service password recovery keeps its signed intent server-side and retains PKCE callback compatibility",
  () => {
    assert.match(
      forgotPasswordForm,
      /requestPasswordRecoveryLinkAction\(email\)/,
    );
    assert.doesNotMatch(forgotPasswordForm, /resetPasswordForEmail/u);
    assert.match(requestPasswordRecoveryAction, /sendOnboardingRecoveryLink/u);
    assert.match(requestPasswordRecoveryAction, /"\/auth\/recovery-redirect"/u);
    assert.match(privilegedClient, /passwordRecoveryRedirectWithIntent/u);
    assert.match(callbackRoute, /exchangeCodeForSession\(code\)/);
    assert.match(proxy, /PASSWORD_RECOVERY_INTENT_PARAMETER/u);
    assert.match(
      proxy,
      /callbackUrl\.searchParams\.set\(\s*PASSWORD_RECOVERY_INTENT_PARAMETER,\s*recoveryIntent/u,
    );
  },
);

check(
  "recovery entry and continuation require verified claims plus the server-signed proof",
  () => {
    for (const source of [callbackRoute, recoverySessionRoute]) {
      assert.match(source, /auth\.getClaims/u);
      assert.match(source, /auth\.getUser/u);
      assert.match(source, /authorizePasswordRecoveryEntry/u);
      assert.match(source, /createPasswordRecoverySessionProof/u);
    }
    for (const source of [resetPasswordPage, resetPasswordAction]) {
      assert.match(source, /auth\.getClaims/u);
      assert.match(source, /auth\.getUser/u);
      assert.match(source, /authorizePasswordRecoveryContinuation/u);
      assert.match(source, /PASSWORD_RECOVERY_PROOF_COOKIE/u);
    }
  },
);

check(
  "every redirect target a privileged Auth call can send a user to prefers a PKCE code and always completes the session",
  () => {
    for (const [name, handler] of [
      ["InvitationSessionHandler", invitationHandler],
      ["RecoverySessionHandler", recoveryHandler],
    ]) {
      assert.match(
        handler,
        /const code = query\.get\("code"\)/,
        `${name} must read ?code= first`,
      );
      assert.match(
        handler,
        /exchangeCodeForSession\(code\)/,
        `${name} must attempt the PKCE code path before falling back`,
      );
      assert.match(
        handler,
        /access_token/,
        `${name} must still complete the session Supabase Auth actually issues today`,
      );
      assert.match(
        handler,
        /setSession\(\{/,
        `${name} must establish the session from the fallback tokens rather than leaving them unhandled`,
      );
    }
  },
);

check(
  "/auth/recovery-redirect is no longer a dead end: it mounts a session handler",
  () => {
    assert.match(recoveryRedirectPage, /<RecoverySessionHandler[\s\S]*messages=\{/u);
    assert.match(recoveryRedirectPage, /export const dynamic = "force-dynamic"/);
    assert.match(recoveryHandler, /const hash = new URLSearchParams\(window\.location\.hash/);
    assert.ok(
      recoveryHandler.indexOf("const hash =") <
        recoveryHandler.indexOf("await assertClientMutationAllowedAction"),
      "one-time recovery credentials must be captured before the first await",
    );
    assert.match(
      recoveryHandler,
      /window\.history\.replaceState\(\s*null,\s*"",\s*window\.location\.pathname/u,
      "captured recovery credentials must be removed from browser history",
    );
    assert.match(recoveryHandler, /window\.location\.replace\("\/reset-password"\)/);
    assert.match(recoveryHandler, /JSON\.stringify\(\{ next, recoveryIntent \}\)/u);
    assert.match(recoveryHashHandler, /JSON\.stringify\(\{ next, recoveryIntent \}\)/u);
    assert.match(
      recoveryHashHandler,
      /query\.delete\(PASSWORD_RECOVERY_INTENT_PARAMETER\)/u,
      "the emailed bearer intent must be scrubbed from browser history",
    );
    assert.match(
      recoveryHashHandler,
      /window\.location\.pathname === RECOVERY_REDIRECT_PATH[\s\S]*return;/u,
      "the layout fallback must not race the dedicated recovery handler",
    );
  },
);

check("the active-session recovery regression is exercised in a real browser", () => {
  assert.match(recoveryActiveSessionSpec, /auth\.admin\.generateLink/u);
  assert.match(recoveryActiveSessionSpec, /await page\.goto\(actionLink\.toString\(\)\)/u);
  assert.match(recoveryActiveSessionSpec, /await page\.reload\(\)/u);
  assert.match(recoveryActiveSessionSpec, /name: "Continue securely"[\s\S]*\.click\(\)/u);
  assert.match(recoveryActiveSessionSpec, /toHaveURL\(`\$\{baseUrl\}\/reset-password`\)/u);
});

check("the active-session recovery browser regression remains in disposable CI", () => {
  assert.match(
    databaseSecurityWorkflow,
    /playwright install --with-deps chromium/u,
  );
  assert.match(databaseSecurityWorkflow, /test:db-replay -- --full --with-auth --with-browser/u);
  const runner = read("scripts/database-replay.mjs");
  const browser = runner.indexOf('runScript("test:offline-media-e2e", ["tests/recovery-active-session.spec.ts"');
  assert.ok(runner.indexOf("db.startAuth()") > 0 && runner.indexOf("db.startAuth()") < browser);
  assert.ok(browser < runner.indexOf("db.stop()"));
});

check(
  "admin.inviteUserByEmail is documented as structurally unable to accept a PKCE code_challenge",
  () => {
    assert.match(privilegedClient, /auth\.admin\.inviteUserByEmail/);
    assert.match(
      privilegedClient,
      /GoTrue's Admin API \(`auth\.admin\.inviteUserByEmail`\) does not accept a PKCE\s*\n\/\/ code_challenge at all/,
    );
  },
);

await checkAsync(
  "recovery handlers scrub first, never retry one-use credentials, and terminate every async failure",
  async () => {
    const preMutationFailure = await runRecoveryHandler({
      componentPath: "components/RecoverySessionHandler.tsx",
      exportName: "RecoverySessionHandler",
      hash: "#type=recovery&access_token=access&refresh_token=refresh",
      pathname: "/auth/recovery-redirect",
      search: "?recovery_intent=signed-intent",
      assertMutation: async () => {
        throw new Error("maintenance");
      },
    });
    assert.deepEqual(preMutationFailure.navigations, [
      "/login?authError=invalidRecoveryLink",
    ]);
    assert.equal(preMutationFailure.calls.setSession, 0);
    assert.ok(
      preMutationFailure.events.indexOf("scrub") <
        preMutationFailure.events.indexOf("assert-mutation"),
      "the dedicated handler must scrub credentials before its first await",
    );

    const consumedCodeFailure = await runRecoveryHandler({
      componentPath: "components/RecoverySessionHandler.tsx",
      exportName: "RecoverySessionHandler",
      invocations: 2,
      pathname: "/auth/recovery-redirect",
      search: "?code=one-use-code&recovery_intent=signed-intent",
      exchangeCodeForSession: async () => {
        throw new Error("network response lost");
      },
    });
    assert.deepEqual(consumedCodeFailure.navigations, [
      "/logout?recoveryInvalid=true",
    ]);
    assert.equal(
      consumedCodeFailure.calls.exchangeCodeForSession,
      1,
      "a remount must not retry a possibly-consumed PKCE code",
    );
    assert.equal(consumedCodeFailure.calls.fetch, 0);

    const fallbackHandoffFailure = await runRecoveryHandler({
      componentPath: "components/RecoveryHashHandler.tsx",
      exportName: "RecoveryHashHandler",
      fetchResponse: async () => {
        throw new Error("handoff unavailable");
      },
      hash: "#type=recovery&access_token=access&refresh_token=refresh",
      invocations: 2,
      pathname: "/o/example",
      search: "?next=%2Fo%2Fexample&recovery_intent=signed-intent",
    });
    assert.deepEqual(fallbackHandoffFailure.navigations, [
      "/logout?recoveryInvalid=true",
    ]);
    assert.equal(
      fallbackHandoffFailure.calls.setSession,
      1,
      "a layout remount must not retry implicit recovery tokens",
    );
    assert.equal(fallbackHandoffFailure.calls.fetch, 1);
    assert.ok(
      fallbackHandoffFailure.scrubbedUrls.every(
        (url) => !url.includes("recovery_intent") && !url.includes("#"),
      ),
      "the fallback handler must remove both tokens and the emailed intent from browser history",
    );

    for (const handler of [recoveryHandler, recoveryHashHandler]) {
      assert.match(handler, /let authMutationStarted = false/u);
      assert.match(handler, /leaveForRecoveryCleanup/u);
      assert.match(
        handler,
        /window\.location\.replace\("\/logout\?recoveryInvalid=true"\)/u,
      );
      assert.doesNotMatch(
        handler,
        /auth\.signOut/u,
        "client cleanup must not become another awaited failure boundary",
      );
    }
  },
);

await checkAsync("a lost recovery fragment stays usable without attempting Auth or claiming expiry", async () => {
  const result = await runRecoveryHandler({
    componentPath: "components/RecoverySessionHandler.tsx",
    exportName: "RecoverySessionHandler",
    pathname: "/auth/recovery-redirect",
    search: "?recovery_intent=remaining-intent",
    expectNavigation: false,
  });
  assert.deepEqual(result.navigations, []);
  assert.equal(result.calls.setSession, 0);
  assert.equal(result.calls.exchangeCodeForSession, 0);
  assert.equal(result.calls.fetch, 0);
  assert.deepEqual(result.scrubbedUrls, ["/auth/recovery-redirect"]);
});

await checkAsync("an older dashboard token-hash link forwards to confirmation without consuming it", async () => {
  const hash = `#token_hash=${"a".repeat(64)}&type=recovery`;
  const result = await runRecoveryHandler({
    componentPath: "components/RecoveryHashHandler.tsx",
    exportName: "RecoveryHashHandler",
    pathname: "/login",
    hash,
  });
  assert.deepEqual(result.navigations, [`/auth/recovery-redirect${hash}`]);
  assert.equal(result.calls.setSession, 0);
  assert.equal(result.calls.fetch, 0);
});

console.log(`${checkCount} auth email-flow checks passed`);

async function checkAsync(label, fn) {
  await fn();
  checkCount += 1;
}

async function runRecoveryHandler({
  assertMutation = async () => {},
  componentPath,
  exchangeCodeForSession = async () => ({ error: null }),
  expectNavigation = true,
  exportName,
  fetchResponse = async () => ({ ok: true }),
  hash = "",
  invocations = 1,
  pathname,
  recoveryIntent = "signed-intent",
  search = "",
  setSession = async () => ({ error: null }),
}) {
  const previousFetch = globalThis.fetch;
  const previousWindow = globalThis.window;
  const calls = {
    assertMutation: 0,
    exchangeCodeForSession: 0,
    fetch: 0,
    setSession: 0,
  };
  const events = [];
  const navigations = [];
  const scrubbedUrls = [];

  globalThis.__recoveryHandlerFixture = {
    assertMutation: async () => {
      calls.assertMutation += 1;
      events.push("assert-mutation");
      return assertMutation();
    },
    supabase: {
      auth: {
        exchangeCodeForSession: async (...args) => {
          calls.exchangeCodeForSession += 1;
          events.push("exchange-code");
          return exchangeCodeForSession(...args);
        },
        setSession: async (...args) => {
          calls.setSession += 1;
          events.push("set-session");
          return setSession(...args);
        },
      },
    },
  };
  globalThis.window = {
    history: {
      replaceState(_state, _unused, url) {
        events.push("scrub");
        scrubbedUrls.push(String(url));
      },
    },
    location: {
      hash,
      pathname,
      replace(destination) {
        events.push(`navigate:${destination}`);
        navigations.push(destination);
      },
      search,
    },
  };
  globalThis.fetch = async (...args) => {
    calls.fetch += 1;
    events.push("fetch");
    return fetchResponse(...args);
  };

  try {
    const componentModule = await importBrowserRecoveryComponent(componentPath);
    const messages = {
      backToSignIn: "Back",
      checking: "Checking",
      confirm: "Confirm",
      confirming: "Confirming",
      continue: "Continue",
      invalid: "Invalid",
      singleUseHint: "Hint",
    };
    for (let index = 0; index < invocations; index += 1) {
      componentModule[exportName]({ messages, recoveryIntent });
    }
    for (let index = 0; index < 20 && navigations.length === 0; index += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (expectNavigation) {
      assert.notEqual(navigations.length, 0, `${exportName} left the browser on its loading state`);
    }
    return { calls, events, navigations, scrubbedUrls };
  } finally {
    if (previousWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = previousWindow;
    }
    globalThis.fetch = previousFetch;
    delete globalThis.__recoveryHandlerFixture;
  }
}

async function importBrowserRecoveryComponent(relativePath) {
  const mocks = {
    "@/lib/actions/write-freeze": `
      export async function assertClientMutationAllowedAction() {
        return globalThis.__recoveryHandlerFixture.assertMutation();
      }
    `,
    "@/components/RecoveryCodeForm": `export function RecoveryCodeForm() { return null; }`,
    "@/lib/auth-recovery": `
      export const PASSWORD_RECOVERY_INTENT_PARAMETER = "recovery_intent";
    `,
    "@/lib/supabase/client": `
      export function createClient() {
        return globalThis.__recoveryHandlerFixture.supabase;
      }
    `,
    react: `
      export function useRef(value) { return { current: value }; }
      export function useEffect(effect) {
        effect();
      }
      export function useState(initial) {
        return [initial, () => {}];
      }
      export function useSyncExternalStore(_subscribe, getSnapshot) {
        return getSnapshot();
      }
    `,
    "react/jsx-runtime": `
      export const Fragment = Symbol.for("react.fragment");
      export function jsx(type, props) { return { type, props }; }
      export const jsxs = jsx;
    `,
    "react/jsx-dev-runtime": `
      export const Fragment = Symbol.for("react.fragment");
      export function jsxDEV(type, props) { return { type, props }; }
    `,
  };
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [relativePath],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
    plugins: [
      {
        name: "recovery-handler-fixtures",
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path: importPath }) =>
            Object.hasOwn(mocks, importPath)
              ? { path: importPath, namespace: "fixture" }
              : undefined,
          );
          builder.onLoad(
            { filter: /.*/, namespace: "fixture" },
            ({ path: importPath }) => ({
              contents: mocks[importPath],
              loader: "js",
              resolveDir: process.cwd(),
            }),
          );
        },
      },
    ],
  });
  browserImportIndex += 1;
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}#recovery-${browserImportIndex}`
  );
}
