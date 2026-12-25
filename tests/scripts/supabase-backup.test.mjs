import { after, test } from "node:test";
import assert from "node:assert/strict";
import { appendFile, copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { backupStorage, hashFile, loadEnvironment, resolveConfig as resolveTarget, runBackup } from "../../scripts/backup-supabase.mjs";

import { verifyArchive } from "../../scripts/backup-check.mjs";
import { recoveryPlan, savePlan } from "../../scripts/restore-plan.mjs";
import { baseline } from "../../scripts/lib/schema-contract.mjs";
import { checkTargets, restoreObjects } from "../../scripts/restore-storage.mjs";

const directories = [];
async function temp() {
  const dir = await mkdtemp(join(tmpdir(), "supabase-backup-test-"));
  directories.push(dir);
  return dir;
}
after(async () => {
  for (const dir of directories) {
    // Recursive cleanup is restricted to this test's newly allocated temp roots.
    assert.ok(resolve(dir).startsWith(resolve(tmpdir()) + sep));
    assert.ok(dir.includes("supabase-backup-test-"));
    await rm(dir, { recursive: true, force: true });
  }
});

const fake = randomBytes(18).toString("hex");
const base = {
  CHOIRSPACE_SETUP_DATABASE_URL: "postgresql://postgres:" + fake + "@127.0.0.1:29512/postgres",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:29511",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_" + randomBytes(18).toString("base64url"),
  EXPECTED_SUPABASE_PROJECT_REF: "local",
};
const resolveConfig = (env, options) => resolveTarget(env, {
  output: tmpdir(), project: env.EXPECTED_SUPABASE_PROJECT_REF, ...options,
});

test("env precedence, explicit file isolation, literal passwords, and no env mutation", async () => {
  const dir = await temp();
  await writeFile(join(dir, ".env"), "VALUE=base\nONLY_DEFAULT=yes\n");
  await writeFile(join(dir, ".env.local"), 'VALUE=local\nPASSWORD="a$literal#password"\n');
  await writeFile(join(dir, ".env.hosted.local"), "VALUE=hosted\n");
  await writeFile(join(dir, ".env.cloud.local"), "VALUE=cloud\n");
  assert.equal((await loadEnvironment(dir, undefined, {})).VALUE, "local");
  assert.equal((await loadEnvironment(dir, undefined, {})).PASSWORD, "a$literal#password");
  const selected = await loadEnvironment(dir, [".env.hosted.local", ".env.cloud.local"], { VALUE: "shell" });
  assert.deepEqual(selected, { VALUE: "shell" });
  assert.match(await readFile(join(dir, ".env.local"), "utf8"), /VALUE=local/);
  await assert.rejects(loadEnvironment(dir, ["missing"], {}), /Cannot read environment file/);
});

test("hosted backup pin rejects stale or redirected targets before any I/O", () => {
  const ref = "a".repeat(20);
  const old = "b".repeat(20);
  const hosted = {
    ...base, EXPECTED_SUPABASE_PROJECT_REF: ref,
    NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
    CHOIRSPACE_SETUP_DATABASE_URL: `postgresql://postgres:${fake}@db.${ref}.supabase.co:5432/postgres`,
  };
  assert.equal(resolveConfig(hosted).db.hostname, `db.${ref}.supabase.co`);
  const pool = `postgresql://postgres.${ref}:${fake}@aws-0-region.pooler.supabase.com:5432/postgres`;
  assert.equal(resolveConfig({ ...hosted, CHOIRSPACE_SETUP_DATABASE_URL: pool }).db.username, `postgres.${ref}`);
  for (const override of [
    { EXPECTED_SUPABASE_PROJECT_REF: "" },
    { CHOIRSPACE_SETUP_DATABASE_URL: pool.replace(ref, old) },
    { SUPABASE_URL: `https://${old}.supabase.co` },
    { CHOIRSPACE_SETUP_DATABASE_URL: hosted.CHOIRSPACE_SETUP_DATABASE_URL.replace(ref, old), NEXT_PUBLIC_SUPABASE_URL: `https://${old}.supabase.co` },
    { CHOIRSPACE_SETUP_DATABASE_URL: `${hosted.CHOIRSPACE_SETUP_DATABASE_URL}?host=db.${old}.supabase.co` },
    { CHOIRSPACE_SETUP_DATABASE_URL: pool + "?user=postgres." + old },
    { CHOIRSPACE_SETUP_DATABASE_URL: pool + "?hostaddr=127.0.0.1" },
    { PGHOSTADDR: "127.0.0.1" },
    { PGSERVICE: "old-project" },
    { CHOIRSPACE_SETUP_DATABASE_URL: pool.replace(":5432", ""), PGPORT: "5499" },
    { CHOIRSPACE_SETUP_DATABASE_URL: base.CHOIRSPACE_SETUP_DATABASE_URL },
  ]) assert.throws(() => resolveConfig({ ...hosted, ...override }), /EXPECTED_SUPABASE_PROJECT_REF/);
  assert.throws(() => resolveConfig({ ...hosted, CHOIRSPACE_SETUP_DATABASE_URL: pool.replace(ref, old) },
    { skipStorage: true }), /EXPECTED_SUPABASE_PROJECT_REF/);
});

test("connection validation prevents public-key-only, transaction pooler and mixed-project backups", () => {
  const ref = randomBytes(10).toString("hex");
  const remote = { ...base, EXPECTED_SUPABASE_PROJECT_REF: ref,
    NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
    CHOIRSPACE_SETUP_DATABASE_URL: `postgresql://postgres.${ref}:${fake}@aws-0-region.pooler.supabase.com:5432/postgres` };
  assert.throws(() => resolveConfig({ ...base, CHOIRSPACE_SETUP_DATABASE_URL: undefined }), /API keys alone/);
  assert.throws(() => resolveConfig({ ...base, NEXT_PUBLIC_SUPABASE_URL: undefined }), /Storage backup requires/);
  assert.throws(() => resolveConfig({ ...base, SUPABASE_SERVICE_ROLE_KEY: "sb_publishable_" + fake }), /silently omit/);
  const legacy = ["header", Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url"), fake].join(".");
  assert.ok(resolveConfig({ ...base, SUPABASE_SERVICE_ROLE_KEY: legacy }).key === legacy);
  assert.ok(resolveConfig({ ...base, SUPABASE_SERVICE_ROLE_KEY: undefined }, { skipStorage: true }).skipStorage);
  assert.throws(() => resolveConfig({ ...remote, CHOIRSPACE_SETUP_DATABASE_URL:
    remote.CHOIRSPACE_SETUP_DATABASE_URL.replace(":5432/", ":6543/") }), /Session pooler/);
  for (const override of [
    { ...remote, NEXT_PUBLIC_SUPABASE_URL: base.NEXT_PUBLIC_SUPABASE_URL },
    { ...base, NEXT_PUBLIC_SUPABASE_URL: remote.NEXT_PUBLIC_SUPABASE_URL },
    { ...remote, CHOIRSPACE_SETUP_DATABASE_URL: remote.CHOIRSPACE_SETUP_DATABASE_URL + "?sslmode=disable" },
    { ...base, CHOIRSPACE_SETUP_DATABASE_URL: base.CHOIRSPACE_SETUP_DATABASE_URL + "?host=example.invalid" },
  ]) assert.throws(() => resolveConfig(override), /EXPECTED_SUPABASE_PROJECT_REF/);
  assert.throws(() => resolveConfig(remote, { project: "local" }), /EXPECTED_SUPABASE_PROJECT_REF/);
  assert.throws(() => resolveConfig(remote, { output: process.cwd() }), /outside/);
  assert.throws(() => resolveConfig(remote, { output: "relative" }), /absolute/);
  const target = resolveConfig(remote);
  assert.equal(target.db.password, "");
  assert.equal(target.local, false);
  assert.ok(!target.db.href.includes(fake));
});

test("copied standalone script runs outside the repo without dependencies and hides credentials", async () => {
  const dir = await temp();
  await copyFile("scripts/backup-supabase.mjs", join(dir, "backup.mjs"));
  await writeFile(join(dir, ".env.backup.local"), Object.entries(base).map(([key, value]) => `${key}=${value}`).join("\n"));
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/SUPABASE|DATABASE_URL|POSTGRES_URL|^PG/.test(key)));
  const result = spawnSync(process.execPath, [join(dir, "backup.mjs"), "--project-dir", dir,
    "--env-file", ".env.backup.local", "--project", "local", "--output", tmpdir(), "--dry-run"], {
    cwd: dir, env: cleanEnv, encoding: "utf8", windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr);
  for (const value of [base.SUPABASE_SERVICE_ROLE_KEY, fake]) assert.ok(!(result.stdout + result.stderr).includes(value));
  assert.equal(JSON.parse(result.stdout).databasePort, "29512");
  assert.ok(!(await readdir(dir)).includes("backups"));
});

async function storageServer(handler) {
  const server = createServer(async (request, response) => {
    try {
      let body = "";
      for await (const chunk of request) body += chunk;
      await handler(request, response, body ? JSON.parse(body) : null);
    } catch (error) {
      response.writeHead(500).end(error.message);
    }
  });
  await new Promise((accept) => server.listen(0, "127.0.0.1", accept));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((accept) => { server.close(accept); server.closeAllConnections(); }),
  };
}

