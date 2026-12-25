// Release guard for global auth.users deletion.
//
// Batch A shipped organization-local removal. Batch A.5 made the historical and
// engagement model safe for a global deletion to exist: attendance is anonymized
// in place and keeps counting, engagement data is deleted organization-locally,
// and no cascade from auth.users may reach protected history. This guard exists
// so that the batch which eventually deletes a global Auth identity cannot be
// switched on while any of that is untrue.
//
// It asserts seven things:
//
//   1. the flags in lib/privileged/global-auth-deletion-gate.ts are consistent,
//      and enabling deletion while any classification is outstanding fails CI;
//   2. every auth.users foreign key in every schema is exactly represented in
//      the authoritative dependency catalog -- including constraint name,
//      delete action, and nullability. Either an unknown live FK or a stale
//      declaration fails the build;
//   3. no auth.users ON DELETE CASCADE reaches a protected historical table,
//      checked against the live catalog, against the database's own guard
//      function, and statically against every migration since Batch A.5;
//   4. every auth.users deletion *blocker* is classified too, and the
//      TypeScript list, the database's own list, and the predicate's allowlist
//      are the same list;
//   5. an approved attendance-anonymization classification is backed by the
//      shipped implementation -- the columns, the function, the one-way
//      trigger, and the ordering inside remove_organization_member -- so the
//      flag cannot be flipped ahead of the code;
//   6. Batch B's execution is off by default: the deployment gate is a
//      server-only environment variable, documented as disabled and never
//      exposed to the browser;
//   7. nothing outside the privileged worker calls the Auth Admin deletion
//      API, and the worker passes both gates before it does.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

import { localDatabaseContainer, assertLocalMigrationHistory } from "./local-database-check.mjs";
const CONTAINER = localDatabaseContainer();
assertLocalMigrationHistory(CONTAINER);
const GATE_MODULE = "lib/privileged/global-auth-deletion-gate.ts";
const CATALOG_MODULE = "lib/privileged/auth-user-dependency-catalog.ts";
// Batch A.5. Migrations from this version on are the ones that could reintroduce
// a cascade into protected history; earlier ones are already accounted for by the
// live-catalog check above.
const ATTENDANCE_ANONYMIZATION_VERSION = "20260817110000";

// Line endings are normalized so that multi-line source assertions behave the
// same on a CRLF checkout as on an LF one.
function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8")
    .replace(/\r\n/gu, "\n");
}

function psql(input) {
  return spawnSync(
    "docker",
    [
      "exec", "-i", CONTAINER, "psql", "-X", "-q",
      "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres", "-At",
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      input,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    },
  );
}

let checkCount = 0;
function check(label, fn) {
  fn();
  checkCount += 1;
}

const gate = read(GATE_MODULE);
const catalogSource = read(CATALOG_MODULE);

const dependencyPattern = /\{ schema: "([^"]+)", table: "([^"]+)", column: "([^"]+)", constraint: "([^"]+)", deleteAction: "(CASCADE|SET NULL|NO ACTION|RESTRICT)", nullable: (true|false), classification: "([A-Z_]+)", meaning: "([^"]+)" \}/gu;
const classifiedDependencies = [...catalogSource.matchAll(dependencyPattern)]
  .map(([, schema, table, column, constraint, deleteAction, nullable, classification, meaning]) => ({
    schema,
    table,
    column,
    constraint,
    deleteAction,
    nullable: nullable === "true",
    classification,
    meaning,
  }));

function flagValue(name) {
  const match = gate.match(new RegExp(`export const ${name} = (true|false);`, "u"));
  assert.ok(match, `${name} must be a literal boolean in ${GATE_MODULE}`);
  return match[1] === "true";
}

// ---------------------------------------------------------------------------
// 1. The gate itself.
// ---------------------------------------------------------------------------

const attendanceApproved = flagValue("ATTENDANCE_ANONYMIZATION_APPROVED");
const deletionEnabled = flagValue("GLOBAL_AUTH_DELETION_CAPABILITY_RELEASED");

