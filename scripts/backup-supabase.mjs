#!/usr/bin/env node
// Read-only logical database archive and independent Storage downloads.
// Only the optional local CLI discovery step depends on the checkout.
import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { parseArgs, parseEnv } from "node:util";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";

const HELP = `Usage: pnpm db:backup -- --project local|PROJECT_REF --output /private/directory
  [--dry-run] [--skip-storage] [--env-file filename] [--project-dir directory]
Read docs/operations/BACKUP_RESTORE.md before use. Pause writes and keep
the output on an encrypted volume outside this checkout. Requires PostgreSQL
17 client tools on PATH. An untested archive is not a recovery plan.`;
export async function loadEnvironment(projectDir, files, inherited = process.env) {
  const values = {};
  for (const name of files ?? [".env", ".env.local", ".env.setup"]) {
    try {
      // Node dotenv syntax: quoted values supported; no shell/$ interpolation.
      Object.assign(values, parseEnv(await readFile(resolve(projectDir, name), "utf8")));
    } catch (error) {
      if (error.code !== "ENOENT" || files) throw new Error("Cannot read environment file. Check its location and permissions.");
    }
  }
  return { ...values, ...inherited };
}

const isLocal = (host) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

export function resolveConfig(env, options = {}) {
  const projectDir = resolve(options.projectDir ?? process.cwd());
  const api = env.NEXT_PUBLIC_SUPABASE_URL && URL.parse(env.NEXT_PUBLIC_SUPABASE_URL);
  const raw = env.CHOIRSPACE_SETUP_DATABASE_URL;
  const db = raw && URL.parse(raw);
  if (!db || !["postgres:", "postgresql:"].includes(db.protocol) || !db.hostname || !db.username || db.hash) {
    throw new Error("Set CHOIRSPACE_SETUP_DATABASE_URL to a direct or session pooler URL. API keys alone cannot dump a database.");
  }
  if (db.hostname.endsWith(".pooler.supabase.com") && db.port === "6543") {
    throw new Error("Use the Session pooler on port 5432. Transaction pooling is unsupported.");
  }
  let password;
  try { password = decodeURIComponent(db.password); } catch { /* malformed encoding */ }
  if (!password) throw new Error("Missing or invalid encoded database password.");
  db.password = "";
  const skipStorage = options.skipStorage ?? false;
  const expected = env.EXPECTED_SUPABASE_PROJECT_REF;
  const local = expected === "local";
  const direct = db.hostname === "db." + expected + ".supabase.co" && db.username === "postgres";
  const pool = /^[a-z0-9-]+\.pooler\.supabase\.com$/u.test(db.hostname) && db.username === "postgres." + expected;
  const mismatch = "Check EXPECTED_SUPABASE_PROJECT_REF, database, Storage, --project and shell overrides. Remove connection query parameters.";
  if (!expected || options.project !== expected || db.pathname !== "/postgres" || db.search ||
      env.PGHOSTADDR || env.PGSERVICE || env.PGPORT || (env.SUPABASE_URL && env.SUPABASE_URL !== env.NEXT_PUBLIC_SUPABASE_URL) ||
      (api && (api.username || api.password || api.href !== api.origin + "/" ||
        !["http:", "https:"].includes(api.protocol)))) throw new Error(mismatch);
  if (local) {
    if (!isLocal(db.hostname) || !db.port || (api && (!isLocal(api.hostname) || !api.port))) throw new Error(mismatch);
  } else {
    if (!/^[a-z0-9]{20}$/u.test(expected) || ["yourprojectreference", "replacewithprojectid"].includes(expected) ||
        (!direct && !pool) || (db.port && db.port !== "5432") ||
        (api && api.origin !== "https://" + expected + ".supabase.co")) throw new Error(mismatch);
    db.port = "5432";
  }
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!skipStorage && (!api || !key || key.trim() !== key)) {
    throw new Error("Storage backup requires the Project URL and server key. Use --skip-storage for an explicit database-only archive.");
  }
  if (!skipStorage) {
    let serviceRole = false;
    try { serviceRole = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8")).role === "service_role"; } catch { /* Not a legacy JWT. */ }
    if (!/^sb_secret_[a-zA-Z0-9_-]{16,}$/u.test(key) && !serviceRole) {
      throw new Error("Storage requires an sb_secret_ key or a legacy service_role JWT. A public/anon/user key can silently omit private files.");
    }
  }
  const label = (skipStorage ? db.hostname : api.hostname).replace(/[^a-zA-Z0-9._-]/g, "_");
  const output = options.output || env.SUPABASE_BACKUP_DIR;
  if (!output || !isAbsolute(output)) throw new Error("Specify an absolute --output directory outside the checkout.");
  const outside = (root, path) => {
    const rel = relative(root, path);
    if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep)) {
      throw new Error("Backups must be stored outside the project.");
    }
  };
  outside(projectDir, resolve(output));
  return {
    projectDir, db, api, key, password, skipStorage, label, outside, output: resolve(output),
    ca: env.CHOIRSPACE_DB_CA_FILE, local,
    pgBin: env.SUPABASE_BACKUP_PG_BIN,
  };
}

