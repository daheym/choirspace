import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { localDatabaseContainer } from "./local-database-check.mjs";

const container = localDatabaseContainer();

// Validated local container, no env-file loading or remote database option. The SQL
// creates only synthetic fixtures inside one transaction and rolls them back.
const sql = readFileSync("supabase/tests/security_audit_harness.sql", "utf8");
assert.match(sql, /\bbegin;/u);
assert.match(sql.trim(), /rollback;$/u);
const result = spawnSync("docker", [
  "exec", "-i", container, "psql", "-X", "-q", "-At",
  "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres",
], { encoding: "utf8", input: sql, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
assert.equal(result.status, 0, result.stderr || "Local security regression failed");
console.log(result.stderr.split(/\r?\n/u).filter(line => line.includes("SECURITY_AUDIT|PASS|")).join("\n"));

// The older HTTP mutation suite must reject the hosted target before logging
// in, even when .env.local contains valid production credentials.
const guard = spawnSync(process.execPath, ["scripts/access-control-check.mjs"], {
  encoding: "utf8", windowsHide: true,
  env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-test-value" },
});
assert.equal(guard.status, 1);
assert.match(guard.stderr, /Mutation-based access-control checks require a loopback/u);
console.log("SECURITY_AUDIT|PASS|mutation_suite_rejects_hosted_target_before_auth");