check("global Auth deletion is not released ahead of its retention decisions", () => {
  assert.equal(
    deletionEnabled && !attendanceApproved,
    false,
    "GLOBAL_AUTH_DELETION_CAPABILITY_RELEASED must stay false until attendance "
      + "deletion/anonymization has an approved implementation",
  );

  const unapprovedCascade = /deletionApproved: false/u.test(gate);
  const unapprovedAnonymization = /anonymizationApproved: false/u.test(gate);
  const unsupportedDependency = /classification: "UNSUPPORTED_BLOCKER"/u.test(
    catalogSource.replace(
      /"UNSUPPORTED_BLOCKER",/u,
      "",
    ),
  );
  assert.equal(
    deletionEnabled
      && (unapprovedCascade || unapprovedAnonymization || unsupportedDependency),
    false,
    "an auth.users-dependent table is still unclassified while the capability is released",
  );

  // The release gate must not be named like the runtime execution gate. A
  // constant called *_ENABLED sitting next to the environment variable
  // GLOBAL_AUTH_IDENTITY_DELETION_ENABLED reads as "deletion is on" when it
  // means only "the code exists".
  assert.doesNotMatch(
    gate,
    /export const GLOBAL_AUTH_DELETION_ENABLED/u,
    "the release gate must not be named like the runtime execution gate",
  );
});

