import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const container = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_choirspace-local";
assert.match(
  container,
  /^supabase_db_[A-Za-z0-9_.-]+$/u,
  "Refusing an unexpected database container name",
);

const allowlistPath = path.join(root, "supabase", "tests", "db_advisor_allowlist.json");
const allowlist = JSON.parse(readFileSync(allowlistPath, "utf8"));
assert.deepEqual(
  Object.keys(allowlist),
  ["authenticatedSecurityDefinerFunctions"],
  "Database advisor allowlist has unexpected sections",
);
const expectedAuthenticatedSecurityDefiners =
  allowlist.authenticatedSecurityDefinerFunctions;
assert.ok(
  Array.isArray(expectedAuthenticatedSecurityDefiners) &&
    expectedAuthenticatedSecurityDefiners.length > 0,
  "Authenticated SECURITY DEFINER allowlist is empty",
);
assert.equal(
  new Set(expectedAuthenticatedSecurityDefiners).size,
  expectedAuthenticatedSecurityDefiners.length,
  "Authenticated SECURITY DEFINER allowlist contains duplicates",
);
assert.deepEqual(
  expectedAuthenticatedSecurityDefiners,
  [...expectedAuthenticatedSecurityDefiners].sort(),
  "Authenticated SECURITY DEFINER allowlist must stay sorted",
);

const foreignKeyCheck = checked(process.execPath, [
  path.join(root, "scripts", "foreign-key-index-check.mjs"),
]);
console.log(foreignKeyCheck);
console.log("DB_ADVISOR|PASS|unindexed_foreign_key_allowlist");

const securityDefinersWithoutEmptySearchPath = readFunctionSignatures(`
  function_row.prosecdef
  and not coalesce(function_row.proconfig, '{}'::text[])
    @> array['search_path=""']::text[]
`);
assert.deepEqual(
  securityDefinersWithoutEmptySearchPath,
  [],
  "SECURITY DEFINER functions without an empty search_path",
);
console.log("DB_ADVISOR|PASS|security_definer_empty_search_path");

const publicExecutableFunctions = readFunctionSignatures(`
  pg_catalog.has_function_privilege('public', function_row.oid, 'EXECUTE')
`);
assert.deepEqual(
  publicExecutableFunctions,
  [],
  "Functions in public/private remain executable by PUBLIC",
);
console.log("DB_ADVISOR|PASS|no_public_execute");

const policyExpressions = queryJson(String.raw`
  select coalesce(
    pg_catalog.json_agg(
      pg_catalog.json_build_object(
        'relation', pg_catalog.format('%I.%I', namespace.nspname, relation.relname),
        'policy', policy.polname,
        'usingExpression', pg_catalog.pg_get_expr(policy.polqual, policy.polrelid),
        'checkExpression', pg_catalog.pg_get_expr(policy.polwithcheck, policy.polrelid)
      )
      order by namespace.nspname, relation.relname, policy.polname
    ),
    '[]'::json
  )::text
  from pg_catalog.pg_policy as policy
  join pg_catalog.pg_class as relation
    on relation.oid = policy.polrelid
  join pg_catalog.pg_namespace as namespace
    on namespace.oid = relation.relnamespace
  where namespace.nspname in ('public', 'storage');
`);
assert.deepEqual(
  findUnwrappedAuthCalls("(user_id = ( SELECT auth.uid() AS uid))"),
  [],
  "InitPlan auth-call detector rejected a wrapped call",
);
assert.deepEqual(
  findUnwrappedAuthCalls("(user_id = auth.uid())"),
  ["auth.uid()"],
  "InitPlan auth-call detector missed a direct call",
);
const unwrappedAuthCalls = [];
for (const policy of policyExpressions) {
  for (const [clause, expression] of [
    ["USING", policy.usingExpression],
    ["WITH CHECK", policy.checkExpression],
  ]) {
    if (!expression) continue;
    const calls = findUnwrappedAuthCalls(expression);
    if (calls.length > 0) {
      unwrappedAuthCalls.push({
        calls,
        clause,
        policy: policy.policy,
        relation: policy.relation,
      });
    }
  }
}
assert.deepEqual(unwrappedAuthCalls, [], "RLS policies contain non-InitPlan auth calls");
console.log("DB_ADVISOR|PASS|policy_auth_calls_initplan_wrapped");

