import assert from "node:assert/strict";
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { verifyHistory } from "./lib/migration-history.mjs";
import { command, createDisposableDatabase, localPorts, migrationFiles, root } from "./lib/disposable-database.mjs";

const { values } = parseArgs({ args: process.argv.slice(2).filter((arg) => arg !== "--"), options: {
  bootstrap: { type: "boolean" },
  port: { type: "string", default: String(localPorts.replay) },
  full: { type: "boolean" }, "with-auth": { type: "boolean" }, "with-browser": { type: "boolean" },
} });
assert.ok(!values["with-browser"] || values["with-auth"], "--with-browser requires --with-auth");
const port = Number(values.port);
assert.ok(Number.isInteger(port) && port >= 1026 && port <= 65530, "Invalid local database port");
verifyHistory();
const db = createDisposableDatabase(values.bootstrap ? "bootstrap" : "schema-replay", port);
const failures = [];
const scripts = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).scripts;
function runScript(name, args = []) {
  const tokens = scripts[name]?.split(" ");
  assert.equal(tokens?.shift(), "node", `Expected a Node check: ${name}`);
  run(name, () => command(process.execPath, [...tokens, ...args], { env: db.env, print: true }));
}
function run(name, callback) {
  console.log(`DATABASE_CHECK|START|${name}`);
  try { callback(); console.log(`DATABASE_CHECK|PASS|${name}`); }
  catch (error) { failures.push(name); console.error(`DATABASE_CHECK|FAIL|${name}\n${error.message}`); }
}
try {
  db.start();
  db.migrate();
  const files = migrationFiles();
  const versions = files.map(file => file.split("_")[0]);
  const receipts = () => db.sql("select version from supabase_migrations.schema_migrations order by version").split(/\r?\n/u);
  assert.deepEqual(receipts(), versions);
  assert.equal(db.sql("select count(*) from auth.users union all select count(*) from storage.objects union all select count(*) from public.organization_memberships"), "0\n0\n0");
  assert.throws(() => db.sql("begin;\n" + readFileSync(path.join(root, "supabase/migrations", files[0]), "utf8")),
    /requires an empty, dedicated Supabase project/u, "Reject a second installation before any DDL");
  db.migrate();
  assert.deepEqual(receipts(), versions, "Reapplying pending migrations must be a no-op");
  if (values.bootstrap) {
      db.runCli("migration", "new", "bootstrap_receipt_probe");
      const directory = path.join(db.workdir, "supabase/migrations");
      const file = readdirSync(directory).find((name) => name.endsWith("_bootstrap_receipt_probe.sql"));
      assert.ok(file);
      const version = file.split("_", 1)[0];
      assert.ok(version > versions.at(-1), "Receipt probe must be a forward migration");
      writeFileSync(path.join(directory, file), "create table private.bootstrap_receipt_probe(id integer); alter table private.bootstrap_receipt_probe enable row level security;\n");
      db.runCli("migration", "up", "--local", "--yes");
      assert.equal(db.sql("select to_regclass('private.bootstrap_receipt_probe') is not null;"), "t");
      assert.equal(db.sql(`select count(*) from supabase_migrations.schema_migrations where version='${version}';`), "1");
      db.sql(`begin; drop table private.bootstrap_receipt_probe; delete from supabase_migrations.schema_migrations where version='${version}'; commit;`);
      unlinkSync(path.join(directory, file));
      assert.deepEqual(receipts(), versions);
      console.log("DATABASE_CHECK|PASS|refuse_nonempty_bootstrap_and_apply_future_suffix");
  }
  for (const name of ["test:local-database", "test:db-config", "test:db-advisor", "test:foreign-key-indexes"]) runScript(name);
  {
    for (const name of ["test:single-choir", "test:choir-storage", "test:choir-management", "test:choir-privacy"]) runScript(name);
  }
  if (values.full) {
    // The control-plane harness creates exactly four assignments. Run it on
    // the empty baseline so it can assert the complete set visible to an owner.
    runScript("test:phase6-5g-practice-learning");
    db.seedRepertoire();
    for (const name of [
      "test:piece-file-upload-rls", "test:private-storage-keys", "test:rehearsal-attendance",
      "test:db-history", "test:musicxml-release-preflight",
      "test:measure-map-resources", "test:musicxml-resources", "test:offline-mode", "test:offline-auth", "test:offline-asset-batch",
      "test:member-onboarding", "test:member-rsc-auth", "test:auth-email-flow", "test:auth-response-safety",
      "test:member-invitation-lock-order:static", "test:expired-guest-access:static", "test:organization-presentation", "audit:i18n",
      "test:member-invitation-lock-order", "test:expired-guest-access", "test:security-audit",
      "test:bulk-member-invitations", "test:bulk-playback-import:full", "test:calendar-subscriptions:full", "test:pdf-annotations:full",
      "test:account-setup", "test:admin-invite-continuation:full", "test:global-auth-deletion-gate",
      "test:phase6-5h2-onboarding", "test:storage-janitor-production", "test:storage-janitor-live-references",
      "test:public-rls-policies",
      "test:guided-practice", "test:guided-practice-settings", "test:assignment-retention",
      "test:rehearsal-wrap-up", "test:practice-task", "test:concert-mode:full",
      "test:pdf-annotation-layers", "test:pdf-annotation-select-rls", "test:piece-files-rls",
      "test:member-playback-access", "test:piece-playback-listing",
      "test:measure-time-map-entry-select-rls", "test:repertoire-plan-cache", "test:pieces-rls", "test:storage-objects-rls", "test:storage-objects-redesign",
    ]) runScript(name);
    runScript("audit:storage-paths", ["--classifier-self-test"]);
    runScript("audit:storage-paths", ["--populated-regression"]);
    run("musicxml-piece-integration", () => db.sql(readFileSync(path.join(root, "supabase/tests/musicxml_piece_integration_harness.sql"), "utf8")));
    run("storage-scale", () => command(process.execPath, ["scripts/storage-objects-scale-audit.mjs", "--scales=100", "--skip-baseline", "--distributions=manager_mixed,broad_member_mixed,narrow_member,unrelated_global", "--queries=helper_only,exact_authorized_begin,exact_unauthorized_existing,broad_limit_50", "--assert-equivalence", "--assert-ci-budgets"], { env: db.env, print: true }));
  }
  if (values["with-auth"]) {
    db.startAuth();
    runScript("test:local-database");
    if (values.full) {
      runScript("test:global-auth-identity-deletion-production");
    }
    {
      for (const name of ["test:invitation-password-auth", "test:password-recovery-auth"]) {
        runScript(name, ["--confirm-disposable-auth-stack=AUTH-SESSION-TESTS"]);
      }
    }
    if (values.full) {
      runScript("test:storage-objects-e2e");
      runScript("test:storage-operation-gate");
      runScript("test:access-control");
      runScript("test:bulk-playback-upload");
    }
    if (values["with-browser"]) {
      runScript("test:first-use-onboarding");
      runScript("test:pdf-annotation-save-recovery");
      runScript("test:offline-media-e2e", ["tests/recovery-active-session.spec.ts", "tests/logout-security.spec.ts", "tests/rehearsal-private-notes.spec.ts", "tests/practice-task-workflow.spec.ts"]);
      runScript("test:offline-media-e2e", ["--skip-build", "tests/offline-protected-media.spec.ts", "tests/pdf-annotations.spec.ts", "tests/score-loading.spec.ts"]);
      runScript("test:offline-media-e2e", ["--skip-build", "tests/concert-mode.spec.ts", "tests/musicxml-controlled-rollout.spec.ts"]);
      runScript("test:guided-practice:e2e", ["--skip-build"]);
      runScript("test:offline-media-e2e", ["--skip-build", "tests/choirspace.spec.ts", "tests/admin-visual-adjustments.spec.ts", "tests/member-workflows.spec.ts"]);
    }
  }
  assert.deepEqual(failures, [], `Database checks failed: ${failures.join(", ")}`);
  console.log(JSON.stringify({ result: "EMPTY_INSTALL_PASS", migrations: versions.length, project: db.id }));
} finally {
  db.stop();
}