function redact(message, config) {
  let result = String(message);
  for (const secret of [config.password, encodeURIComponent(config.password), config.key]) {
    if (secret) result = result.replaceAll(secret, "[REDACTED]");
  }
  return result.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[DATABASE_URL]");
}

export async function runTool(name, args, config, { outputFile } = {}) {
  const command = config.pgBin ? join(config.pgBin, `${name}${process.platform === "win32" ? ".exe" : ""}`) : name;
  // Password stays out of command arguments and logs. Never use a shell.
  // Exclude ambient libpq options, credentials and service overrides.
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => /^(?:PATH|PATHEXT|SystemRoot|TEMP|TMP|HOME|USERPROFILE|LANG|LC_ALL)$/iu.test(name)));
  Object.assign(env, { PGPASSWORD: config.password, PGCONNECT_TIMEOUT: "30", PGAPPNAME: "choirspace-backup",
    PGSSLMODE: config.local ? "disable" : "verify-full",
    ...(config.local ? {} : { PGSSLROOTCERT: config.ca || "system" }) });
  const output = outputFile ? createWriteStream(outputFile, { flags: "wx", mode: 0o600 }) : null;
  const child = spawn(command, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-16000); });
  if (!output) child.stdout.on("data", (chunk) => { stdout = (stdout + chunk).slice(-16000); });
  const completed = new Promise((accept, reject) => {
    child.on("error", () => reject(new Error(`Cannot start ${name}. Install PostgreSQL client tools and add their bin directory to PATH, or set SUPABASE_BACKUP_PG_BIN.`)));
    child.on("close", (code) => code === 0 ? accept() : reject(new Error(`${name} failed (${code}): ${redact(stderr, config)}`)));
  });
  await Promise.all([completed, output ? pipeline(child.stdout, output).catch((error) => {
    child.kill();
    throw error;
  }) : Promise.resolve()]);
  if (stderr.trim()) console.warn(redact(stderr.trim(), config));
  return stdout.trim();
}

export async function hashFile(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
}

