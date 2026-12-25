import assert from "node:assert/strict";
import { build } from "esbuild";
import { createClient } from "@supabase/supabase-js";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import {
  localDatabaseContainer,
  runLocalPsql,
} from "./local-database-check.mjs";

const disposableConfirmation = process.argv
  .find((argument) => argument.startsWith("--confirm-disposable-auth-stack="))
  ?.split("=", 2)[1];
const localDatabaseArguments = process.argv.slice(2).filter(
  (argument) => !argument.startsWith("--confirm-disposable-auth-stack="),
);
assert.equal(
  disposableConfirmation,
  "AUTH-SESSION-TESTS",
  "Real GoTrue tests retain Auth audit/email history; run only on a disposable full stack with --confirm-disposable-auth-stack=AUTH-SESSION-TESTS.",
);

async function importTypeScriptModule(relativePath) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    conditions: ["react-server"],
    entryPoints: [relativePath],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
  });

  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}

function authMethods(claims) {
  return (claims?.amr ?? []).flatMap((entry) => {
    if (typeof entry === "string") return [entry];
    return typeof entry?.method === "string" ? [entry.method] : [];
  });
}

async function currentIdentity(client) {
  const claimsResult = await client.auth.getClaims();
  assert.ifError(claimsResult.error);
  const userResult = await client.auth.getUser();
  assert.ifError(userResult.error);
  assert.ok(userResult.data.user);
  return {
    claims: claimsResult.data.claims,
    user: userResult.data.user,
  };
}

const { status: local, container } = disposableAuthStack();
const databaseContainer = localDatabaseContainer(localDatabaseArguments);
assert.equal(container, databaseContainer);
process.env.SUPABASE_URL = local.API_URL;
process.env.NEXT_PUBLIC_SUPABASE_URL = local.API_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = local.SERVICE_ROLE_KEY;

const recovery = await importTypeScriptModule("lib/auth-recovery-intent.ts");
const fixedNow = Date.UTC(2026, 8, 10, 12, 0, 0);
const sampleEmail = " Recovery.Member@Example.Invalid ";
const intent = recovery.createPasswordRecoveryIntent(sampleEmail, fixedNow);

assert.equal(
  recovery.verifyPasswordRecoveryIntent(
    intent,
    "recovery.member@example.invalid",
    fixedNow,
  ),
  true,
  "the email intent must use the same canonical email on creation and verification",
);
assert.equal(
  recovery.verifyPasswordRecoveryIntent(
    intent,
    "different@example.invalid",
    fixedNow,
  ),
  false,
  "a recovery intent must not authorize a different Auth identity",
);
assert.equal(
  recovery.verifyPasswordRecoveryIntent(
    `${intent.slice(0, -1)}${intent.endsWith("A") ? "B" : "A"}`,
    "recovery.member@example.invalid",
    fixedNow,
  ),
  false,
  "a modified signature must fail closed",
);
assert.equal(
  recovery.verifyPasswordRecoveryIntent(
    intent,
    "recovery.member@example.invalid",
    fixedNow + 24 * 60 * 60 * 1000 + 1_000,
  ),
  false,
  "an emailed recovery intent must expire after 24 hours",
);
assert.equal(
  recovery.verifyPasswordRecoveryIntent(
    recovery.createPasswordRecoveryIntent(sampleEmail, fixedNow + 61_000),
    "recovery.member@example.invalid",
    fixedNow,
  ),
  false,
  "an intent issued beyond the clock-skew allowance must fail closed",
);

const persistedRecoveryIdentity = {
  claims: {
    amr: [{ method: "recovery" }],
    session_id: "persisted-recovery-session",
    sub: "10000000-0000-4000-8000-000000000001",
  },
  user: {
    email: "recovery.member@example.invalid",
    id: "10000000-0000-4000-8000-000000000001",
    recovery_sent_at: new Date(fixedNow + 61_000).toISOString(),
  },
};
assert.equal(
  recovery.authorizePasswordRecoveryEntry({
    ...persistedRecoveryIdentity,
    intent,
    now: fixedNow + 61_000,
  }),
  null,
  "an old emailed intent must not combine with a new account-wide recovery timestamp",
);

const redirect = new URL(recovery.passwordRecoveryRedirectWithIntent({
  email: sampleEmail,
  now: fixedNow,
  redirectTo: "https://app.example.invalid/auth/recovery-redirect?next=%2Fo%2Fabc",
}));
assert.equal(redirect.searchParams.get("next"), "/o/abc");
assert.ok(redirect.searchParams.get("recovery_intent"));
assert.equal(
  redirect.toString().includes("recovery.member%40example.invalid"),
  false,
  "the signed redirect must not disclose the normalized email",
);

const options = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(local.API_URL, local.SERVICE_ROLE_KEY, options);
const createdUserIds = [];

