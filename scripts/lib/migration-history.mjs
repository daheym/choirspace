import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { migrationFiles, root } from "./disposable-database.mjs";

const canonical = text => text.replaceAll("\r\n", "\n");
export const sha256 = text => createHash("sha256").update(text).digest("hex");

export function assertMigrationPrefix(files, covered, readSql = (filename) => readFileSync(path.join(root, "supabase/migrations", filename), "utf8")) {
  assert.ok(Array.isArray(covered) && covered.length > 0, "Missing covered migration inventory");
  for (const entry of covered) {
    assert.equal(entry.version, entry.filename.split("_", 1)[0], "Covered migration version/name mismatch");
    assert.match(entry.sha256, /^[a-f0-9]{64}$/u);
  }
  const versions = files.map((file) => {
    assert.match(file, /^20\d{12}_[a-z0-9_]+\.sql$/u, `Invalid migration: ${file}`);
    return file.split("_", 1)[0];
  });
  assert.equal(new Set(versions).size, versions.length, "Duplicate migration version");
  const tip = covered.at(-1).version;
  assert.deepEqual(files.filter((file) => file.split("_", 1)[0] <= tip), covered.map((entry) => entry.filename), "Applied migration prefix was renamed, removed or backdated");
  for (const entry of covered) {
    assert.equal(sha256(canonical(readSql(entry.filename))), entry.sha256, `Applied migration changed: ${entry.filename}`);
  }
  return files.filter((file) => file.split("_", 1)[0] > tip);
}


export function verifyHistory() {
  const inventory = JSON.parse(readFileSync(path.join(root, "supabase/tests/released-migrations.json"), "utf8"));
  return assertMigrationPrefix(migrationFiles(), inventory);
}