export async function backupStorage(config, directory) {
  const headers = { apikey: config.key };
  // sb_secret keys belong only in apikey; legacy service-role JWTs also use Bearer.
  if (!config.key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${config.key}`;
  const base = `${config.api.href.replace(/\/$/, "")}/storage/v1`;
  async function request(path, body) {
    for (let attempt = 0; attempt < 4; attempt++) {
      let response;
      try {
        response = await fetch(`${base}${path}`, {
          method: body ? "POST" : "GET", redirect: "error",
          headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(300_000),
        });
      } catch {
        if (attempt === 3) throw new Error("Storage request failed after retries (network error/timeout).");
      }
      if (response?.ok) return response;
      if (response) {
        await response.body?.cancel();
        if ((response.status !== 429 && response.status < 500) || attempt === 3) {
          throw new Error(`Storage request failed (HTTP ${response.status}). No complete backup was published.`);
        }
      }
      await delay(500 * 2 ** attempt);
    }
  }
  const buckets = [];
  const bucketIds = new Set();
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const page = await (await request(`/bucket?limit=${pageSize}&offset=${offset}&sortColumn=id&sortOrder=asc`)).json();
    if (!Array.isArray(page)) throw new Error("Unexpected Storage bucket response.");
    for (const bucket of page) {
      if (bucketIds.has(bucket.id)) throw new Error("Storage bucket pagination repeated a bucket; refusing an incomplete backup.");
      bucketIds.add(bucket.id);
    }
    buckets.push(...page);
    if (page.length < pageSize) break;
  }
  await mkdir(join(directory, "storage", "objects"), { recursive: true, mode: 0o700 });
  await writeJson(join(directory, "storage", "buckets.json"), buckets);
  const index = join(directory, "storage", "objects.ndjson");
  await writeFile(index, "", { flag: "wx", mode: 0o600 });
  let count = 0;
  for (const bucket of buckets) {
    if (typeof bucket.id !== "string" || ["", ".", ".."].includes(bucket.id) || bucket.id.includes("/") ||
        (bucket.type && bucket.type !== "STANDARD")) {
      throw new Error("Unsupported Storage bucket type. Vector/analytics buckets require a separate backup.");
    }
    const folders = [""];
    const visited = new Set();
    for (let cursor = 0; cursor < folders.length; cursor++) {
      if (visited.has(folders[cursor])) throw new Error("Repeated Storage prefix. Check pagination and pause writes.");
      visited.add(folders[cursor]);
      const prefix = folders[cursor];
      for (let offset = 0; ; offset += pageSize) {
        const page = await (await request(`/object/list/${encodeURIComponent(bucket.id)}`, {
          prefix, limit: pageSize, offset, sortBy: { column: "name", order: "asc" },
        })).json();
        if (!Array.isArray(page)) throw new Error("Unexpected Storage object response.");
        for (const object of page) {
          if (typeof object.name !== "string" || !object.name || object.name.includes("/") || [".", ".."].includes(object.name)) {
            throw new Error("Unexpected Storage object name.");
          }
          const key = prefix + object.name;
          if (object.id == null && object.metadata == null) {
            folders.push(`${key}/`);
            continue;
          }
          // Opaque local filenames avoid traversal, Windows reserved names,
          // invalid characters, path length limits, and case collisions.
          const id = createHash("sha256").update(`${bucket.id}\0${key}`).digest("hex");
          const relative = `storage/objects/${id}.bin`;
          const destination = join(directory, ...relative.split("/"));
          const response = await request(`/object/${encodeURIComponent(bucket.id)}/${key.split("/").map(encodeURIComponent).join("/")}`);
          const hash = createHash("sha256");
          let bytes = 0;
          await pipeline(Readable.fromWeb(response.body), new Transform({
            transform(chunk, encoding, callback) {
              bytes += chunk.length;
              hash.update(chunk);
              callback(null, chunk);
            },
          }), createWriteStream(destination, { flags: "wx", mode: 0o600 }));
          if (object.metadata?.size != null && Number(object.metadata.size) !== bytes) {
            throw new Error("Storage file size changed during backup. Retry when writes are paused.");
          }
          await appendFile(index, `${JSON.stringify({ bucket: bucket.id, key, file: relative, bytes, sha256: hash.digest("hex"), metadata: object })}\n`);
          count++;
        }
        if (page.length < pageSize) break;
      }
    }
    console.log("Finished a Storage bucket (" + count + " files so far).");
  }
  return { buckets: buckets.length, objects: count };
}

export async function runBackup(config) {
  const versions = {};
  for (const tool of ["pg_dump", "pg_dumpall", "pg_restore"]) versions[tool] = await runTool(tool, ["--version"], config);
  await mkdir(config.output, { recursive: true, mode: 0o700 });
  config.outside(await realpath(config.projectDir), await realpath(config.output));
  const name = `${config.label}-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
  const pending = join(config.output, `${name}.partial`);
  const finished = join(config.output, name);
  await mkdir(pending, { mode: 0o700 });
  const startedAt = new Date().toISOString();
  try {
    console.log(`Backing up database ${config.db.hostname}:${config.db.port || "5432"}.`);
    const archive = join(pending, "database.dump");
    await runTool("pg_dump", ["--dbname", config.db.href, "--no-password", "--format=custom", "--file", archive, "--lock-wait-timeout=30s"], config);
    await runTool("pg_dumpall", ["--dbname", config.db.href, "--no-password", "--roles-only", "--no-role-passwords", "--file", join(pending, "roles.sql")], config);
    await runTool("pg_restore", ["--list", archive], config, { outputFile: join(pending, "database.list") });
    // Read/decompress the entire archive without connecting to any database.
    await runTool("pg_restore", ["--file", process.platform === "win32" ? "NUL" : "/dev/null", archive], config);
    const storage = config.skipStorage ? { status: "skipped" } : { status: "complete", ...await backupStorage(config, pending) };
    const files = ["database.dump", "roles.sql", "database.list"];
    if (!config.skipStorage) files.push("storage/buckets.json", "storage/objects.ndjson");
    const checksums = {};
    for (const file of files) checksums[file] = { bytes: (await stat(join(pending, file))).size, sha256: await hashFile(join(pending, file)) };
    await writeJson(join(pending, "manifest.json"), {
      formatVersion: 1, status: "complete", startedAt, completedAt: new Date().toISOString(),
      source: { host: config.db.hostname, port: config.db.port || "5432", user: decodeURIComponent(config.db.username), database: decodeURIComponent(config.db.pathname.slice(1)), api: config.skipStorage ? undefined : config.api.origin },
      tools: versions, storage, files: checksums,
      scope: "Full logical database archive, roles without login passwords, and standard Storage objects unless explicitly skipped. Storage and roles are not in the database snapshot; pause writes for cross-service consistency. Project settings, external encryption keys and Edge Functions are not included.",
    });
    await rename(pending, finished);
    console.log(`Backup complete: ${finished}`);
    return finished;
  } catch (error) {
    throw new Error(`Backup failed; incomplete files retained at ${pending}.\n${redact(error.message, config)}`);
  }
}

export async function main(args = process.argv.slice(2)) {
  let values;
  try {
    ({ values } = parseArgs({ args: args[0] === "--" ? args.slice(1) : args, options: {
      "project-dir": { type: "string" }, "env-file": { type: "string", multiple: true },
      output: { type: "string" }, "skip-storage": { type: "boolean" }, "dry-run": { type: "boolean" },
      project: { type: "string" }, help: { type: "boolean", short: "h" },
    } }));
  } catch { throw new Error(HELP); }
  if (values.help) { console.log(HELP); return; }
  const projectDir = resolve(values["project-dir"] ?? process.cwd());
  const env = await loadEnvironment(projectDir, values["env-file"]);
  if (values.project === "local" && !env.CHOIRSPACE_SETUP_DATABASE_URL) {
    try {
      const { readLocalSupabaseStatus } = await import("./lib/local-supabase.mjs");
      const status = readLocalSupabaseStatus(projectDir);
      if (status.API_URL !== env.NEXT_PUBLIC_SUPABASE_URL || status.SERVICE_ROLE_KEY !== env.SUPABASE_SERVICE_ROLE_KEY) {
        throw new Error();
      }
      env.CHOIRSPACE_SETUP_DATABASE_URL = status.DB_URL;
    } catch { throw new Error("Cannot match .env.local with local Supabase. Run pnpm db:start and check the target."); }
  }
  const config = resolveConfig(env, { project: values.project, projectDir, output: values.output, skipStorage: values["skip-storage"] });
  if (values["dry-run"]) {
    console.log(JSON.stringify({ databaseHost: config.db.hostname, databasePort: config.db.port || "5432", storage: config.skipStorage ? "skipped" : config.api.origin, output: config.output }, null, 2));
    return;
  }
  await runBackup(config);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Restrict newly created files on Unix; Windows uses the parent directory ACL.
  process.umask(0o077);
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