test("Storage follows pagination and folders and preserves binary/private/unusual filenames", async () => {
  const dir = await temp();
  const bytes = Buffer.from([0, 255, 13, 10, 128]);
  const objects = Array.from({ length: 101 }, (_, i) => ({ id: String(i), name: `file-${i}`, metadata: { size: bytes.length } }));
  objects.push({ id: null, name: "folder", metadata: null });
  let correctAuth = true;
  const seenOffsets = [];
  const server = await storageServer((req, res, body) => {
    correctAuth &&= req.headers.apikey === base.SUPABASE_SERVICE_ROLE_KEY && !req.headers.authorization;
    if (req.url.startsWith("/storage/v1/bucket?")) return res.end(JSON.stringify([{ id: "private", public: false }]));
    if (req.url === "/storage/v1/object/list/private") {
      if (body.prefix === "") {
        seenOffsets.push(body.offset);
        return res.end(JSON.stringify(objects.slice(body.offset, body.offset + body.limit)));
      }
      return res.end(JSON.stringify([{ id: "nested", name: "CON:Ä?#.txt", metadata: { size: bytes.length, mimetype: "application/octet-stream" } }]));
    }
    if (req.url.startsWith("/storage/v1/object/private/")) return res.end(bytes);
    res.writeHead(404).end();
  });
  try {
    const config = resolveConfig({ ...base, NEXT_PUBLIC_SUPABASE_URL: server.url });
    const result = await backupStorage(config, dir);
    assert.deepEqual(result, { buckets: 1, objects: 102 });
    assert.equal(correctAuth, true);
    assert.deepEqual(seenOffsets, [0, 100]);
    const index = (await readFile(join(dir, "storage/objects.ndjson"), "utf8")).trim().split("\n").map(JSON.parse);
    assert.equal(index.at(-1).key, "folder/CON:Ä?#.txt");
    for (const entry of index) {
      assert.match(entry.file, /^storage\/objects\/[a-f0-9]{64}\.bin$/);
      assert.deepEqual(await readFile(join(dir, entry.file)), bytes);
      assert.equal(await hashFile(join(dir, entry.file)), entry.sha256);
    }
  } finally { await server.close(); }
});