async function createConfirmedUser(prefix) {
  const email = `${prefix}-${crypto.randomUUID()}@example.invalid`;
  const password = `Password-${crypto.randomUUID()}`;
  const created = await service.auth.admin.createUser({
    email,
    email_confirm: true,
    password,
  });
  assert.ifError(created.error);
  assert.ok(created.data.user);
  createdUserIds.push(created.data.user.id);
  return { email, password, userId: created.data.user.id };
}

try {
  // A fresh account-wide recovery timestamp is insufficient for an ordinary
  // password session. This is the exact regression the old timestamp gate let
  // through without the emailed link ever being consumed.
  const passwordFixture = await createConfirmedUser("recovery-password");
  const passwordClient = createClient(
    local.API_URL,
    local.PUBLISHABLE_KEY,
    options,
  );
  const passwordLogin = await passwordClient.auth.signInWithPassword({
    email: passwordFixture.email,
    password: passwordFixture.password,
  });
  assert.ifError(passwordLogin.error);
  const generatedRecovery = await service.auth.admin.generateLink({
    email: passwordFixture.email,
    type: "recovery",
  });
  assert.ifError(generatedRecovery.error);
  const passwordIdentity = await currentIdentity(passwordClient);
  assert.ok(passwordIdentity.user.recovery_sent_at);
  assert.deepEqual(authMethods(passwordIdentity.claims), ["password"]);
  assert.equal(
    recovery.authorizePasswordRecoveryEntry({
      claims: passwordIdentity.claims,
      intent: null,
      user: passwordIdentity.user,
    }),
    null,
    "a password session plus fresh recovery_sent_at must not enter recovery",
  );
  assert.equal(
    recovery.authorizePasswordRecoveryEntry({
      claims: passwordIdentity.claims,
      intent: recovery.createPasswordRecoveryIntent(passwordFixture.email),
      user: passwordIdentity.user,
    }),
    null,
    "even an emailed intent must not turn a password AMR into a recovery session",
  );

  // GoTrue's current implicit recovery path identifies both recovery and magic
  // links as `otp`. The server-only emailed intent is therefore required to
  // distinguish the two before the app mints its short-lived proof cookie.
  const implicitRecoveryClient = createClient(
    local.API_URL,
    local.PUBLISHABLE_KEY,
    options,
  );
  const implicitRecoveryLogin = await implicitRecoveryClient.auth.verifyOtp({
    token_hash: generatedRecovery.data.properties.hashed_token,
    type: "recovery",
  });
  assert.ifError(implicitRecoveryLogin.error);
  const implicitRecoveryIdentity = await currentIdentity(implicitRecoveryClient);
  assert.deepEqual(authMethods(implicitRecoveryIdentity.claims), ["otp"]);
  assert.equal(
    recovery.authorizePasswordRecoveryEntry({
      claims: implicitRecoveryIdentity.claims,
      intent: null,
      user: implicitRecoveryIdentity.user,
    }),
    null,
    "a generic OTP AMR without the emailed recovery intent must fail",
  );
  const authorizedImplicitRecovery =
    recovery.authorizePasswordRecoveryEntry({
      claims: implicitRecoveryIdentity.claims,
      intent: recovery.createPasswordRecoveryIntent(passwordFixture.email),
      user: implicitRecoveryIdentity.user,
    });
  assert.ok(authorizedImplicitRecovery);

  const proofNow = Date.now();
  const recoveryProof = recovery.createPasswordRecoverySessionProof(
    authorizedImplicitRecovery,
    proofNow,
  );
  assert.ok(
    recovery.authorizePasswordRecoveryContinuation({
      claims: implicitRecoveryIdentity.claims,
      now: proofNow,
      proof: recoveryProof,
      recoveryUserId: passwordFixture.userId,
      user: implicitRecoveryIdentity.user,
    }),
    "the minted continuation proof must bind the user and current Auth session",
  );
  assert.equal(
    recovery.authorizePasswordRecoveryContinuation({
      claims: passwordIdentity.claims,
      now: proofNow,
      proof: recoveryProof,
      recoveryUserId: passwordFixture.userId,
      user: passwordIdentity.user,
    }),
    null,
    "a proof minted for the recovery session must fail in another session",
  );
  assert.equal(
    recovery.authorizePasswordRecoveryContinuation({
      claims: implicitRecoveryIdentity.claims,
      now: proofNow + 15 * 60 * 1000 + 1_000,
      proof: recoveryProof,
      recoveryUserId: passwordFixture.userId,
      user: implicitRecoveryIdentity.user,
    }),
    null,
    "the server-signed recovery continuation must expire with its cookie",
  );

  const magicFixture = await createConfirmedUser("recovery-magic");
  const magicLink = await service.auth.admin.generateLink({
    email: magicFixture.email,
    type: "magiclink",
  });
  assert.ifError(magicLink.error);
  const magicClient = createClient(local.API_URL, local.PUBLISHABLE_KEY, options);
  const magicLogin = await magicClient.auth.verifyOtp({
    token_hash: magicLink.data.properties.hashed_token,
    type: "magiclink",
  });
  assert.ifError(magicLogin.error);
  const pendingRecoveryForMagic = await service.auth.admin.generateLink({
    email: magicFixture.email,
    type: "recovery",
  });
  assert.ifError(pendingRecoveryForMagic.error);
  const magicIdentity = await currentIdentity(magicClient);
  assert.ok(magicIdentity.user.recovery_sent_at);
  assert.equal(
    recovery.authorizePasswordRecoveryEntry({
      claims: magicIdentity.claims,
      intent: null,
      user: magicIdentity.user,
    }),
    null,
    "a magic-link session plus fresh recovery_sent_at must not enter recovery",
  );

  const inviteEmail = `recovery-invite-${crypto.randomUUID()}@example.invalid`;
  const invited = await service.auth.admin.inviteUserByEmail(inviteEmail);
  assert.ifError(invited.error);
  assert.ok(invited.data.user);
  createdUserIds.push(invited.data.user.id);
  const inviteToken = runLocalPsql(
    `select confirmation_token from auth.users where id = '${invited.data.user.id}';`,
    databaseContainer,
  ).trim();
  assert.ok(inviteToken);
  const inviteClient = createClient(local.API_URL, local.PUBLISHABLE_KEY, options);
  const inviteLogin = await inviteClient.auth.verifyOtp({
    token_hash: inviteToken,
    type: "invite",
  });
  assert.ifError(inviteLogin.error);
  const pendingRecoveryForInvite = await service.auth.admin.generateLink({
    email: inviteEmail,
    type: "recovery",
  });
  assert.ifError(pendingRecoveryForInvite.error);
  const inviteIdentity = await currentIdentity(inviteClient);
  assert.equal(
    recovery.authorizePasswordRecoveryEntry({
      claims: inviteIdentity.claims,
      intent: null,
      user: inviteIdentity.user,
    }),
    null,
    "an invitation session plus fresh recovery_sent_at must not enter recovery",
  );

  // PKCE preserves the precise recovery AMR, but that AMR survives session
  // refreshes. It therefore still needs the intent from the current emailed
  // link rather than an account-wide recovery timestamp alone.
  const pkceFixture = await createConfirmedUser("recovery-pkce");
  const storageValues = new Map();
  const pkceClient = createClient(local.API_URL, local.PUBLISHABLE_KEY, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "pkce",
      persistSession: true,
      storage: {
        getItem: (key) => storageValues.get(key) ?? null,
        removeItem: (key) => storageValues.delete(key),
        setItem: (key, value) => storageValues.set(key, value),
      },
    },
  });
  const pkceRequest = await pkceClient.auth.resetPasswordForEmail(
    pkceFixture.email,
    {
      redirectTo: "http://localhost:3000/auth/callback?next=/reset-password",
    },
  );
  assert.ifError(pkceRequest.error);
  const pkceRecoveryToken = runLocalPsql(
    `select recovery_token from auth.users where id = '${pkceFixture.userId}';`,
    databaseContainer,
  ).trim();
  assert.ok(pkceRecoveryToken.startsWith("pkce_"));
  const verification = await fetch(
    `${local.API_URL}/auth/v1/verify?token=${encodeURIComponent(pkceRecoveryToken)}`
      + `&type=recovery&redirect_to=${encodeURIComponent("http://localhost:3000/auth/callback?next=/reset-password")}`,
    { redirect: "manual" },
  );
  assert.equal(verification.status, 303);
  const code = new URL(verification.headers.get("location")).searchParams.get(
    "code",
  );
  assert.ok(code);
  const pkceLogin = await pkceClient.auth.exchangeCodeForSession(code);
  assert.ifError(pkceLogin.error);
  assert.equal(pkceLogin.data.redirectType, "recovery");
  const pkceIdentity = await currentIdentity(pkceClient);
  assert.ok(authMethods(pkceIdentity.claims).includes("recovery"));
  assert.equal(
    recovery.authorizePasswordRecoveryEntry({
      claims: pkceIdentity.claims,
      intent: null,
      user: pkceIdentity.user,
    }),
    null,
    "an older PKCE recovery AMR plus a fresh account timestamp must not enter recovery without the emailed intent",
  );
  assert.ok(
    recovery.authorizePasswordRecoveryEntry({
      claims: pkceIdentity.claims,
      intent: recovery.createPasswordRecoveryIntent(pkceFixture.email),
      user: pkceIdentity.user,
    }),
    "a PKCE recovery AMR plus the emailed intent must enter recovery",
  );

  console.log(
    "PASS: recovery entry requires a recovery-capable AMR plus an emailed HMAC intent; continuation is user/session-bound.",
  );
} finally {
  for (const userId of createdUserIds.reverse()) {
    const removed = await service.auth.admin.deleteUser(userId);
    assert.ifError(removed.error);
  }
}
