#!/usr/bin/env node
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { hashFile } from "./backup-supabase.mjs";

export class ArchiveError extends Error {}

function requireValue(ok, message) {
  if (!ok) throw new ArchiveError(message);
}

const hex = /^[a-f0-9]{64}$/u;
const objectHash = (bucket, key) =>
  createHash("sha256").update(`${bucket}\0${key}`).digest("hex");

async function checkedPath(root, name, directory = false) {
  const full = join(root, name);
  const info = await lstat(full);
  requireValue((directory ? info.isDirectory() : info.isFile()) &&
    !info.isSymbolicLink() && await realpath(full) === full,
  "Expected a regular archive entry without links.");
  return full;
}

async function verifiedFile(root, name, record) {
  requireValue(Number.isSafeInteger(record?.bytes) && record.bytes >= 0 &&
    typeof record.sha256 === "string" && hex.test(record.sha256),
  "Invalid file metadata in archive.");
  const file = await checkedPath(root, name);
  requireValue((await lstat(file)).size === record.bytes &&
    await hashFile(file) === record.sha256,
  "Archive file size or SHA-256 mismatch. Recover an intact copy.");
  return file;
}

export async function* storageRecords(root) {
  const input = createReadStream(join(root, "storage/objects.ndjson"), { encoding: "utf8" });
  try {
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      const row = JSON.parse(line);
      requireValue(typeof row.bucket === "string" && typeof row.key === "string" &&
        row.key.split("/").every((part) => part && part !== "." && part !== ".." &&
          !/[\\\u0000-\u001f\u007f]/u.test(part)) &&
        row.file === `storage/objects/${objectHash(row.bucket, row.key)}.bin`,
      "Unsafe or inconsistent object reference.");
      yield row;
    }
  } finally {
    input.destroy();
  }
}

export async function verifyArchive(archive, { digest, allowDatabaseOnly = false } = {}) {
  requireValue(typeof archive === "string" && isAbsolute(archive), "Use --archive with an absolute backup directory.");
  const root = await realpath(archive);
  requireValue(!root.endsWith(".partial") && !(await lstat(archive)).isSymbolicLink(),
    "Incomplete archives and directory links are refused.");
  const file = await checkedPath(root, "manifest.json");
  const actual = await hashFile(file);
  if (digest !== undefined) requireValue(hex.test(digest) && digest === actual,
    "The manifest does not match your trusted SHA-256 record.");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  const storage = manifest?.storage;
  const full = storage?.status === "complete";
  requireValue(manifest?.formatVersion === 1 && manifest.status === "complete" &&
    (full || (allowDatabaseOnly && storage?.status === "skipped")),
  "A complete backup with Storage is required. Only use --allow-database-only for a deliberate database-only backup.");
  const files = ["database.dump", "database.list", "roles.sql"];
  if (full) files.push("storage/buckets.json", "storage/objects.ndjson");
  requireValue(Object.keys(manifest.files).length === files.length, "Unexpected archive inventory.");
  for (const name of files) await verifiedFile(root, name, manifest.files[name]);

  let bytes = 0;
  let buckets = [];
  if (full) {
    await checkedPath(root, "storage", true);
    const objects = await checkedPath(root, "storage/objects", true);
    buckets = JSON.parse(await readFile(join(root, "storage/buckets.json"), "utf8"));
    requireValue(Array.isArray(buckets) && buckets.length === storage.buckets, "Bucket count mismatch.");
    const ids = new Set(buckets.map((bucket) => bucket.id));
    requireValue(ids.size === buckets.length && [...ids].every((id) =>
      typeof id === "string" && id && !/[\\/\u0000-\u001f]/u.test(id) && id !== "." && id !== ".."),
    "Invalid bucket inventory.");
    const seen = new Set();
    for await (const row of storageRecords(root)) {
      requireValue(ids.has(row.bucket) && !seen.has(row.file), "Duplicate object or unknown bucket.");
      await verifiedFile(root, row.file, row);
      bytes += row.bytes;
      seen.add(row.file);
    }
    requireValue(seen.size === storage.objects && (await readdir(objects)).length === seen.size,
      "Storage object count mismatch.");
  }
  return { root, manifest, digest: actual, bytes, buckets };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const { values } = parseArgs({ args: args[0] === "--" ? args.slice(1) : args, options: {
      archive: { type: "string" }, "manifest-sha256": { type: "string" },
      "allow-database-only": { type: "boolean" },
    } });
    const result = await verifyArchive(values.archive, {
      digest: values["manifest-sha256"], allowDatabaseOnly: values["allow-database-only"],
    });
    const storage = result.manifest.storage;
    console.log("File integrity verified. Storage:", storage.status, "Objects:", storage.objects ?? 0,
      "Bytes:", result.bytes, "\nManifest SHA-256:", result.digest);
    console.log("Store the manifest digest separately. Verify a restore before relying on this archive.");
  } catch (error) {
    console.error(error instanceof ArchiveError ? error.message :
      "Cannot verify backup. Check --archive, permissions and archive contents.");
    process.exitCode = 1;
  }
}