test("Storage failures and size changes fail the backup instead of omitting objects", async () => {
  for (const status of [403, 200]) {
    const dir = await temp();
    const server = await storageServer((req, res) => {
      if (req.url.startsWith("/storage/v1/bucket?")) return res.end(JSON.stringify([{ id: "private" }]));
      if (req.url.startsWith("/storage/v1/object/list/")) return res.end(JSON.stringify([{ id: "1", name: "data", metadata: { size: 999 } }]));
      res.writeHead(status).end("short");
    });
    try {
      await assert.rejects(backupStorage(resolveConfig({ ...base, NEXT_PUBLIC_SUPABASE_URL: server.url }), dir), status === 403 ? /HTTP 403/ : /size changed/);
    } finally { await server.close(); }
  }
});

test("recovery requires matching source and a distinct pinned destination", () => {
  const prior = randomBytes(10).toString("hex");
  const next = randomBytes(10).toString("hex");
  const plan = { source: prior, project: next, expected: next,
    original: "https://" + prior + ".supabase.co", target: "https://" + next + ".supabase.co" };
  assert.doesNotThrow(() => checkTargets(plan));
  for (const overrides of [
    { expected: prior }, { project: prior, expected: prior, target: plan.original },
    { source: "local" }, { source: next }, { original: plan.original + "/path" },
    { project: "local", expected: "local" }, { original: "http://localhost:29511", source: "local",
      project: "local", expected: "local", target: "http://localhost:29511" },
  ]) assert.throws(() => checkTargets({ ...plan, ...overrides }));
});