const duplicateIndexes = queryJson(String.raw`
  with indexes as (
    select
      index_row.*,
      index_relation.relam,
      index_relation.relname as index_name,
      table_relation.relname as table_name,
      table_schema.nspname as schema_name
    from pg_catalog.pg_index as index_row
    join pg_catalog.pg_class as index_relation
      on index_relation.oid = index_row.indexrelid
    join pg_catalog.pg_class as table_relation
      on table_relation.oid = index_row.indrelid
    join pg_catalog.pg_namespace as table_schema
      on table_schema.oid = table_relation.relnamespace
    where table_schema.nspname = 'public'
      and index_row.indisvalid
      and index_row.indisready
      and index_row.indislive
      and not index_row.indisexclusion
  ), duplicates as (
    select pg_catalog.format(
      '%I.%I: %I <> %I',
      left_index.schema_name,
      left_index.table_name,
      left_index.index_name,
      right_index.index_name
    ) as finding
    from indexes as left_index
    join indexes as right_index
      on right_index.indrelid = left_index.indrelid
     and right_index.indexrelid > left_index.indexrelid
    where right_index.relam = left_index.relam
      and right_index.indkey = left_index.indkey
      and right_index.indclass = left_index.indclass
      and right_index.indcollation = left_index.indcollation
      and right_index.indoption = left_index.indoption
      and right_index.indnkeyatts = left_index.indnkeyatts
      and right_index.indnatts = left_index.indnatts
      and right_index.indnullsnotdistinct = left_index.indnullsnotdistinct
      and right_index.indpred is not distinct from left_index.indpred
      and right_index.indexprs is not distinct from left_index.indexprs
  )
  select coalesce(pg_catalog.json_agg(finding order by finding), '[]'::json)::text
  from duplicates;
`);
assert.deepEqual(duplicateIndexes, [], "Duplicate public indexes remain");
console.log("DB_ADVISOR|PASS|zero_duplicate_indexes");

const actualAuthenticatedSecurityDefiners = readFunctionSignatures(`
  function_row.prosecdef
  and pg_catalog.has_function_privilege(
    'authenticated', function_row.oid, 'EXECUTE'
  )
`);
assert.deepEqual(
  actualAuthenticatedSecurityDefiners,
  expectedAuthenticatedSecurityDefiners,
  "Authenticated-executable SECURITY DEFINER inventory drifted",
);
console.log(
  `DB_ADVISOR|PASS|authenticated_security_definer_inventory|count=${actualAuthenticatedSecurityDefiners.length}`,
);

function readFunctionSignatures(predicate) {
  return queryJson(`
    set search_path = '';
    select coalesce(
      pg_catalog.json_agg(signature order by signature),
      '[]'::json
    )::text
    from (
      select function_row.oid::pg_catalog.regprocedure::text as signature
      from pg_catalog.pg_proc as function_row
      join pg_catalog.pg_namespace as namespace
        on namespace.oid = function_row.pronamespace
      where namespace.nspname in ('public', 'private')
        and function_row.prokind in ('f', 'p')
        and ${predicate}
    ) as matching_functions;
  `).sort();
}

function findUnwrappedAuthCalls(expression) {
  const withoutInitPlans = expression.replace(
    /\(\s*select\s+\(?\s*auth\.[a-z_][a-z0-9_]*\s*\(\s*\)/giu,
    "( SELECT AUTH_INITPLAN()",
  );
  return [
    ...withoutInitPlans.matchAll(/\bauth\.([a-z_][a-z0-9_]*)\s*\(\s*\)/giu),
  ].map((match) => `auth.${match[1].toLowerCase()}()`);
}

function queryJson(sql) {
  return JSON.parse(query(sql));
}

function query(sql) {
  return checked("docker", [
    "exec", "-i", container, "psql", "-X", "-q", "-At",
    "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres",
  ], { input: sql });
}

function checked(command, args, { input } = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    input,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  assert.equal(
    result.status,
    0,
    (result.stderr || result.stdout || `${path.basename(command)} failed`).trim(),
  );
  return result.stdout.trim();
}
