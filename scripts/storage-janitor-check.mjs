import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createDisposableDatabase, localPorts } from "./lib/disposable-database.mjs";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import {
  parseStorageJanitorConfig,
  runStorageJanitor,
  STORAGE_JANITOR_DEFAULTS,
} from "./storage-janitor-core.mjs";
import {
  createStorageJanitorControl,
  createStorageJanitorStorage,
} from "./storage-janitor.mjs";

const db = createDisposableDatabase("janitor", localPorts.janitor);
const runPsql = db.sql;
const now = new Date("2026-08-21T12:00:00.000Z");
const ids = Object.freeze({
  actor: "5a100000-0000-4000-8000-000000000001",
  pieceA: "5a200000-0000-4000-8000-00000000000a",
  pieceB: "5a200000-0000-4000-8000-00000000000b",
  pieceC: "5a200000-0000-4000-8000-00000000000c",
});

function objectPath(piece, resource, object, leaf) {
  return `00000000-0000-0000-0000-000000000001/pieces/${piece}/files/${resource}/${object}-${leaf}`;
}

const paths = Object.freeze({
  finalized: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000001", "5a400000-0000-4000-8000-000000000001", "finalized.pdf"),
  fresh: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000002", "5a400000-0000-4000-8000-000000000002", "fresh.pdf"),
  withinGrace: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000003", "5a400000-0000-4000-8000-000000000003", "within-grace.pdf"),
  stale: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000004", "5a400000-0000-4000-8000-000000000004", "stale.pdf"),
  cleanup: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000005", "5a400000-0000-4000-8000-000000000005", "cleanup.pdf"),
  failure: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000006", "5a400000-0000-4000-8000-000000000006", "failure.pdf"),
  missing: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000007", "5a400000-0000-4000-8000-000000000007", "missing.pdf"),
  referenceRace: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000008", "5a400000-0000-4000-8000-000000000008", "reference-race.pdf"),
  finalizedRace: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000009", "5a400000-0000-4000-8000-000000000009", "finalized-race.pdf"),
  extraCleanup: objectPath(ids.pieceC, "5a300000-0000-4000-8000-00000000000a", "5a400000-0000-4000-8000-00000000000a", "extra-cleanup.pdf"),
  otherPiece: objectPath(ids.pieceB, "5a300000-0000-4000-8000-00000000000b", "5a400000-0000-4000-8000-00000000000b", "other-piece.pdf"),
  unboundNew: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000011", "5a400000-0000-4000-8000-000000000011", "unbound-new.pdf"),
  unboundFirst: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000012", "5a400000-0000-4000-8000-000000000012", "unbound-first.pdf"),
  unboundRepeated: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000013", "5a400000-0000-4000-8000-000000000013", "unbound-repeated.pdf"),
  unboundBindingRace: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000014", "5a400000-0000-4000-8000-000000000014", "unbound-binding-race.pdf"),
  unboundReferenceRace: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000015", "5a400000-0000-4000-8000-000000000015", "unbound-reference-race.pdf"),
  retiredRollback: objectPath(ids.pieceA, "5a300000-0000-4000-8000-000000000016", "5a400000-0000-4000-8000-000000000016", "retired-rollback.pdf"),
});

const objectBytes = new Map(
  Object.entries(paths)
    .filter(([name]) => name !== "missing")
    .map(([name, path]) => [path, Buffer.from(`phase5g2-${name}\n`)]),
);


