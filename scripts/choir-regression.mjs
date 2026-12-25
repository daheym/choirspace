import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { disposableDatabase } from "./lib/disposable-target.mjs";
import { runLocalPsql } from "./local-database-check.mjs";

// A generated Docker project is required even for rollback-only SQL. Each
// harness gets a new connection, with JWT claims and role changes scoped to it.
const suites = {
  privacy: { choir_privacy: 8, identity_queue: 3 },
  storage: {
    phase5a_storage_contract: 4,
    phase5b1_piece_storage_writes: 7,
    phase5b2_concert_recording_storage_writes: 8,
    phase5b3_learning_resource_storage_writes: 9,
    phase5c_private_storage_reads: 5,
    phase5d_finalized_storage_immutability: 7,
  },
  management: {
    phase6_5c_ensemble_memberships_voice_groups: 12,
    phase6_5e_rehearsals_attendance: 12,
    phase6_5f_repertoire_projects: 12,
    phase6_5h1_ensemble_management: 6,
    phase6d_admin_governance: 7,
    onboarding_membership_transitions: 3,
  },
};
const suite = process.argv[2];
assert.ok(Object.hasOwn(suites, suite), "Unknown choir regression suite");
const { container } = disposableDatabase();
for (const [file, count] of Object.entries(suites[suite])) {
  const sql = readFileSync(`supabase/tests/${file}_harness.sql`, "utf8");
  assert.match(sql, /\bbegin;[\s\S]+\brollback;\s*$/iu);
  assert.doesNotMatch(sql, /\bcommit;|^\\(?:i|c|!|gexec)/imu);
  const output = runLocalPsql(sql, container);
  assert.doesNotMatch(output, /\|FAIL\|/u);
  const checks = output.split(/\r?\n/u).filter((line) => /^[A-Z0-9_]+\|PASS\|/u.test(line));
  assert.equal(checks.length, count, `Incomplete SQL harness: ${file}`);
  console.log(checks.join("\n"));
}