async function archiveExample() {
  const root = await temp();
  const buckets = ["choir-files", "concert-recordings", "organization-branding"].map((id) =>
    ({ id, public: id === "organization-branding", allowed_mime_types: ["audio/mpeg"], file_size_limit: 8 }));
  const files = {};
  async function put(name, value) {
    await writeFile(join(root, name), value);
    return { bytes: Buffer.byteLength(value), sha256: await hashFile(join(root, name)) };
  }
  await mkdir(join(root, "storage/objects"), { recursive: true });
  for (const name of ["database.dump", "database.list", "roles.sql"]) files[name] = await put(name, "fixture");
  files["storage/buckets.json"] = await put("storage/buckets.json", JSON.stringify(buckets));
  const key = "score/Alto 1.mp3";
  const name = "storage/objects/" + createHash("sha256").update("choir-files\0" + key).digest("hex") + ".bin";
  const row = { bucket: "choir-files", key, file: name, ...await put(name, "123"),
    metadata: { metadata: { mimetype: "audio/mpeg" } } };
  const manifest = { formatVersion: 1, status: "complete", storage: { status: "complete", buckets: 3, objects: 1 }, files };
  const record = async (rows) => {
    files["storage/objects.ndjson"] = await put("storage/objects.ndjson", rows.map(x => JSON.stringify(x)).join("\n") + "\n");
    return (await put("manifest.json", JSON.stringify(manifest))).sha256;
  };
  return { root, buckets, put, row, record, digest: await record([row]) };
}

test("archive inventory rejects corruption, traversal, missing objects and duplicate records", async () => {
  const { root, put, row, digest, record } = await archiveExample();
  const archive = await verifyArchive(root, { digest });
  assert.equal(archive.bytes, 3);
  await assert.rejects(verifyArchive(root, { digest: "0".repeat(64) }), /trusted/u);
  await put(row.file, "124");
  await assert.rejects(verifyArchive(root), /mismatch/u);
  await put(row.file, "123");
  await record([{ ...row, file: "../roles.sql" }]);
  await assert.rejects(verifyArchive(root), /Unsafe/u);
  await record([row, row]);
  await assert.rejects(verifyArchive(root), /Duplicate/u);
  await record([]);
  await assert.rejects(verifyArchive(root));
  await record([row]);
  await put("database.dump", "altered");
  await assert.rejects(verifyArchive(root), /mismatch/u);
});

test("Storage import checks the complete target, never overwrites and verifies downloaded bytes", async () => {
  const { root, buckets, row, digest } = await archiveExample();
  const archive = await verifyArchive(root, { digest });
  const requests = [];
  let data;
  let existing = [];
  const server = await storageServer((req, res, body) => {
    requests.push([req.method, req.url, req.headers["x-upsert"]]);
    if (req.method === "POST") data = String(body);
    res.end(data);
  });
  const sql = ([query]) => query.includes("storage.buckets") ? buckets : existing;
  const run = (extra) => restoreObjects({ archive, sql, url: server.url,
    key: base.SUPABASE_SERVICE_ROLE_KEY, ...extra });
  try {
    await run({});
    assert.equal(requests.length, 0);
    buckets[0].public = true;
    await assert.rejects(run({ apply: true }), /visibility/u);
    buckets[0].public = false;
    existing = [{ bucket_id: row.bucket, name: "unrelated" }];
    await assert.rejects(run({ apply: true }), /not empty/u);
    await assert.rejects(run({ apply: true, resume: true }), /Unexpected destination/u);
    assert.equal(requests.length, 0);
    existing = [];
    await run({ apply: true });
    assert.deepEqual(requests[0], ["POST", "/storage/v1/object/choir-files/score/Alto%201.mp3", "false"]);
    assert.equal(requests[1][0], "GET");
    existing = [{ bucket_id: row.bucket, name: row.key }];
    await run({ resume: true, apply: true });
    data = "125";
    await assert.rejects(run({ resume: true, apply: true }), /content mismatch/u);
    assert.equal(requests.filter(([method]) => method === "POST").length, 1);
  } finally { await server.close(); }
});

