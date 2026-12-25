import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";

const sql = readFileSync("supabase/tests/single_choir_harness.sql", "utf8");
assert.match(sql, /\bbegin;[\s\S]+\brollback;\s*$/iu);
assert.doesNotMatch(sql, /\bcommit;/iu);
const output = runLocalPsql(sql, localDatabaseContainer());
assert.match(output, /^SINGLE_CHOIR\|PASS$/mu);
console.log("SINGLE_CHOIR|PASS|singleton_no_tenant_columns_anon_outsider_member_manager_owner_ensemble");
