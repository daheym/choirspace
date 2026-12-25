#!/usr/bin/env node
// Restore bytes only. No upsert, removal, SQL writes or bucket creation.
// Target an isolated recovery installation with matching app schema.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { installation } from "./lib/configuration.mjs";
import { operatorDatabase, verifyInstall, SetupError } from "./lib/operator-database.mjs";
import { ArchiveError, storageRecords, verifyArchive } from "./backup-check.mjs";
import { loopback } from "../lib/supabase/project-target.mjs";

const required = new Map([
  ["choir-files", false], ["concert-recordings", false], ["organization-branding", true],
]);
const usage = "Use --archive ABSOLUTE_DIR --manifest-sha256 DIGEST --source REF_OR_LOCAL --project TARGET_REF_OR_LOCAL. Review docs/operations/BACKUP_RESTORE.md.";
const stop = (reason) => { throw new ArchiveError(reason); };

export function checkTargets({ source, project, original, target, expected }) {
  const prior = typeof original === "string" && URL.parse(original);
  if (!prior || !source || !project || expected !== project || target === original ||
      prior.origin !== original || !["http:", "https:"].includes(prior.protocol)) stop(usage);
  if (source === "local") {
    if (!loopback(prior.hostname) || !prior.port ||
        (project === "local" && new URL(target).port === prior.port)) stop("The source was not a local backup.");
  } else if (!/^[a-z0-9]{20}$/u.test(source) || original !== "https://" + source + ".supabase.co" ||
      project === source) stop("Check the original project and choose a different recovery target.");
  const url = new URL(target);
  if (project === "local" ? !loopback(url.hostname) || !url.port :
    !/^[a-z0-9]{20}$/u.test(project) || target !== "https://" + project + ".supabase.co") stop(usage);
}

function headers(key) {
  return key.startsWith("sb_secret_") ? { apikey: key } : { apikey: key, Authorization: "Bearer " + key };
}

async function objectRequest(url, options) {
  const result = await fetch(url, { ...options, signal: AbortSignal.timeout(300000), redirect: "error" });
  if (!result.ok) {
    await result.body?.cancel();
    stop("Storage returned HTTP " + result.status + ". No overwrite attempted. Check the target before resuming.");
  }
  return result;
}

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function matches(url, key, record) {
  const response = await objectRequest(url, { headers: headers(key) });
  const digest = createHash("sha256");
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > record.bytes) stop("Destination size mismatch. No replacement is allowed.");
    digest.update(chunk);
  }
  if (size !== record.bytes || digest.digest("hex") !== record.sha256) {
    stop("Destination content mismatch. Review the isolated copy. No replacement is allowed.");
  }
}

export async function restoreObjects({ archive, sql, url, key, resume, apply }) {
  if (archive.buckets.length !== required.size || archive.buckets.some(
    (bucket) => !required.has(bucket.id) || required.get(bucket.id) !== bucket.public,
  )) stop("Expected the three Choirspace buckets with original visibility. Review other buckets separately.");
  const targetBuckets = await sql`select id, public, allowed_mime_types, file_size_limit from storage.buckets`;
  if (targetBuckets.length !== required.size || targetBuckets.some(
    (bucket) => !required.has(bucket.id) || required.get(bucket.id) !== bucket.public,
  )) stop("Check target bucket identity and visibility before restoring files.");
  const existing = await sql`select bucket_id, name from storage.objects`;
  if (existing.length && !resume) stop("Storage is not empty. Check the recovery target. Use --resume only after an interrupted import.");
  const keys = new Set(existing.map((row) => row.bucket_id + "/" + row.name));
  const jobs = [];
  let checked = 0;
  // Validate ALL existing objects and paths before writing the first byte.
  for await (const record of storageRecords(archive.root)) {
    const bucket = targetBuckets.find((row) => row.id === record.bucket);
    const mime = record.metadata?.metadata?.mimetype;
    if (!bucket || !bucket.allowed_mime_types?.includes(mime) ||
        record.bytes > Number(bucket.file_size_limit) || record.bytes > 104857600) {
      stop("Object exceeds the target limit or has a missing or unsupported media type.");
    }
    const identity = record.bucket + "/" + record.key;
    const endpoint = url + "/storage/v1/object/" + identity.split("/").map(encodeURIComponent).join("/");
    if (keys.delete(identity)) {
      await matches(endpoint, key, record);
      checked++;
    } else jobs.push({ record, endpoint, mime });
  }
  if (keys.size || checked + jobs.length !== archive.manifest.storage.objects) {
    stop("Unexpected destination objects or incomplete archive inventory.");
  }
  console.log("Matching existing objects:", checked, "New objects:", jobs.length);
  if (!apply) {
    console.log("Dry run. No files written. Use --apply-to-new-project on the verified recovery installation.");
    return;
  }
  let uploaded = 0;
  for (const { record, endpoint, mime } of jobs) {
    const bytes = await readFile(join(archive.root, record.file));
    if (bytes.length !== record.bytes || sha(bytes) !== record.sha256) stop("Archive changed during restore.");
    const result = await objectRequest(endpoint, {
      method: "POST", headers: { ...headers(key), "Content-Type": mime, "x-upsert": "false" }, body: bytes,
    });
    await result.body?.cancel();
    await matches(endpoint, key, record);
    uploaded++;
  }
  console.log("Uploaded and read back:", uploaded, "Already verified:", checked);
}

async function run() {
  const args = process.argv.slice(2);
  let flags;
  try {
    flags = parseArgs({ args: args[0] === "--" ? args.slice(1) : args, options: {
      archive: { type: "string" }, "manifest-sha256": { type: "string" },
      source: { type: "string" }, project: { type: "string" },
      "apply-to-new-project": { type: "boolean" }, resume: { type: "boolean" },
    } }).values;
  } catch { stop(usage); }
  if (!flags["manifest-sha256"] || !flags.project || !flags.source || process.env.VERCEL) stop(usage);
  const archive = await verifyArchive(flags.archive, { digest: flags["manifest-sha256"] });
  const config = installation();
  checkTargets({ source: flags.source, project: flags.project, original: archive.manifest.source?.api,
    target: config.url, expected: process.env.EXPECTED_SUPABASE_PROJECT_REF });
  const sql = operatorDatabase(config);
  try {
    await verifyInstall(sql);
    console.log("Recovery target:", config.url);
    await restoreObjects({ archive, sql, url: config.url, key: process.env.SUPABASE_SERVICE_ROLE_KEY,
      resume: flags.resume, apply: flags["apply-to-new-project"] });
  } finally { await sql.end({ timeout: 2 }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error instanceof ArchiveError || error instanceof SetupError ? error.message :
      "Cannot complete Storage recovery. Check configuration, archive integrity, target and service limits before retrying.");
    process.exitCode = 1;
  });
}