test("full archive restores data, Auth/Storage schemas, sequences, roles, RLS, triggers and grants", {
  skip: process.env.SUPABASE_BACKUP_INTEGRATION !== "1" ? "Set SUPABASE_BACKUP_INTEGRATION=1; requires local PostgreSQL server/client tools" : false,
  timeout: 300_000,
}, async () => {
  const dir = await temp();
  const data = join(dir, "pgdata");
  const tcp = createTcpServer();
  await new Promise((accept) => tcp.listen(0, "127.0.0.1", accept));
  const port = tcp.address().port;
  await new Promise((accept) => tcp.close(accept));
  const bin = process.env.SUPABASE_BACKUP_PG_BIN;
  function tool(name, args) {
    const command = bin ? join(bin, `${name}${process.platform === "win32" ? ".exe" : ""}`) : name;
    // Initializing a cluster writes thousands of small files. Keep this
    // bounded while allowing slow workstations to finish their first sync.
    const timeout = name === "initdb" ? 180_000 : 60_000;
    const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true, timeout,
      stdio: name === "pg_ctl" ? "ignore" : "pipe",
      env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/iu.test(key))),
        PGHOST: "127.0.0.1", PGPORT: String(port), PGUSER: "backup_owner", PGDATABASE: "postgres", PGPASSWORD: fake } });
    const reason = result.error?.code || result.signal || `exit ${result.status}`;
    assert.equal(result.status, 0, `${name} failed during the temporary cluster integration test (${reason})`);
    return result.stdout?.trim().replaceAll("\r\n", "\n") ?? "";
  }
  const passfile = join(dir, "init.txt");
  await writeFile(passfile, fake + "\n", { mode: 0o600, flag: "wx" });
  tool("initdb", ["-D", data, "--auth=scram-sha-256", "--pwfile=" + passfile, "--username=backup_owner", "--no-locale", "--encoding=UTF8"]);
  // Distro packages can default to a system socket directory that is
  // inaccessible to the unprivileged user running this loopback-only test.
  await appendFile(join(data, "postgresql.conf"), "\nunix_socket_directories = ''\n");
  let started = false;
  try {
    tool("pg_ctl", ["-D", data, "-l", join(dir, "postgres.log"), "-o", `-p ${port} -h 127.0.0.1`, "-w", "start"]);
    started = true;
    tool("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-c", `
      CREATE ROLE backup_reader;
      CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA private;
      CREATE TABLE auth.users(id integer PRIMARY KEY, password_hash text);
      INSERT INTO auth.users VALUES(1, 'fixture-hash');
      CREATE TABLE storage.objects(id integer PRIMARY KEY, name text);
      INSERT INTO storage.objects VALUES(1, 'folder/file.txt');
      CREATE TABLE public.notes(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id integer REFERENCES auth.users(id), body text);
      INSERT INTO public.notes(user_id, body) VALUES(1, U&'Gr\\00FC\\00DFe\\000Aline two');
      CREATE TABLE private.audit(note_id bigint);
      CREATE FUNCTION public.audit_note() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO private.audit VALUES(NEW.id); RETURN NEW; END $$;
      CREATE TRIGGER audit_note AFTER INSERT ON public.notes FOR EACH ROW EXECUTE FUNCTION public.audit_note();
      ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
      CREATE POLICY read_notes ON public.notes FOR SELECT TO backup_reader USING (user_id = 1);
      GRANT USAGE ON SCHEMA public TO backup_reader;
      GRANT SELECT ON public.notes TO backup_reader;
    `]);
    const testTarget = (role, folder) => resolveConfig({
      EXPECTED_SUPABASE_PROJECT_REF: "local",
      CHOIRSPACE_SETUP_DATABASE_URL: `postgresql://${role}:${fake}@127.0.0.1:${port}/postgres`,
      SUPABASE_BACKUP_PG_BIN: bin,
    }, { output: join(dir, folder), skipStorage: true });
    const config = testTarget("backup_owner", "backups");
    const backup = await runBackup(config);
    assert.ok(!backup.endsWith(".partial"));
    const manifest = JSON.parse(await readFile(join(backup, "manifest.json"), "utf8"));
    await assert.rejects(verifyArchive(backup), /deliberate database-only/u);
    await verifyArchive(backup, { allowDatabaseOnly: true });
    assert.equal(manifest.status, "complete");
    assert.equal(manifest.storage.status, "skipped");
    for (const [file, info] of Object.entries(manifest.files)) assert.equal(await hashFile(join(backup, file)), info.sha256);
    assert.doesNotMatch(await readFile(join(backup, "roles.sql"), "utf8"), /PASSWORD '/);
    assert.match(await readFile(join(backup, "roles.sql"), "utf8"), /CREATE ROLE backup_reader/);
    tool("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE restore_test TEMPLATE template0"]);
    tool("pg_restore", ["--exit-on-error", "--single-transaction", "--dbname", "restore_test", join(backup, "database.dump")]);
    const restored = tool("psql", ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "--dbname", "restore_test", "-c", `
      SELECT password_hash FROM auth.users;
      SELECT name FROM storage.objects;
      SELECT body = U&'Gr\\00FC\\00DFe\\000Aline two' FROM public.notes;
      INSERT INTO public.notes(user_id, body) VALUES(1, 'next') RETURNING id;
      SELECT note_id FROM private.audit;
      SELECT relrowsecurity FROM pg_class WHERE oid = 'public.notes'::regclass;
      SELECT count(*) FROM pg_policies WHERE tablename='notes';
      SELECT has_table_privilege('backup_reader', 'public.notes', 'SELECT');
    `]);
    assert.match(restored, /fixture-hash\nfolder\/file.txt\nt\n2\nINSERT 0 1\n2\nt\n1\nt/);
    // A real permission failure must retain a partial directory without a manifest.
    tool("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-c", "CREATE ROLE restricted LOGIN"]);
    const restricted = testTarget("restricted", "failed");
    await assert.rejects(runBackup(restricted), /Backup failed/);
    const partials = await readdir(join(dir, "failed"));
    assert.equal(partials.length, 1);
    assert.ok(partials[0].endsWith(".partial"));
    assert.ok(!(await readdir(join(dir, "failed", partials[0]))).includes("manifest.json"));
  } finally {
    if (started) tool("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
  }
});

