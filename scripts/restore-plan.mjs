#!/usr/bin/env node
// Offline recovery aid for the exact v1 schema. This command never invokes
// pg_restore, opens a connection, executes SQL or edits a backup.
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ArchiveError, verifyArchive } from "./backup-check.mjs";
import { applicationTables } from "./lib/schema-contract.mjs";

const project = resolve(import.meta.dirname, "..");
const usage = "Use --archive ABSOLUTE_DIR --manifest-sha256 DIGEST --output ABSOLUTE_FILE.list. Read docs/operations/BACKUP_RESTORE.md first.";

// Review this allowlist on every schema change. Preserve pg_restore's order.
// Auth uses email/password only. Never copy sessions or provider-owned DDL.
const expected = new Set([
  ...applicationTables.map(name => "TABLE DATA " + name.replace(".", " ")),
  "TABLE DATA auth users",
  "TABLE DATA auth identities",
  "SEQUENCE SET private storage_janitor_events_id_seq",
]);
const mismatch = "Database inventory does not match the v1 application schema. Have an operator review the archive and version.";

export function recoveryPlan(list) {
  const remaining = new Set(expected);
  if (applicationTables.length !== 60 || remaining.size !== 63) throw new ArchiveError(mismatch);
  const selected = [];
  const ids = new Set();
  for (const line of list.split(/\r?\n/u)) {
    const id = /^(\d+);/u.exec(line)?.[1];
    if (!id) continue;
    if (ids.has(id)) throw new ArchiveError(mismatch);
    ids.add(id);
    const item = /^\d+; \d+ \d+ ((?:TABLE DATA|SEQUENCE SET) (?:public|private|auth) [a-z0-9_]+) [a-z0-9_]+$/u.exec(line)?.[1];
    if (item && expected.has(item)) {
      if (!remaining.delete(item)) throw new ArchiveError(mismatch);
      selected.push(line);
    } else if (/^\d+; \d+ \d+ (?:TABLE DATA|SEQUENCE SET) (?:public|private) /u.test(line)) {
      throw new ArchiveError(mismatch);
    }
  }
  if (remaining.size !== 0) throw new ArchiveError(mismatch);
  return selected.join("\n") + "\n";
}

export async function savePlan({ root, output }) {
  if (!output || !isAbsolute(output) || !/^[a-zA-Z0-9._-]+\.list$/u.test(basename(output))) {
    throw new ArchiveError(usage);
  }
  const destination = join(await realpath(dirname(output)), basename(output));
  for (const top of [await realpath(project), await realpath(root)]) {
    const path = relative(top, destination);
    if (!isAbsolute(path) && !path.startsWith(".." + sep)) {
      throw new ArchiveError("Keep the recovery plan outside the checkout and archive.");
    }
  }
  const plan = recoveryPlan(await readFile(join(root, "database.list"), "utf8"));
  await writeFile(destination, plan, { mode: 0o600, flag: "wx" });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const { values } = parseArgs({ args: args[0] === "--" ? args.slice(1) : args, options: {
      archive: { type: "string" }, "manifest-sha256": { type: "string" }, output: { type: "string" },
    } });
    if (!values["manifest-sha256"]) throw new ArchiveError(usage);
    const { root } = await verifyArchive(values.archive, { digest: values["manifest-sha256"] });
    await savePlan({ root, output: values.output });
    console.log("Created a review list for 60 application tables, 2 Auth tables and 1 sequence. No SQL run. Verify the migration versions, Auth schema and restore procedure separately.");
  } catch (error) {
    console.error(error instanceof ArchiveError ? error.message :
      "Cannot create a recovery list. Check the archive and choose a new file in an existing private directory.");
    process.exitCode = 1;
  }
}
