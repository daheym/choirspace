import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

export const root = path.resolve(import.meta.dirname, "../..");
export const postgresVersion = "17.11.0.002";
// Separate blocks keep DB, API, mail and shadow ports below both Docker
// Linux and Windows dynamic port ranges on the development machine.
export const localPorts = Object.freeze({
  janitor: 28822, replay: 28922, musicXml: 28942,
});
const cli = path.join(root, "node_modules/supabase/dist/supabase.js");
const excluded = "gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor";

export function command(commandName, args, { input, env = {}, print = false } = {}) {
  const result = spawnSync(commandName, args, {
    cwd: root, input, env: { ...process.env, ...env }, encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024, windowsHide: true,
  });
  // An early psql rejection can close Docker's stdin mid-write (EOF on
  // Windows). Keep the server error so the test can check the exact guard.
  if (result.status !== 0) {
    const output = [result.error?.message, result.stderr, !result.error && result.stdout].filter(Boolean).join("\n");
    if (args[0] === cli && ["start", "status"].includes(args[1])) {
      throw new Error("Local Supabase failed to start. Check Docker and the test ports.");
    }
    throw new Error(output);
  }
  if (print) process.stdout.write(result.stdout);
  return result.stdout;
}

export function migrationFiles() {
  return readdirSync(path.join(root, "supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
}

// Only a freshly generated project can be targeted. Never read a connection URL
// or accept the developer's container through the environment.
export function createDisposableDatabase(label, port = localPorts.replay) {
  assert.match(label, /^[a-z-]+$/u);
  // The CLI truncates long project IDs; keep the complete random identity short.
  const id = `chor-${label.slice(0, 16)}-${Date.now()}-${randomBytes(2).toString("hex")}`;
  const workdir = path.join(root, "build", id);
  const migrations = path.join(workdir, "supabase/migrations");
  const container = `supabase_db_${id}`;
  mkdirSync(migrations, { recursive: true });
  mkdirSync(path.join(workdir, "supabase/.temp"), { recursive: true });
  mkdirSync(path.join(workdir, "supabase/templates"), { recursive: true });
  const config = readFileSync(path.join(root, "supabase/config.toml"), "utf8");
  const authStart = config.search(/^\[auth\]\s*$/mu);
  assert.ok(authStart >= 0);
  writeFileSync(path.join(workdir, "supabase/config.toml"), `project_id = "${id}"
[api]
port = ${port - 1}
[db]
port = ${port}
shadow_port = ${port - 2}
major_version = 17
[db.seed]
enabled = false
[studio]
enabled = false
port = ${port + 1}
[analytics]
enabled = false
port = ${port + 5}
[storage]
file_size_limit = "100MiB"
[local_smtp]
port = ${port + 2}
smtp_port = ${port + 3}
pop3_port = ${port + 4}
${config.slice(authStart)}
`);
  for (const file of ["invite.html", "magic-link.html", "recovery.html"]) {
    copyFileSync(path.join(root, "supabase/templates", file), path.join(workdir, "supabase/templates", file));
  }
  writeFileSync(path.join(workdir, "supabase/.temp/postgres-version"), postgresVersion);
  const runCli = (...args) => command(process.execPath, [cli, ...args, "--workdir", workdir]);
  const sql = (input) => command("docker", ["exec", "-i", container, "psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres", "-f", "-"], { input }).trim();
  const copyMigrations = (files) => {
    for (const file of files) copyFileSync(path.join(root, "supabase/migrations", file), path.join(migrations, file));
  };
  function stop(...args) {
    const dispose = () => runCli("stop", "--project-id", id, ...args, "--yes");
    try {
      dispose();
    } catch (error) {
      // Docker can reject concurrent prune operations. Preserve the restart
      // volume when switching from database-only to the full local stack.
      if (!error.message.includes("LegacyStopContainerPruneError")) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
      dispose();
    }
  }
  return {
    id, workdir, container, port, sql, runCli, copyMigrations,
    env: { SUPABASE_DB_CONTAINER: container, PDF_ANNOTATIONS_DB_CONTAINER: container, OFFLINE_MEDIA_SUPABASE_WORKDIR: workdir.replaceAll("\\", "/") },
    start() { runCli("start", "--exclude", excluded, "--yes"); },
    stop() { stop("--no-backup"); },
    startAuth() {
      stop();
      runCli("start", "--exclude", "realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor", "--yes");
    },
    seedRepertoire() {
      const fixture = readFileSync(path.join(root, "supabase/tests/synthetic_repertoire.sql"), "utf8");
      sql("set choirspace.disposable = 'yes';\n" + fixture);
    },
    migrate() {
      copyMigrations(migrationFiles());
      runCli("migration", "up", "--local", "--yes");
    },
  };
}
