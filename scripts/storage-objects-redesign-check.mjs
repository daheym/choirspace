import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

import { disposableDatabase } from "./lib/disposable-target.mjs";
const { container } = disposableDatabase();
assert.match(
  container,
  /^supabase_db_[A-Za-z0-9_.-]+$/u,
  "Refusing an unexpected database container name",
);

const harnessPath = "supabase/tests/storage_objects_rls_regression_harness.sql";
const harness = readFileSync(harnessPath, "utf8");
const result = spawnSync(
  "docker",
  [
    "exec", "-i", container,
    "psql", "--no-psqlrc", "-X", "-v", "ON_ERROR_STOP=1",
    "-U", "supabase_admin", "-d", "postgres",
  ],
  {
    cwd: process.cwd(),
    encoding: "utf8",
    input: harness,
    maxBuffer: 32 * 1024 * 1024,
  },
);

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0, "Production candidate authorization equivalence failed");
assert.match(
  result.stdout,
  /STORAGE_OBJECTS_RLS\|PASS\|membership_ensemble_voice_guest_and_singleton_states/u,
  "Lifecycle transition checks did not complete",
);
assert.match(
  result.stdout,
  /STORAGE_OBJECTS_RLS\|PASS\|residue_rollback/u,
  "Storage regression harness did not roll back cleanly",
);
console.log("STORAGE_REDESIGN|PASS|production_candidate_legacy_equivalence_and_lifecycle");
