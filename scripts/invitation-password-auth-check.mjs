import assert from "node:assert/strict";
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

// Exercise GoTrue itself: SQL-only fixtures omitted the random password that
// signupVerify writes, followed by its overwrite of raw_app_meta_data.
const { status, container } = disposableAuthStack();
const databaseContainer = localDatabaseContainer(localDatabaseArguments);
assert.equal(container, databaseContainer);
const options = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const recipient = createClient(status.API_URL, status.PUBLISHABLE_KEY, options);
const email = `invitation-password-check-${crypto.randomUUID()}@example.invalid`;
// Enforce the invitation-only boundary in GoTrue even if a browser bypasses
// the application registration page. Reuse this address for the allowed call.
const publicSignup = await recipient.auth.signUp({ email, password: crypto.randomUUID() });
assert.equal(publicSignup.error?.code, "signup_disabled", "Public account creation must be disabled");
assert.equal(publicSignup.data.user, null);
assert.equal(runLocalPsql(`select count(*) from auth.users where email='${email}'`, databaseContainer).trim(), "0");
console.log("PASS: public email signup rejected without creating an identity");
const { data, error } = await admin.auth.admin.inviteUserByEmail(email);
assert.ifError(error);
const userId = data.user.id;
assert.match(userId, /^[a-f0-9-]{36}$/u);

try {
  const tokenHash = runLocalPsql(
    `select confirmation_token from auth.users where id = '${userId}';`,
    databaseContainer,
  ).trim();
  assert.ok(tokenHash);
  const verified = await recipient.auth.verifyOtp({ type: "invite", token_hash: tokenHash });
  assert.ifError(verified.error);
  const bootstrap = await recipient.rpc("current_user_has_password");
  assert.ifError(bootstrap.error);
  assert.equal(bootstrap.data, false, "GoTrue's temporary invitation password must not skip setup");

  const password = `Chosen-${crypto.randomUUID()}-password`;
  const saved = await recipient.auth.updateUser({ password });
  assert.ifError(saved.error);
  const completed = await recipient.rpc("current_user_has_password");
  assert.ifError(completed.error);
  assert.equal(completed.data, true, "A real password update must complete setup");

  // A later sign-in runs GoTrue's provider metadata update again.
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  assert.ifError(link.error);
  const signedIn = await recipient.auth.verifyOtp({
    type: "magiclink", token_hash: link.data.properties.hashed_token,
  });
  assert.ifError(signedIn.error);
  const resumed = await recipient.rpc("current_user_has_password");
  assert.ifError(resumed.error);
  assert.equal(resumed.data, true, "Provider metadata updates must preserve completion");
  const login = await recipient.auth.signInWithPassword({ email, password });
  assert.ifError(login.error);
  console.log("PASS: real GoTrue invite verification requires setup; chosen password, later email sign-in and password login succeed.");
} finally {
  await recipient.auth.signOut({ scope: "local" });
  const removed = await admin.auth.admin.deleteUser(userId);
  assert.ifError(removed.error);
}
