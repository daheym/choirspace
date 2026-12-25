import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  localDatabaseContainer,
  runLocalPsql,
} from "./local-database-check.mjs";

const read = (file) => readFileSync(file, "utf8");
const dbContainer = localDatabaseContainer();
const seed = read("supabase/tests/admin_invite_continuation_harness.sql")
  .split("-- The exact lookup lib/onboarding/invitation-continuation.ts performs")[0];
const output = runLocalPsql([
  seed, read("supabase/tests/account_setup_harness.sql"), "rollback;",
].join("\n"), dbContainer);
assert.match(output, /ACCOUNT_SETUP\|PASS\|atomic_password_completion/);
assert.match(output, /ACCOUNT_SETUP\|PASS\|credential_authority/);
assert.match(output, /ACCOUNT_SETUP\|PASS\|choir_authority_setup_gate/);
assert.match(output, /ACCOUNT_SETUP\|PASS\|name_and_membership_boundaries/);
assert.match(output, /ACCOUNT_SETUP\|PASS\|bootstrap_password_and_metadata/);
assert.match(output, /ACCOUNT_SETUP\|PASS\|credential_rpc_boundary/);
console.log(output.trim());
