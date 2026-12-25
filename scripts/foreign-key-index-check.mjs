import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
const container = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_choirspace-local";
// The single baseline creates indexes before any members exist. Validate
// exact catalog definitions and all current foreign keys in the live schema.
const harness = read("supabase/tests/foreign_key_index_regression_harness.sql");

assert.doesNotMatch(
  harness,
  /(?:postgresql|postgres):\/\/|supabase\.co|^commit;$/imu,
  "Regression harness must stay local and roll back",
);
assert.match(harness, /^begin;$/mu);
assert.match(harness, /^rollback;$/mu);
assert.equal(
  [
    ...harness.matchAll(
      /index_row\.indnkeyatts\s*>=\s*pg_catalog\.cardinality\((?:auth_user_fk|constraint_row)\.conkey\)/gu,
    ),
  ].length,
  2,
  "FK coverage must not count INCLUDE columns as searchable key columns",
);

const result = spawnSync(
  "docker",
  [
    "exec",
    "-i",
    container,
    "psql",
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    "-U",
    "supabase_admin",
    "-d",
    "postgres",
    "-At",
  ],
  {
    cwd: root,
    encoding: "utf8",
    input: harness,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  },
);
assert.equal(
  result.status,
  0,
  (result.stderr || result.stdout || "Foreign-key index harness failed").trim(),
);

for (const marker of [
  "thirteen_priority_indexes_exact",
  "auth_user_delete_paths",
  "one_deferred_fk_explicitly_allowlisted",
  "zero_duplicate_indexes",
  "residue_rollback",
]) {
  assert.ok(
    result.stdout.includes(`FK_INDEX_AUDIT|PASS|${marker}`),
    `Missing foreign-key index marker ${marker}\n${result.stdout}`,
  );
}

console.log("Foreign-key and duplicate-index checks passed");

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}
