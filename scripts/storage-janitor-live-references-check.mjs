import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { localDatabaseContainer } from "./local-database-check.mjs";

const container = localDatabaseContainer();

// Exercise the installed service-only functions and roll back every fixture.
const harness = readFileSync("supabase/tests/storage_janitor_live_references.sql", "utf8");
const result = spawnSync("docker", [
  "exec", "-i", container, "psql", "-X", "-q", "-At",
  "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres",
], { encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  input: `begin;
${harness}
rollback;`,
});
assert.equal(result.status, 0, result.stderr || "Janitor live-reference SQL checks failed");
assert.equal((result.stderr.match(/JANITOR_REFERENCES\|PASS/gu) ?? []).length, 5);
console.log(result.stderr.split(/\r?\n/u).filter(line => line.includes("JANITOR_REFERENCES|PASS|")).join("\n"));
console.log("JANITOR_REFERENCES|PASS|installed_service_read_and_rollback");
