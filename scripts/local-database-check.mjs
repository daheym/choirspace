import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

export function localDatabaseContainer(args = process.argv.slice(2)) {
  const { values } = parseArgs({
    args,
    options: {
      "db-container": {
        type: "string",
        default: process.env.SUPABASE_DB_CONTAINER?.trim() || "supabase_db_choirspace-local",
      },
    },
  });
  const container = values["db-container"];
  if (!/^supabase_db_[a-zA-Z0-9][a-zA-Z0-9_.-]*$/u.test(container)) {
    throw new Error("--db-container must name a local supabase_db_* Docker container.");
  }
  return container;
}

export function runLocalPsql(input, container, root = process.cwd()) {
  const result = spawnSync("docker", [
    "exec", "-i", container, "psql", "-X", "-q", "-At",
    "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres", "-f", "-",
  ], { cwd: root, encoding: "utf8", input, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) {
    throw new Error(`Local SQL check failed (${container}):\n${
      result.error?.message || result.stderr || result.stdout || `exit ${result.status}`
    }`);
  }
  return result.stdout;
}

export function assertLocalMigrationHistory(container, root = process.cwd()) {
  const files = readdirSync(path.join(root, "supabase", "migrations"))
    .filter((file) => /^\d+_.+\.sql$/u.test(file)).sort();
  const expected = new Map(files.map((file) => [file.split("_", 1)[0], file]));
  const applied = JSON.parse(runLocalPsql(`
    begin read only;
    select coalesce(json_agg(json_build_object('version', version, 'name', name)
      order by version), '[]'::json)
    from supabase_migrations.schema_migrations;
    rollback;
  `, container, root));
  const appliedVersions = new Set(applied.map(({ version }) => version));
  const extra = applied.filter(({ version }) => !expected.has(version))
    .map(({ version, name }) => `${version}_${name}`);
  const missing = [...expected].filter(([version]) => !appliedVersions.has(version))
    .map(([, file]) => file);
  if (extra.length || missing.length) {
    throw new Error([
      `Local database migration history does not match this checkout (${container}).`,
      extra.length ? `Applied only in database:\n  ${extra.join("\n  ")}` : "",
      missing.length ? `Missing from database:\n  ${missing.join("\n  ")}` : "",
      "Changing Git branches does not roll back database migrations.",
      "Use a separate local Supabase project for this checkout, or reconcile the database with its owning branch.",
      "See docs/TROUBLESHOOTING.md#database-security-ci-checklist for migration checks.",
    ].filter(Boolean).join("\n"));
  }
  return applied.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const container = localDatabaseContainer();
  const count = assertLocalMigrationHistory(container);
  console.log(`Local database migration history matches this checkout (${count} migrations; ${container}).`);
}