function q(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function cleanupBinding(path, resourceId, suffix) {
  return `(
    'choir-files',${q(path)},'piece_file',${resourceId ? q(resourceId) : "null"},
    ${q(`5a500000-0000-4000-8000-0000000000${suffix}`)},${q(ids.actor)},'cleanup',${q(now.toISOString())}::timestamptz+interval '2 hours',
    ${q(`5a600000-0000-4000-8000-0000000000${suffix}`)},1,${q(now.toISOString())}::timestamptz-interval '1 day',false,${objectBytes.get(path)?.byteLength ?? 0}
  )`;
}

function setupDatabase() {
  const finalizedResource = "5a300000-0000-4000-8000-000000000001";
  runPsql(`
    begin;
    insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
      values (${q(ids.actor)},'phase5g2@example.invalid','{}','{}',now(),now());
    insert into public.pieces(id,title,slug,category,is_visible) values
      (${q(ids.pieceA)},'Phase 5G2 A','phase5g2-a','Canons',true),
      (${q(ids.pieceB)},'Phase 5G2 B','phase5g2-b','Canons',true),
      (${q(ids.pieceC)},'Phase 5G2 C','phase5g2-c','Canons',true);
    set local session_replication_role=replica;
    insert into public.piece_files(id,piece_id,file_type,title,storage_path,is_sheet_music)
    values (${q(finalizedResource)},${q(ids.pieceA)},'pdf','Finalized',${q(paths.finalized)},true);
    set local session_replication_role=origin;
    insert into private.storage_object_bindings(
      bucket_id,object_name,resource_kind,resource_id,reservation_token,reserved_by,
      state,expires_at,finalized_at,is_legacy,object_size_bytes
    ) values
      ('choir-files',${q(paths.finalized)},'piece_file',${q(finalizedResource)},'5a500000-0000-4000-8000-000000000001',${q(ids.actor)},'finalized',${q(now.toISOString())}::timestamptz+interval '2 hours',${q(now.toISOString())},false,${objectBytes.get(paths.finalized).byteLength}),
      ('choir-files',${q(paths.otherPiece)},'piece_file','5a300000-0000-4000-8000-00000000000b','5a500000-0000-4000-8000-00000000000b',${q(ids.actor)},'finalized',${q(now.toISOString())}::timestamptz+interval '2 hours',${q(now.toISOString())},false,${objectBytes.get(paths.otherPiece).byteLength});
    insert into private.storage_object_bindings(
      bucket_id,object_name,resource_kind,resource_id,state,
      finalized_at,is_legacy,object_size_bytes
    ) values (
      'choir-files',${q(paths.retiredRollback)},'piece_file',
      '5a300000-0000-4000-8000-000000000016','retired',
      ${q(now.toISOString())},true,${objectBytes.get(paths.retiredRollback).byteLength}
    );
    insert into private.storage_object_bindings(
      bucket_id,object_name,resource_kind,reservation_token,reserved_by,state,expires_at
    ) values
      ('choir-files',${q(paths.fresh)},'piece_file','5a500000-0000-4000-8000-000000000002',${q(ids.actor)},'reserved',${q(now.toISOString())}::timestamptz+interval '1 hour'),
      ('choir-files',${q(paths.withinGrace)},'piece_file','5a500000-0000-4000-8000-000000000003',${q(ids.actor)},'reserved',${q(now.toISOString())}::timestamptz-interval '23 hours'),
      ('choir-files',${q(paths.stale)},'piece_file','5a500000-0000-4000-8000-000000000004',${q(ids.actor)},'reserved',${q(now.toISOString())}::timestamptz-interval '25 hours');
    insert into private.storage_object_bindings(
      bucket_id,object_name,resource_kind,resource_id,reservation_token,reserved_by,state,expires_at,
      cleanup_token,cleanup_generation,cleanup_requested_at,is_legacy,object_size_bytes
    ) values
      ${cleanupBinding(paths.cleanup, null, "05")},
      ${cleanupBinding(paths.failure, null, "06")},
      ${cleanupBinding(paths.missing, null, "07")},
      ${cleanupBinding(paths.referenceRace, "5a300000-0000-4000-8000-000000000008", "08")},
      ${cleanupBinding(paths.finalizedRace, "5a300000-0000-4000-8000-000000000009", "09")},
      ${cleanupBinding(paths.extraCleanup, null, "0a")};
    commit;
  `);
}

async function uploadObjects(client) {
  for (const [path, bytes] of objectBytes) {
    const { error } = await client.storage.from("choir-files").upload(path, bytes, {
      contentType: "application/pdf",
      upsert: false,
    });
    assert.equal(error, null, `${path}: ${error?.message}`);
  }
  runPsql(`
    update storage.objects
    set created_at=${q(now.toISOString())}::timestamptz-interval '40 days',
        updated_at=${q(now.toISOString())}::timestamptz-interval '40 days'
    where name in (${[
      paths.unboundFirst,
      paths.unboundRepeated,
      paths.unboundBindingRace,
      paths.unboundReferenceRace,
    ].map(q).join(",")});
    update storage.objects
    set created_at=${q(now.toISOString())}::timestamptz-interval '1 day',
        updated_at=${q(now.toISOString())}::timestamptz-interval '1 day'
    where name=${q(paths.unboundNew)};
    insert into private.storage_janitor_orphan_observations(
      bucket_id,object_name,storage_object_id,object_created_at,object_updated_at,
      object_size_bytes,first_observed_at,last_observed_at,observation_count
    ) select bucket_id,name,id,created_at,updated_at,
      (metadata->>'size')::bigint,${q(now.toISOString())}::timestamptz-interval '3 days',
      ${q(now.toISOString())}::timestamptz-interval '2 days',2
    from storage.objects where name=${q(paths.unboundRepeated)};
  `);
}

function assertConfigurationGuards() {
  const dryRun = parseStorageJanitorConfig({});
  assert.equal(dryRun.mode, "dry-run");
  assert.equal(dryRun.batchSize, STORAGE_JANITOR_DEFAULTS.batchSize);
  assert.throws(
    () => parseStorageJanitorConfig({}, "delete"),
    /requires STORAGE_JANITOR_DELETE_ENABLED=true/u,
  );
  assert.throws(
    () => parseStorageJanitorConfig({ STORAGE_JANITOR_BATCH_SIZE: "51" }),
    /between 1 and 50/u,
  );
  assert.throws(
    () => parseStorageJanitorConfig({
      STORAGE_JANITOR_RESERVATION_GRACE_HOURS: "23",
    }),
    /between 24 and 720/u,
  );
}

function databaseScalar(sql) {
  return runPsql(sql);
}

async function objectExists(client, path) {
  const { data, error } = await client.storage.from("choir-files").download(path);
  if (error) return false;
  await data.arrayBuffer();
  return true;
}

async function main() {
  assertConfigurationGuards();
  db.start();
  db.migrate();
  db.startAuth();
  Object.assign(process.env, db.env);
  const { status } = disposableAuthStack();
  const client = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  setupDatabase();
  await uploadObjects(client);
  const control = createStorageJanitorControl(client);
  const baseStorage = createStorageJanitorStorage(client);
  const dryConfig = parseStorageJanitorConfig({ STORAGE_JANITOR_BATCH_SIZE: "25" });

  const beforeDryStates = databaseScalar(`
    select string_agg(object_name||':'||state,',' order by object_name)
    from private.storage_object_bindings;
  `);
  const dry = await runStorageJanitor({ control, storage: baseStorage, config: dryConfig, now });
  assert.equal(dry.mode, "dry-run");
  assert.ok(dry.candidates.length <= 25);
  assert.equal(dry.candidates.some((candidate) => candidate.id.includes("/")), false);
  assert.equal(databaseScalar(`select count(*) from private.storage_janitor_events;`), "0");
  assert.equal(databaseScalar(`select count(*) from private.storage_janitor_orphan_observations;`), "1");
  assert.equal(databaseScalar(`
    select string_agg(object_name||':'||state,',' order by object_name)
    from private.storage_object_bindings;
  `), beforeDryStates);
  assert.equal(dry.candidates.some((candidate) => candidate.resource_id === "5a300000-0000-4000-8000-000000000001"), false);
  assert.equal(dry.candidates.some((candidate) => candidate.resource_id === "5a300000-0000-4000-8000-000000000016"), false);
  assert.equal(dry.candidates.some((candidate) => candidate.reason.includes("quarantine age")), true);
  assert.equal(dry.candidates.some((candidate) => candidate.manual_gate_eligible), true);

  const observeOnlyControl = {
    ...control,
    async discoverUnboundCandidates(args) {
      return (await control.discoverUnboundCandidates(args))
        .filter((candidate) => candidate.object_name === paths.unboundFirst);
    },
  };
  const observed = await runStorageJanitor({
    control: observeOnlyControl,
    storage: {
      async removeExact() { assert.fail("observe mode reached the delete port"); },
    },
    config: parseStorageJanitorConfig({ STORAGE_JANITOR_BATCH_SIZE: "25" }, "observe"),
    now,
  });
  assert.equal(observed.metrics.deleted, 0);
  assert.equal(observed.metrics.unbound_first_observations_recorded, 1);
  assert.equal(databaseScalar(`select observation_count from private.storage_janitor_orphan_observations where object_name=${q(paths.unboundFirst)};`), "1");
  const observedEarly = await runStorageJanitor({
    control: observeOnlyControl,
    storage: {
      async removeExact() { assert.fail("early observe mode reached the delete port"); },
    },
    config: parseStorageJanitorConfig({ STORAGE_JANITOR_BATCH_SIZE: "25" }, "observe"),
    now: new Date(now.getTime() + 23 * 60 * 60 * 1000),
  });
  assert.equal(observedEarly.metrics.unbound_reobservations_recorded, 0);
  assert.equal(observedEarly.metrics.unbound_observations_unchanged, 1);
  assert.equal(databaseScalar(`select observation_count from private.storage_janitor_orphan_observations where object_name=${q(paths.unboundFirst)};`), "1");

  const deleteConfig = parseStorageJanitorConfig({
    STORAGE_JANITOR_DELETE_ENABLED: "true",
    STORAGE_JANITOR_BATCH_SIZE: "25",
  }, "delete");
  const raced = new Set();
  const storage = {
    async removeExact(bucket, objectName) {
      if (objectName === paths.failure) throw new Error("fixture Storage outage");
      return baseStorage.removeExact(bucket, objectName);
    },
  };
  const first = await runStorageJanitor({
    control,
    storage,
    config: deleteConfig,
    now,
    beforeLedgerRevalidation(candidate) {
      if (raced.has(candidate.object_name)) return;
      raced.add(candidate.object_name);
      if (candidate.object_name === paths.referenceRace) {
        runPsql(`
          set session_replication_role=replica;
          insert into public.piece_files(id,piece_id,file_type,title,storage_path,is_sheet_music)
          values ('5a300000-0000-4000-8000-000000000008',${q(ids.pieceA)},'pdf','Reference race',${q(paths.referenceRace)},true);
          set session_replication_role=origin;
        `);
      }
      if (candidate.object_name === paths.finalizedRace) {
        runPsql(`
          update private.storage_object_bindings
          set state='finalized',cleanup_token=null,cleanup_generation=0,cleanup_requested_at=null,
              finalized_at=${q(now.toISOString())},cleanup_authorized_by=null,
              cleanup_authorized_generation=null,cleanup_authorized_at=null,
              cleanup_authorization_expires_at=null
          where object_name=${q(paths.finalizedRace)};
        `);
      }
    },
    beforeUnboundObservation(candidate) {
      if (raced.has(candidate.object_name)) return;
      raced.add(candidate.object_name);
      if (candidate.object_name === paths.unboundBindingRace) {
        runPsql(`
          insert into private.storage_object_bindings(
            bucket_id,object_name,resource_kind,reservation_token,reserved_by,state,expires_at
          ) values ('choir-files',${q(paths.unboundBindingRace)},'piece_file',
            '5a500000-0000-4000-8000-000000000014',${q(ids.actor)},'reserved',${q(now.toISOString())}::timestamptz+interval '2 hours');
        `);
      }
      if (candidate.object_name === paths.unboundReferenceRace) {
        runPsql(`
          set session_replication_role=replica;
          insert into public.piece_files(id,piece_id,file_type,title,storage_path,is_sheet_music)
          values ('5a300000-0000-4000-8000-000000000015',${q(ids.pieceA)},'pdf','Unbound anomaly',${q(paths.unboundReferenceRace)},true);
          set session_replication_role=origin;
        `);
      }
    },
  });

  assert.ok(first.metrics.deleted >= 2, JSON.stringify(first.metrics));
  assert.equal(first.metrics.already_missing, 1);
  assert.equal(first.metrics.failed, 1);
  assert.equal(first.metrics.deferred, 1);
  assert.ok(first.metrics.skipped_revalidated >= 4);
  assert.equal(await objectExists(client, paths.cleanup), false);
  assert.equal(await objectExists(client, paths.extraCleanup), false);
  assert.equal(await objectExists(client, paths.failure), true);
  assert.equal(await objectExists(client, paths.referenceRace), true);
  assert.equal(await objectExists(client, paths.finalizedRace), true);
  assert.equal(await objectExists(client, paths.finalized), true);
  assert.equal(await objectExists(client, paths.otherPiece), true);
  assert.equal(await objectExists(client, paths.retiredRollback), true);
  assert.equal(await objectExists(client, paths.unboundRepeated), true);
  assert.equal(databaseScalar(`select state from private.storage_object_bindings where object_name=${q(paths.missing)};`), "released");
  assert.equal(databaseScalar(`select state from private.storage_object_bindings where object_name=${q(paths.failure)};`), "cleanup");
  assert.equal(databaseScalar(`select state from private.storage_object_bindings where object_name=${q(paths.stale)};`), "cleanup");
  assert.equal(databaseScalar(`select observation_count from private.storage_janitor_orphan_observations where object_name=${q(paths.unboundRepeated)};`), "3");
  assert.equal(databaseScalar(`select count(*) from private.storage_janitor_orphan_observations where object_name=${q(paths.unboundBindingRace)};`), "0");
  assert.equal(databaseScalar(`select count(*) from private.storage_janitor_events where result='integrity_anomaly' and object_name=${q(paths.unboundReferenceRace)};`), "1");

  const second = await runStorageJanitor({
    control,
    storage,
    config: deleteConfig,
    now: new Date(now.getTime() + 16 * 60 * 1000),
  });
  assert.ok(second.metrics.deleted >= 1, JSON.stringify(second.metrics));
  assert.equal(await objectExists(client, paths.stale), false);
  assert.equal(databaseScalar(`select state from private.storage_object_bindings where object_name=${q(paths.stale)};`), "released");
  assert.equal(databaseScalar(`select state from private.storage_object_bindings where object_name=${q(paths.failure)};`), "cleanup");
  assert.ok(Number(databaseScalar(`select count(*) from private.storage_janitor_events where result='delete_failed';`)) >= 2);
  assert.ok(Number(databaseScalar(`select count(*) from private.storage_janitor_events where result in ('deleted','already_missing');`)) >= 4);
  assert.equal(databaseScalar(`
    select count(*) from information_schema.role_table_grants
    where table_schema='private' and table_name in ('storage_janitor_events','storage_janitor_orphan_observations')
      and grantee in ('anon','authenticated','service_role');
  `), "0");

  process.stdout.write(`${JSON.stringify({
    status: "PASS",
    dry_run_non_mutating: true,
    first_run: first.metrics,
    second_run: second.metrics,
    finalized_excluded: true,
    tus_reservation_grace: "PASS",
    exact_pre_delete_revalidation: "PASS",
    unbound_quarantine_only: "PASS",
    retired_rollback_source_excluded: true,
    production_accessed: false,
  }, null, 2)}\n`);
}

main().finally(() => db.stop()).catch((error) => {
  process.stderr.write(`Storage janitor check failed: ${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
