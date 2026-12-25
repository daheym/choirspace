import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

import path from "node:path";
import { disposableDatabase } from "./lib/disposable-target.mjs";

const workdir = process.env.OFFLINE_MEDIA_SUPABASE_WORKDIR
  ? disposableDatabase().workdir : process.cwd();
const generated = spawnSync(process.execPath, [
  path.resolve("node_modules/supabase/dist/supabase.js"),
  "gen", "types", "--local", "--schema", "public", "--workdir", workdir,
], { cwd: process.cwd(), encoding: "utf8", windowsHide: true });
if (generated.status !== 0 || !generated.stdout) {
  throw new Error("Supabase type generation failed. Start the local project and check Docker.");
}

let output = generated.stdout;
// Package-manager notices belong to the command log, never TypeScript source.
const typeStart = output.indexOf("export type Json =");
if (typeStart < 0) throw new Error("Supabase did not return TypeScript types");
output = output.slice(typeStart);

for (const [functionName, fields] of Object.entries({
  update_organization_metadata: ["organization_short_name"],
  save_calendar_retention_policy: ["target_admin_delete_before"],
  request_account_deletion: ["blocking_reason"],
  current_account_deletion_state: ["requested_at", "status"],
  read_calendar_subscription_feed: [
    "description",
    "ends_at",
    "ensemble_name",
    "event_id",
    "event_kind",
    "is_cancelled",
    "location",
    "organization_locale",
    "organization_timezone",
    "rehearsal_type",
    "starts_at",
    "title",
    "updated_at",
  ],
})) {
  output = makeFunctionFieldsNullable(output, functionName, fields);
}

output = output.replace(/(?:\r\n|\r|\n)+$/u, "") + "\n";

const outputPath = "types/database.generated.ts";
if (process.argv.includes("--check")) {
  const checkedIn = readFileSync(outputPath, "utf8").replace(/\r\n?/gu, "\n");
  if (checkedIn !== output) {
    throw new Error(
      "Generated database types are stale. Run `pnpm generate:database-types` against the full local migration tip.",
    );
  }
  console.log("GENERATED_DATABASE_TYPES_DRIFT=0");
} else {
  writeFileSync(outputPath, output, "utf8");
}

function makeFunctionFieldsNullable(source, functionName, fields) {
  const marker = `      ${functionName}: {`;
  const start = source.indexOf(marker);
  if (start < 0) {
    throw new Error(`Generated function type is missing: ${functionName}`);
  }

  const nextFunction = source
    .slice(start + marker.length)
    .search(/\n      [a-zA-Z0-9_]+: \{/);
  const end = nextFunction < 0
    ? source.length
    : start + marker.length + nextFunction;
  let block = source.slice(start, end);

  for (const field of fields) {
    const pattern = new RegExp(
      `(${field}: (?:boolean|number|string))(?! \\| null)`,
      "g",
    );
    if (!pattern.test(block)) {
      throw new Error(
        `Generated ${functionName}.${field} did not have the expected scalar type`,
      );
    }
    pattern.lastIndex = 0;
    block = block.replace(pattern, "$1 | null");
  }

  return source.slice(0, start) + block + source.slice(end);
}