test("offline restore selects only the v1 data and two Auth tables, never sessions or DDL", async () => {
  const entries = [
    "TABLE DATA auth sessions", "TABLE DATA auth identities", "TABLE DATA auth users",
    "TABLE DATA storage objects", "TABLE DATA auth refresh_tokens", "TABLE DATA cron job",
    "FUNCTION private admin()", "SCHEMA - private", "POLICY storage objects",
    "TABLE DATA public practice_assignment_completions",
    "SEQUENCE SET private storage_janitor_events_id_seq",
    ...[...baseline.matchAll(/^CREATE TABLE (public|private)\.(\w+) \(/gmu)]
      .map(([, schema, name]) => "TABLE DATA " + schema + " " + name),
  ];
  const sample = entries.map((item, index) => `${index + 10}; 0 42 ${item} postgres`).join("\r\n") + "\r\n";
  const list = recoveryPlan(sample);
  assert.equal(list.trim().split("\n").length, 63);
  assert.match(list, /TABLE DATA public practice_assignment_completions/u);
  assert.match(list, /TABLE DATA auth identities/u);
  assert.match(list, /TABLE DATA auth users/u);
  assert.doesNotMatch(list, /refresh_tokens|auth sessions|storage objects|cron job|FUNCTION |SCHEMA |POLICY /u);
  for (const invalid of [
    sample.replace("TABLE DATA public practice_assignment_completions", "TABLE DATA auth sessions"),
    sample.replace("TABLE DATA auth identities", "TABLE DATA auth sessions"),
    sample.replace("DATA public choir ", "DATA public stray "),
    sample + "990; 0 0 TABLE DATA public choir postgres\n",
    sample + "991; 0 0 TABLE DATA private extra postgres\n",
    sample + "10; 0 0 TABLE DATA admin unknown postgres\n",
    sample.replace("SET private storage_janitor_events_id_seq", "SET private other"),
  ]) assert.throws(() => recoveryPlan(invalid), /inventory/u);
  const dir = await temp();
  const root = join(dir, "checked");
  await mkdir(root);
  await writeFile(join(root, "database.list"), sample);
  const output = join(dir, "review.list");
  await savePlan({ root, output });
  assert.equal(await readFile(output, "utf8"), list);
  await assert.rejects(savePlan({ root, output }), { code: "EEXIST" });
  await assert.rejects(savePlan({ root, output: join(root, "plan.list") }), /outside/u);
  await assert.rejects(savePlan({ root, output: resolve("plan.list") }), /outside/u);
  await assert.rejects(savePlan({ root, output: join(dir, "plan.sql") }), /ABSOLUTE/u);
});

test("Storage cannot restore to the same loopback project under a different host alias", () => {
  assert.throws(() => checkTargets({
    source: "local", project: "local", expected: "local",
    original: "http://127.0.0.1:29511", target: "http://localhost:29511",
  }));
});
