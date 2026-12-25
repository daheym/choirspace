import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Static checks examine individual definitions, so an unrelated grant, policy or
// helper elsewhere in the initial migration cannot satisfy an assertion.
export const baseline = readFileSync(new URL(
  "../../supabase/migrations/20261223084618_choirspace.sql", import.meta.url,
), "utf8").replaceAll("\r\n", "\n");

// Installation and selective recovery must agree on the application tables.
// Include additions from subsequent migrations here, without editing the baseline.
export const applicationTables = [
  ...Array.from(baseline.matchAll(/^CREATE TABLE ((?:public|private)\.\w+) \(/gmu), match => match[1]),
  "public.practice_assignment_completions",
];

export function functionSql(name) {
  const marker = "CREATE FUNCTION " + name + "(";
  const start = baseline.indexOf(marker);
  assert.ok(start >= 0, "Missing " + name);
  const end = baseline.indexOf("\nALTER FUNCTION ", start);
  assert.ok(end > start, "Missing owner for " + name);
  return baseline.slice(start, end);
}

export function securedHelper(name) {
  const sql = functionSql("private." + name);
  assert.match(sql, /SECURITY DEFINER\s+SET search_path TO ''/u);
  const owner = baseline.split("\n").find(line => line.startsWith("ALTER FUNCTION private." + name + "("));
  assert.match(owner ?? "", / OWNER TO phase3_authorization_owner;/u);
  return sql;
}

export function policySql(name, table) {
  const start = baseline.indexOf('CREATE POLICY "' + name + '" ON ' + table + " ");
  assert.ok(start >= 0, "Missing " + name);
  return baseline.slice(start, baseline.indexOf(";", start) + 1);
}

export function tableSql(name) {
  const start = baseline.indexOf("CREATE TABLE " + name + " (");
  assert.ok(start >= 0, "Missing " + name);
  return baseline.slice(start, baseline.indexOf("\n);", start) + 3);
}
