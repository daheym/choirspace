import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { assertMigrationPrefix, sha256, verifyHistory } from "./lib/migration-history.mjs";
import { command, root } from "./lib/disposable-database.mjs";

const first = "20260927172238_deployed.sql";
const next = "20260928180000_feature.sql";
const content = "select 1;\n";
const covered = [{ version: "20260927172238", filename: first, sha256: sha256(content) }];

test("keeps the rejection reason when a command exits before reading a large input", () => {
  const reject = 'console.error("fixture rejected"); process.exitCode = 3';
  assert.throws(() => command(process.execPath, ["-e", reject], { input: "x".repeat(1024 * 1024) }),
    /fixture rejected/u);
});

test("accepts an unchanged deployed prefix and a new forward suffix", () => {
  assert.deepEqual(assertMigrationPrefix([first, next], covered, () => content), [next]);
  assert.deepEqual(assertMigrationPrefix([first], covered, () => content.replaceAll("\n", "\r\n")), []);
});
test("rejects changed SQL, removed/renamed history and backdated branch migrations", () => {
  assert.throws(() => assertMigrationPrefix([first], covered, () => "select 2;\n"), /Applied migration changed/u);
  assert.throws(() => assertMigrationPrefix([], covered, () => content), /prefix/u);
  assert.throws(() => assertMigrationPrefix(["20260927172238_renamed.sql"], covered, () => content), /prefix/u);
  assert.throws(() => assertMigrationPrefix(["20260924171955_branch.sql", first], covered, () => content), /prefix/u);
});
test("rejects duplicate versions even in the new suffix", () => {
  assert.throws(() => assertMigrationPrefix([first, next, "20260928180000_another.sql"], covered, () => content), /Duplicate migration version/u);
});
test("the released SQL files match their reviewed inventory", () => {
  verifyHistory();
});

// Intercept Docker in a separate Node process: these checks must use the
// replay's target even when an ordinary developer container also exists.
// Real SQL authorization is exercised by the full disposable replay suite.
for (const [script, expectedCalls] of [
  ["security-audit-check.mjs", 1],
  ["storage-janitor-live-references-check.mjs", 1],
  ["single-choir-check.mjs", 1],
]) {
  for (const [label, environment, args, expectedContainer] of [
    ["default", "", [], "supabase_db_choirspace-local"],
    ["replay environment", "supabase_db_chor-bootstrap-test", [], "supabase_db_chor-bootstrap-test"],
    ["explicit override", "supabase_db_chor-bootstrap-test", ["--db-container=supabase_db_chor-cli-test"], "supabase_db_chor-cli-test"],
    ["invalid target", "https://example.invalid", [], null],
  ]) {
    test(`${script}: ${label} container routing`, () => {
      const program = `
        import assert from "node:assert/strict";
        import childProcess from "node:child_process";
        import { syncBuiltinESMExports } from "node:module";
        const originalSpawnSync = childProcess.spawnSync;
        const expectedContainer = ${JSON.stringify(expectedContainer)};
        let calls = 0;
        childProcess.spawnSync = (command, args, options) => {
          if (command !== "docker") return originalSpawnSync(command, args, options);
          calls++;
          assert.equal(args[2], expectedContainer, "SQL escaped the selected local database");
          return { status: 0, stderr: "JANITOR_REFERENCES|PASS|probe\\n".repeat(5), stdout:
            "postgres|security_audit_cli\\npostgres|janitor_migration_cli\\nSINGLE_CHOIR|PASS\\n" };
        };
        syncBuiltinESMExports();
        process.argv = [process.execPath, ${JSON.stringify(script)}, ...${JSON.stringify(args)}];
        if (expectedContainer === null) {
          await assert.rejects(import(${JSON.stringify(`./scripts/${script}`)}), /must name a local supabase_db_/u);
          assert.equal(calls, 0, "Invalid target reached Docker");
        } else {
          await import(${JSON.stringify(`./scripts/${script}`)});
          assert.equal(calls, ${expectedCalls}, "Expected all SQL sessions, including rehearsal/residue checks");
        }
      `;
      const result = spawnSync(process.execPath, ["--input-type=module", "-e", program], {
        cwd: root,
        env: { ...process.env, SUPABASE_DB_CONTAINER: environment },
        encoding: "utf8", windowsHide: true,
      });
      assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
    });
  }
}