check("the gate throws rather than returning a value that can be ignored", () => {
  assert.match(gate, /export function assertGlobalAuthDeletionAllowed\(\): void/u);
  assert.match(gate, /throw new GlobalAuthDeletionDisabledError\(/u);
  assert.doesNotMatch(
    gate,
    /export function isGlobalAuthDeletionAllowed/u,
    "a boolean gate can be ignored by not reading it",
  );
});

// ---------------------------------------------------------------------------
// 2. Every auth.users dependency is classified.
// ---------------------------------------------------------------------------

const dependencies = psql(`select
  schema.nspname || '|' || target.relname || '|' || column_row.attname || '|'
    || constraint_row.conname || '|'
    || case constraint_row.confdeltype
      when 'c' then 'CASCADE'
      when 'n' then 'SET NULL'
      when 'r' then 'RESTRICT'
      when 'a' then 'NO ACTION'
      else constraint_row.confdeltype::text
    end || '|'
    || (not column_row.attnotnull)::text
from pg_catalog.pg_constraint as constraint_row
join pg_catalog.pg_class as target on target.oid = constraint_row.conrelid
join pg_catalog.pg_namespace as schema on schema.oid = target.relnamespace
join pg_catalog.pg_attribute as column_row
  on column_row.attrelid = target.oid
 and column_row.attnum = constraint_row.conkey[1]
where constraint_row.contype = 'f'
  and constraint_row.confrelid = 'auth.users'::regclass
order by schema.nspname, target.relname, column_row.attname,
  constraint_row.conname;`);

assert.equal(
  dependencies.status,
  0,
  (dependencies.stderr || dependencies.stdout || "dependency query failed").trim(),
);

const liveDependencies = dependencies.stdout
  .trim()
  .split(/\r?\n/u)
  .filter(Boolean)
  .map((line) => {
    const [schema, table, column, constraint, deleteAction, nullable] = line.split("|");
    return {
      schema,
      table,
      column,
      constraint,
      deleteAction,
      nullable: nullable === "true",
    };
  });

const structuralProjection = (dependency) => ({
  schema: dependency.schema,
  table: dependency.table,
  column: dependency.column,
  constraint: dependency.constraint,
  deleteAction: dependency.deleteAction,
  nullable: dependency.nullable,
});

function assertDependencyCatalogMatches(live, classified) {
  assert.deepEqual(
    live.map(structuralProjection),
    classified.map(structuralProjection),
    "the auth.users FK catalog changed; every new, removed, or altered dependency must be consciously classified",
  );
}

check("the authoritative catalog parses every classified auth.users dependency", () => {
  assert.equal(
    classifiedDependencies.length,
    30,
    `${CATALOG_MODULE} must include the personal annotation layer ownership dependency`,
  );
  assert.equal(
    new Set(classifiedDependencies.map((dependency) =>
      `${dependency.schema}.${dependency.table}.${dependency.column}.${dependency.constraint}`)).size,
    classifiedDependencies.length,
    "the dependency catalog contains duplicate entries",
  );
});

check("the live auth.users FK catalog exactly matches the classified catalog", () => {
  assert.ok(liveDependencies.length > 0, "no auth.users dependency was found; the query is wrong");
  assertDependencyCatalogMatches(liveDependencies, classifiedDependencies);
});

check("every dependency has an action-compatible, approved classification", () => {
  for (const dependency of classifiedDependencies) {
    assert.ok(dependency.meaning.length > 0, `${dependency.constraint} needs a business meaning`);
    assert.notEqual(
      dependency.classification,
      "UNSUPPORTED_BLOCKER",
      `${dependency.constraint} is not approved for worker release`,
    );

    if (dependency.classification === "SAFE_CASCADE") {
      assert.equal(dependency.deleteAction, "CASCADE", `${dependency.constraint} is not a cascade`);
    } else if (dependency.classification === "SAFE_SET_NULL") {
      assert.equal(dependency.deleteAction, "SET NULL", `${dependency.constraint} is not set-null`);
      assert.equal(dependency.nullable, true, `${dependency.constraint} cannot safely set null`);
    } else if (dependency.classification === "MUST_BE_ABSENT_BEFORE_DELETE") {
      assert.ok(
        ["NO ACTION", "RESTRICT"].includes(dependency.deleteAction),
        `${dependency.constraint} is not a structural blocker`,
      );
    } else if (dependency.classification === "EXPECTED_QUEUE_INTERNAL") {
      assert.deepEqual(
        [dependency.schema, dependency.table, dependency.column, dependency.deleteAction],
        ["private", "auth_identity_evaluation_queue", "user_id", "CASCADE"],
        "only the worker's internal queue may use EXPECTED_QUEUE_INTERNAL",
      );
    } else {
      assert.fail(`${dependency.constraint} has unknown classification ${dependency.classification}`);
    }
  }
});

check("a synthetic unknown auth.users FK fails the gate closed", () => {
  assert.throws(
    () => assertDependencyCatalogMatches(
      [...liveDependencies, {
        schema: "public",
        table: "synthetic_future_dependency",
        column: "user_id",
        constraint: "synthetic_future_dependency_user_id_fkey",
        deleteAction: "CASCADE",
        nullable: false,
      }],
      classifiedDependencies,
    ),
    /auth\.users FK catalog changed/u,
  );
});

check("pdf_annotations.user_id is an explicit isolated SAFE_CASCADE", () => {
  const annotation = classifiedDependencies.find((dependency) =>
    dependency.schema === "public"
      && dependency.table === "pdf_annotations"
      && dependency.column === "user_id");
  assert.ok(annotation, "pdf_annotations.user_id is not classified");
  assert.equal(annotation.constraint, "pdf_annotations_user_id_fkey");
  assert.equal(annotation.deleteAction, "CASCADE");
  assert.equal(annotation.nullable, true);
  const personalLayer = classifiedDependencies.find((dependency) => dependency.table === "pdf_annotation_layers" && dependency.column === "owner_user_id");
  assert.ok(personalLayer);
  assert.equal(personalLayer.deleteAction, "CASCADE");
  assert.equal(personalLayer.nullable, true);
  assert.equal(personalLayer.classification, "SAFE_CASCADE");
  assert.equal(annotation.classification, "SAFE_CASCADE");
});

check("the installation includes the read-only queue summary", () => {
  const result = psql("select provolatile,prosecdef from pg_proc where oid='public.get_auth_identity_deletion_dry_run_summary()'::regprocedure;");
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), "s|t");
});

check("attendance still detaches rather than disappearing, and keeps its rehearsal", () => {
  const attendance = psql(`select
    (select confdeltype from pg_catalog.pg_constraint
      where conname = 'rehearsal_attendance_user_id_fkey')::text
    || '|' ||
    (select count(*)::text from pg_catalog.pg_constraint
      where conrelid = 'public.rehearsal_attendance'::regclass
        and confrelid = 'public.rehearsals'::regclass
        and contype = 'f' and convalidated);`);
  assert.equal(attendance.status, 0, (attendance.stderr || attendance.stdout).trim());
  const [deleteAction, hasRehearsal] = attendance.stdout.trim().split("|");

  // If either of these ever changes, the note in the gate module is stale and
  // the classification has to be redone before it can stay approved.
  assert.equal(
    deleteAction,
    "n",
    "rehearsal_attendance.user_id changed its delete action; reclassify it",
  );
  assert.equal(
    hasRehearsal,
    "1",
    "rehearsal_attendance lost its rehearsal foreign key; reclassify it",
  );
});

// ---------------------------------------------------------------------------
// 2b. No auth.users cascade reaches protected historical data.
// ---------------------------------------------------------------------------
//
// Protected historical tables hold an organization's records, not a person's. A
// cascade into any of them would erase one organization's evidence as a side
// effect of deleting a person, in every organization at once. This is checked
// three ways, because a single check is one refactor away from being silently
// wrong: against the live catalog, against the database's own guard function,
// and statically against the migrations.

const protectedTables = [
  ...gate.matchAll(/^\s{2}"(public\.[a-z_]+)",$/gmu),
]
  .map(([, table]) => table)
  .filter((table, index, all) => all.indexOf(table) === index);

check("the gate module declares the protected historical tables", () => {
  assert.match(gate, /export const PROTECTED_HISTORICAL_TABLES = \[/u);
  for (const table of [
    "public.rehearsal_attendance",
    "public.organization_audit_events",
    "public.measure_time_maps",
  ]) {
    assert.ok(
      protectedTables.includes(table),
      `${table} must be listed in PROTECTED_HISTORICAL_TABLES`,
    );
  }
});

check("no auth.users cascade exists on a protected historical table", () => {
  const offenders = liveDependencies
    .filter(({ schema, table, deleteAction }) =>
      deleteAction === "CASCADE" && protectedTables.includes(`${schema}.${table}`))
    .map(({ schema, table, column }) => `${schema}.${table}.${column}`);
  assert.deepEqual(
    offenders,
    [],
    "an ON DELETE CASCADE from auth.users was added to protected historical data",
  );
});

check("the database's own protected-history guard agrees and returns nothing", () => {
  const guard = psql(`select
    coalesce((select count(*)::text from pg_catalog.pg_proc as function
      join pg_catalog.pg_namespace as schema on schema.oid = function.pronamespace
      where schema.nspname = 'private'
        and function.proname = 'protected_historical_auth_dependencies'), '0')
    || '|' ||
    (select count(*)::text from private.protected_historical_auth_dependencies());`);
  assert.equal(guard.status, 0, (guard.stderr || guard.stdout).trim());
  const [guardExists, guardRows] = guard.stdout.trim().split("|");
  assert.equal(
    guardExists,
    "1",
    "private.protected_historical_auth_dependencies() must exist as the database guard",
  );
  assert.equal(
    guardRows,
    "0",
    "the database guard reports an auth.users cascade on protected historical data",
  );

  // The database list and the TypeScript list are the same list.
  const declared = psql(`select pg_catalog.pg_get_functiondef(
    pg_catalog.to_regprocedure('private.protected_historical_auth_dependencies()')
  );`);
  assert.equal(declared.status, 0, (declared.stderr || declared.stdout).trim());
  for (const table of protectedTables) {
    assert.ok(
      declared.stdout.includes(`'${table}'`),
      `${table} is protected in the gate module but not in the database guard`,
    );
  }
});

check("no migration since Batch A.5 cascades auth.users into protected history", () => {
  const offenders = readdirSync("supabase/migrations")
    .filter((name) => name.endsWith(".sql"))
    .filter((name) => name.split("_")[0] >= ATTENDANCE_ANONYMIZATION_VERSION)
    .filter((name) => {
      const source = read(`supabase/migrations/${name}`)
        .replace(/^\s*--.*$/gmu, "")
        .toLowerCase();
      return protectedTables.some((table) => {
        const bare = table.replace("public.", "");
        // A cascade statement naming both the protected table and auth.users
        // close together is the only shape that can introduce this.
        const pattern = new RegExp(
          `${bare}[\\s\\S]{0,600}?references\\s+auth\\.users[\\s\\S]{0,120}?on\\s+delete\\s+cascade`,
          "u",
        );
        return pattern.test(source);
      });
    });
  assert.deepEqual(
    offenders,
    [],
    "a migration adds an auth.users ON DELETE CASCADE to protected historical data",
  );
});

// ---------------------------------------------------------------------------
// 2c. An approved classification is backed by the shipped implementation.
// ---------------------------------------------------------------------------
//
// The flag records a product decision, but it may only be true while the code it
// claims exists. Flipping it ahead of the implementation is the failure mode this
// guards against, and it is checked against the live catalog rather than against
// the migration text, so a later batch cannot undo the implementation and leave
// the flag standing.

check("approved attendance anonymization is backed by the shipped implementation", () => {
  if (!attendanceApproved) return;

  const implementation = psql(`select
    (select count(*)::text from pg_catalog.pg_attribute
      where attrelid = 'public.rehearsal_attendance'::regclass
        and not attisdropped
        and attname in ('membership_id', 'voice_group_label_snapshot', 'anonymized_at'))
    || '|' ||
    (case when pg_catalog.to_regprocedure(
      'private.anonymize_organization_member_attendance(uuid,uuid)') is null
      then '0' else '1' end)
    || '|' ||
    (case when pg_catalog.to_regprocedure(
      'private.delete_organization_member_activity(uuid)') is null
      then '0' else '1' end)
    || '|' ||
    (select count(*)::text from pg_catalog.pg_constraint
      where conrelid = 'public.rehearsal_attendance'::regclass
        and conname = 'rehearsal_attendance_anonymized_state_check')
    || '|' ||
    (select count(*)::text from pg_catalog.pg_trigger
      where tgrelid = 'public.organization_memberships'::regclass
        and tgname = 'organization_memberships_require_anonymized_attendance'
        and not tgisinternal)
    || '|' ||
    (select count(*)::text from pg_catalog.pg_trigger
      where tgrelid = 'public.rehearsal_attendance'::regclass
        and tgname = 'rehearsal_attendance_reject_identity_change'
        and not tgisinternal
        and tgtype = 23);`);
  assert.equal(implementation.status, 0, (implementation.stderr || implementation.stdout).trim());
  const [
    columns,
    anonymizeFunction,
    activityFunction,
    stateConstraint,
    membershipGuard,
    identityTrigger,
  ] = implementation.stdout.trim().split("|");

  assert.equal(columns, "3", "the attendance anonymization columns are missing");
  assert.equal(
    anonymizeFunction,
    "1",
    "private.anonymize_organization_member_attendance is missing",
  );
  assert.equal(
    activityFunction,
    "1",
    "private.delete_organization_member_activity is missing",
  );
  assert.equal(
    stateConstraint,
    "1",
    "an anonymized attendance row is no longer constrained to hold no identity",
  );
  assert.equal(
    membershipGuard,
    "1",
    "nothing stops a membership being deleted while identifying attendance remains",
  );
  assert.equal(
    identityTrigger,
    "1",
    "the attendance identity trigger no longer covers inserts and updates",
  );

  // Removal must run the cleanup, and run it before the membership row goes.
  const removal = psql(`select pg_catalog.pg_get_functiondef(
    pg_catalog.to_regprocedure('public.remove_organization_member(uuid)')
  );`);
  assert.equal(removal.status, 0, (removal.stderr || removal.stdout).trim());
  const body = removal.stdout;
  const anonymizeAt = body.indexOf("anonymize_organization_member_attendance");
  const activityAt = body.indexOf("delete_organization_member_activity");
  const deleteAt = body.indexOf("delete from public.organization_memberships");
  assert.ok(anonymizeAt > -1, "removal does not anonymize attendance");
  assert.ok(activityAt > -1, "removal does not delete organization-local activity");
  assert.ok(deleteAt > -1, "removal no longer deletes the membership row");
  assert.ok(
    anonymizeAt < deleteAt && activityAt < deleteAt,
    "removal must clean up before the membership row is deleted",
  );
});

// ---------------------------------------------------------------------------
// 2d. Every auth.users deletion blocker is classified.
// ---------------------------------------------------------------------------
//
// The mirror image of the cascade check. A NO ACTION or RESTRICT reference to
// auth.users is the safe failure mode -- the database refuses rather than
// losing data -- but an unclassified one turns a decision the service should
// make into an opaque constraint violation returned by GoTrue. The predicate
// fails closed on one; this makes it visible at build time instead.

check("every auth.users deletion blocker is classified in the gate", () => {
  const blockers = psql(`select dependency || '|' || delete_action
    from private.auth_identity_blocking_dependencies()
    order by 1;`);
  assert.equal(blockers.status, 0, (blockers.stderr || blockers.stdout).trim());

  const live = blockers.stdout
    .trim()
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((line) => line.split("|"));
  assert.ok(live.length > 0, "no blocker was found; the query is wrong");

  for (const [dependency, deleteAction] of live) {
    const classified = classifiedDependencies.find((entry) =>
      `${entry.schema}.${entry.table}.${entry.column}` === dependency);
    assert.ok(classified, `${dependency} is not in ${CATALOG_MODULE}`);
    assert.equal(
      classified.classification,
      "MUST_BE_ABSENT_BEFORE_DELETE",
      `${dependency} must be classified as a pre-delete blocker`,
    );
    assert.equal(
      classified.deleteAction.toLowerCase(),
      deleteAction,
      `${dependency} has a stale delete action in ${CATALOG_MODULE}`,
    );
  }

  // The predicate's own allowlist and the classified list are the same list, so
  // a blocker cannot be classified in TypeScript and forgotten in SQL.
  const predicate = psql(`select pg_catalog.pg_get_functiondef(
    pg_catalog.to_regprocedure('private.auth_identity_deletion_blocker(uuid)')
  );`);
  assert.equal(predicate.status, 0, (predicate.stderr || predicate.stdout).trim());
  for (const [dependency] of live) {
    assert.ok(
      predicate.stdout.includes(`'${dependency}'`),
      `${dependency} is classified in the gate module but not allowlisted by the predicate`,
    );
  }
});

// ---------------------------------------------------------------------------
// 5. Batch B is released, and its execution is off by default.
// ---------------------------------------------------------------------------

const WORKER_MODULE = "lib/privileged/global-identity-deletion.ts";
const EXECUTION_FLAG = "GLOBAL_AUTH_IDENTITY_DELETION_ENABLED";

check("a released deletion service is backed by a shipped worker", () => {
  if (!deletionEnabled) return;
  const worker = read(WORKER_MODULE);
  assert.match(worker, /^import "server-only";/mu);
  assert.match(worker, /assertGlobalAuthDeletionAllowed\(\);/u);
  assert.match(worker, /assertGlobalAuthIdentityDeletionExecutionEnabled\(\);/u);
});

check("execution is a separate, server-only, default-off deployment gate", () => {
  const worker = read(WORKER_MODULE);

  // One flag name, and never a NEXT_PUBLIC_ variable: a public flag is inlined
  // into the browser bundle, which would tell every visitor whether global
  // identity deletion is running.
  assert.ok(
    worker.includes(
      `export const GLOBAL_AUTH_IDENTITY_DELETION_FLAG =\n  "${EXECUTION_FLAG}";`,
    ),
    "the worker must name the deployment gate exactly once, as a constant",
  );
  // The comment in the worker explains why it is not NEXT_PUBLIC_, so the
  // check has to look at code rather than at prose.
  const workerCode = worker
    .replace(/\/\*[\s\S]*?\*\//gu, "")
    .replace(/^\s*\/\/.*$/gmu, "");
  assert.doesNotMatch(
    workerCode,
    /NEXT_PUBLIC_/u,
    "the deployment gate must never be a browser-visible variable",
  );

  // Fails closed: only the exact string "true" enables it.
  assert.ok(
    worker.includes(
      'process.env[GLOBAL_AUTH_IDENTITY_DELETION_FLAG] !== "true"',
    ),
    "every value other than the exact string true must fail closed",
  );
  assert.match(worker, /throw new GlobalAuthIdentityDeletionDisabledError\(/u);

  // Documented, and never shipped switched on.
  const example = read(".env.example");
  assert.ok(
    example.includes(`${EXECUTION_FLAG}=false`),
    ".env.example must document the deployment gate as disabled",
  );
  assert.doesNotMatch(
    example,
    /GLOBAL_AUTH_IDENTITY_DELETION_ENABLED\s*=\s*true/u,
    ".env.example must never enable global Auth identity deletion",
  );
});

// ---------------------------------------------------------------------------
// 6. Only the privileged worker calls the Auth Admin deletion API.
// ---------------------------------------------------------------------------

const SEARCH_ROOTS = ["app", "components", "lib", "types", "config", "i18n"];

// scripts/ is scanned too, by the exhaustive guard further down. It cannot be
// scanned by the same rule as shipped code, because two verification scripts
// necessarily contain the call shape they forbid: this file carries the
// detection pattern itself, and the Batch 7 boundary suite mutates source in
// memory to prove such a call is rejected. Naming them individually is what
// makes a *new* script that calls the Auth Admin deletion API an offender
// rather than an unnoticed third entry in an anonymous exclusion.
const DELETE_USER_GUARD_SCRIPTS = [
  "scripts/global-auth-deletion-gate-check.mjs",
];

const CONTROLLED_TEST_CLEANUP_SCRIPTS = [
  "scripts/storage-objects-e2e-check.mjs",
  "scripts/storage-operation-gate-check.mjs",
];

const DISPOSABLE_AUTH_CLEANUP_SCRIPTS = [
  "scripts/invitation-password-auth-check.mjs",
  "scripts/password-recovery-session-check.mjs",
];

// Suites that assert the deletion API's *absence* somewhere. They mention it
// without ever shaping a call, so the scan above does not see them -- and a
// guard that quietly stopped mentioning it would stop guarding anything.
const DELETE_USER_FORBIDDING_SUITES = [
  "scripts/global-auth-identity-deletion-production-check.mjs",
  "scripts/member-onboarding-check.mjs",
];

function* sourceFiles(root) {
  for (const entry of readdirSync(root)) {
    const full = path.join(root, entry);
    if (statSync(full).isDirectory()) {
      yield* sourceFiles(full);
      continue;
    }
    if (/\.(?:ts|tsx|mjs|js)$/u.test(entry)) yield full;
  }
}

check("only the privileged worker calls auth.admin.deleteUser", () => {
  const offenders = [];
  for (const root of SEARCH_ROOTS) {
    for (const file of sourceFiles(root)) {
      const normalized = file.split(path.sep).join("/");
      if (
        normalized === GATE_MODULE
        || normalized === WORKER_MODULE
        || normalized.endsWith("global-auth-deletion-gate-check.mjs")
      ) {
        continue;
      }
      const source = read(file)
        .replace(/\/\*[\s\S]*?\*\//gu, "")
        .replace(/^\s*\/\/.*$/gmu, "");
      if (/\.admin\s*\.\s*deleteUser|deleteUser\s*\(/u.test(source)) {
        offenders.push(normalized);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `the Auth Admin deletion API may only be called from ${WORKER_MODULE}`,
  );
});

// Batch C put a scheduled job in front of the deletion queue, which makes the
// worker boundary load-bearing in a way it was not while a human ran every
// batch by hand. The scan below is therefore exhaustive over the whole
// repository rather than over shipped code alone: every file that mentions the
// Auth Admin deletion API at all must be either the one permitted call site or
// a named verification script that exists to forbid it.
check("every auth.admin.deleteUser mention has an explicit execution class", () => {
  const mentions = [];
  for (const root of [...SEARCH_ROOTS, "scripts"]) {
    for (const file of sourceFiles(root)) {
      const normalized = file.split(path.sep).join("/");
      const source = read(file)
        .replace(/\/\*[\s\S]*?\*\//gu, "")
        .replace(/^\s*\/\/.*$/gmu, "");
      if (/\.admin\s*\.\s*deleteUser|deleteUser\s*\(/u.test(source)) {
        mentions.push(normalized);
      }
    }
  }
  mentions.sort();

  assert.deepEqual(
    mentions,
    [
      WORKER_MODULE,
      ...CONTROLLED_TEST_CLEANUP_SCRIPTS,
      ...DISPOSABLE_AUTH_CLEANUP_SCRIPTS,
      ...DELETE_USER_GUARD_SCRIPTS,
    ].sort(),
    "the set of files referencing the Auth Admin deletion API changed; a new "
      + "call site requires an explicit production/test classification",
  );

  for (const cleanup of CONTROLLED_TEST_CLEANUP_SCRIPTS) {
    const source = read(cleanup);
    assert.match(source, /disposableAuthStack\(\)/u, `${cleanup} must verify the local project`);
    assert.match(source, /finally\s*\{/u, `${cleanup} cleanup must run in finally`);
    assert.match(
      source,
      /deleteUser\(intruderId\)/u,
      `${cleanup} may delete only its disposable intruder fixture`,
    );
    assert.match(
      source,
      /prepareOfflineMediaFixture/u,
      `${cleanup} must remain bound to the local disposable-media fixture`,
    );
  }

  for (const cleanup of DISPOSABLE_AUTH_CLEANUP_SCRIPTS) {
    const source = read(cleanup);
    assert.match(source, /finally\s*\{/u, `${cleanup} cleanup must run in finally`);
    assert.match(
      source,
      /--confirm-disposable-auth-stack=AUTH-SESSION-TESTS/u,
      `${cleanup} must require the exact disposable Auth-stack confirmation`,
    );
    assert.match(
      source,
      /disposableAuthStack\(\)/u,
      `${cleanup} must reject every non-local Supabase target`,
    );
    assert.match(
      source,
      /\.auth\.admin\.deleteUser\(userId\)/u,
      `${cleanup} may delete only its generated disposable Auth user`,
    );
  }

  // A named guard that has stopped asserting anything is not a guard, and would
  // otherwise sit in the allowlist above hiding a real call.
  for (const guard of DELETE_USER_GUARD_SCRIPTS) {
    assert.match(
      read(guard),
      /assert\.|persistSourceMutation/u,
      `${guard} is allowlisted as a deleteUser guard but asserts nothing`,
    );
  }

  for (const suite of DELETE_USER_FORBIDDING_SUITES) {
    assert.match(
      read(suite),
      /deleteUser|deleteuser/u,
      `${suite} no longer forbids the Auth Admin deletion API`,
    );
  }
});

console.log(`${checkCount} global Auth deletion gate checks passed`);
