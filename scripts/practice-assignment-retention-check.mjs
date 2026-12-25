import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { assertLocalMigrationHistory, localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}
const { DEFAULT_ASSIGNMENT_RETENTION: defaults, parseAssignmentRetentionPolicy: parse, parseAssignmentCleanupDays: cleanupDays,
  isAssignmentWithinRetention: within, filterRetainedAssignments: filter } = await load("lib/practice/assignment-retention.ts");
const { isOfflinePracticeAssignmentVisible: offlineVisible, isOfflineSnapshotEnvelope, offlineSnapshotSchemaVersion } = await load("lib/pwa.ts");
const { offlineSessionCandidates } = await load("lib/practice/session-offline.ts");
const now = Date.parse("2026-10-25T12:00:00Z"), day = 86_400_000;
const deadline = daysAgo => new Date(now - daysAgo * day).toISOString();
assert.deepEqual(parse(defaults), defaults);
for (const value of ["", "1.5", "-1", "Infinity", "1e2", true, null, 3651]) {
  assert.equal(parse({ ...defaults, member_visible_days: value }), null);
}
assert.equal(parse({ ...defaults, completed_visible_days: 31 }), null);
assert.equal(parse({ ...defaults, guided_practice_days: 31 }), null);
assert.deepEqual(parse({ member_visible_days: "0", completed_visible_days: "0", guided_practice_days: "0" }), {
  member_visible_days: 0, completed_visible_days: 0, guided_practice_days: 0,
});
assert.equal(cleanupDays("365", 30), 365);
for (const value of ["0", "29", "3651", "1.5", "", null]) assert.equal(cleanupDays(value, 30), null);
assert.equal(within(deadline(30), 30, now), false);
assert.equal(within(deadline(30), 30, now - 1), true);
assert.equal(within(deadline(0), 0, now), false);
assert.equal(within(null, 0, now), true);
const assignments = [
  { id: "old", due_at: deadline(31) }, { id: "recent", due_at: deadline(8) },
  { id: "guided", due_at: deadline(6) }, { id: "completed", due_at: deadline(1) },
  { id: "future", due_at: deadline(-1) }, { id: "undated", due_at: null },
];
const activity = [{ resource_id: "completed", completed_at: deadline(0) }];
assert.deepEqual(filter(assignments, activity, defaults, { now }).map(x => x.id), ["recent", "guided", "future", "undated"]);
assert.deepEqual(filter(assignments, activity, defaults, { now, guided: true }).map(x => x.id), ["guided", "future", "undated"]);
assert(filter(assignments, activity, { member_visible_days: 60, completed_visible_days: 7, guided_practice_days: 30 }, { now }).some(x => x.id === "old"));
assert.equal(filter(assignments, [], defaults, { now }).some(x => x.id === "completed"), true);
const offline = assignments.map(item => ({ id: item.id, dueAt: item.due_at, ensembleId: "ensemble", description: "Written instructions", title: item.id, workedOn: item.id === "completed" }));
assert.deepEqual(offline.filter(item => offlineVisible(item, now)).map(x => x.id), ["recent", "guided", "future", "undated"]);
assert.deepEqual(offlineSessionCandidates({ practiceAssignments: offline }, [], "ensemble", now).map(x => x.sourceId), ["guided", "future", "undated"]);
assert.equal(offlineVisible({ ...offline[0], retentionPolicy: { ...defaults, member_visible_days: 60 } }, now), true);
assert.equal(offlineVisible({ ...offline[3], retentionPolicy: { ...defaults, completed_visible_days: 7 } }, now), true);
assert.equal(offlineSessionCandidates({ practiceAssignments: offline.map(item => ({ ...item, retentionPolicy: { ...defaults, guided_practice_days: 0 } })) }, [], "ensemble", now).some(x => x.sourceId === "guided"), false);
const uuid = "f1000000-0000-4000-8000-000000000033", generatedAt = new Date(now).toISOString();
const snapshot = retentionPolicy => ({
  schemaVersion: offlineSnapshotSchemaVersion, organizationId: "00000000-0000-0000-0000-000000000001", partition: { membershipId: uuid, userId: uuid },
  generatedAt, authority: { validatedAt: generatedAt, expiresAt: new Date(now + day).toISOString() },
  data: { generatedAt, calendarItems: [], pieces: [], recentRehearsals: [], upcomingRehearsals: [], practiceAssignments: [{
    ...offline[0], ensembleId: uuid, audienceNames: [], audienceScope: "all", pieceTitle: null,
    ...(retentionPolicy === undefined ? {} : { retentionPolicy }),
  }] },
});
assert.equal(isOfflineSnapshotEnvelope(snapshot(undefined)), true);
assert.equal(isOfflineSnapshotEnvelope(snapshot(defaults)), true);
for (const bad of [null, { ...defaults, member_visible_days: "30" }, { ...defaults, guided_practice_days: 31 }, { ...defaults, token: "forbidden" }]) {
  assert.equal(isOfflineSnapshotEnvelope(snapshot(bad)), false);
}
console.log("ASSIGNMENT_RETENTION|PASS|validation_exact_deadline_member_guided_completed_undated_offline");

if (!process.argv.includes("--static")) {
  const container = localDatabaseContainer(process.argv.slice(2));
  assertLocalMigrationHistory(container);
  const fixture = readFileSync("supabase/tests/phase6_5g_practice_learning_harness.sql", "utf8").split("insert into public.pieces (")[0];
  const ensA = "65300000-0000-4000-8000-000000000001", ensA2 = "65300000-0000-4000-8000-000000000002", ensB = "65300000-0000-4000-8000-000000000003";
  const id = n => `65c00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const actor = n => `reset role; select set_config('request.jwt.claims','{"sub":"65100000-0000-4000-8000-${String(n).padStart(12, "0")}","role":"authenticated"}',true); set local role authenticated;`;
  const policy = (ensemble) => `insert into public.practice_assignment_retention_policy (ensemble_id) values ('${ensemble}')`;
  const count = (expected, message) => `do $$ begin if (select count(*) from public.practice_assignments where id::text like '65c00000-%') <> ${expected} then raise exception '${message}'; end if; end $$;`;
  const sql = `${fixture}
create function pg_temp.denied(statement text) returns void language plpgsql as $$ begin
  begin execute statement; exception when insufficient_privilege or check_violation or foreign_key_violation then return; end;
  raise exception 'Expected denial: %', statement;
end $$;
insert into public.practice_assignments (id,ensemble_id,title,due_at,audience_scope,is_active) values
 ('${id(1)}','${ensA}','Overdue within default',now()-interval '29 days','all',true),
 ('${id(2)}','${ensA}','Exact 30-day boundary',now()-interval '30 days','all',true),
 ('${id(3)}','${ensA}','Future',now()+interval '1 day','all',true),
 ('${id(4)}','${ensA}','Undated',null,'all',true),
 ('${id(5)}','${ensA}','Completed for one member',now()-interval '3 days','all',true),
 ('${id(6)}','${ensA2}','Other ensemble',now()-interval '400 days','all',true),
 ('${id(7)}','${ensB}','Third ensemble',now()-interval '400 days','all',true),
 ('${id(8)}','${ensA}','Inactive',now()-interval '400 days','all',false),
 ('${id(9)}','${ensA}','Expired',now()-interval '400 days','all',true);
insert into public.user_resource_activity (user_id,resource_type,resource_id,completed_at,activity_type) values
 ('65100000-0000-4000-8000-000000000002','practice_assignment','${id(5)}',now(),'assignment_completed'),
 ('65100000-0000-4000-8000-000000000002','practice_assignment','${id(9)}',now(),'assignment_completed');
${actor(2)}
${count(3, "Default retention or per-user completion failed")}
select public.complete_practice_assignment('${ensA}', '${id(4)}');
select pg_temp.denied($test$delete from public.practice_assignment_completions where resource_id='${id(4)}'$test$);
reset role;
update public.user_resource_activity set last_seen_at=now()-interval '31 days'
where resource_id in ('${id(4)}','${id(5)}');
select private.cleanup_user_resource_activity();
do $$ begin
 if exists(select from public.user_resource_activity where resource_id in ('${id(4)}','${id(5)}')) then raise exception 'Expired detail retained'; end if;
end $$;
${actor(2)}
${count(3, "Cleanup changed retention visibility")}
do $$ begin
 if (select count(*) from public.practice_assignment_completions where resource_id in ('${id(4)}','${id(5)}')) <> 2 then raise exception 'Lost progress'; end if;
end $$;
select public.complete_practice_assignment('${ensA}', '${id(4)}');
${actor(7)}
${count(4, "Another member inherited someone elses completion")}
do $$ begin
 if exists(select from public.practice_assignment_completions where resource_id='${id(4)}') then raise exception 'Completion leaked'; end if;
end $$;
${actor(1)}
${policy(ensA)};
${policy(ensA2)};
update public.practice_assignment_retention_policy set member_visible_days=60, completed_visible_days=7, guided_practice_days=5 where ensemble_id='${ensA}';
${count(9, "Owner lost administrator history")}
select pg_temp.denied($test$${policy('00000000-0000-4000-8000-000000000099')}$test$);
select pg_temp.denied($test$update public.practice_assignment_retention_policy set ensemble_id='00000000-0000-4000-8000-000000000099' where ensemble_id='${ensA}'$test$);
select pg_temp.denied($test$update public.practice_assignment_retention_policy set member_visible_days=-1 where ensemble_id='${ensA}'$test$);
select pg_temp.denied($test$update public.practice_assignment_retention_policy set completed_visible_days=61 where ensemble_id='${ensA}'$test$);
select pg_temp.denied($test$update public.practice_assignment_retention_policy set guided_practice_days=61 where ensemble_id='${ensA}'$test$);
select pg_temp.denied($test$update public.practice_assignment_retention_policy set delete_after_days=59 where ensemble_id='${ensA}'$test$);
select pg_temp.denied($test$select private.cleanup_expired_practice_assignments()$test$);
${actor(2)}
${count(5, "Extending retention did not restore member assignments")}
do $$ declare changed integer; begin
 if (select count(*) from public.practice_assignment_retention_policy)<>1 then raise exception 'Cross-ensemble policy read'; end if;
 update public.practice_assignment_retention_policy set member_visible_days=90;
 get diagnostics changed=row_count;
 if changed<>0 then raise exception 'Member changed policy'; end if;
end $$;
select pg_temp.denied($test$${policy(ensA2)}$test$);
select pg_temp.denied($test$delete from public.practice_assignment_retention_policy$test$);
${actor(6)}
select pg_temp.denied($test$${policy(ensB)}$test$);
do $$ begin if exists (select 1 from public.practice_assignment_retention_policy) then raise exception 'Inactive member policy read'; end if; end $$;
reset role;
update public.organization_memberships set role='admin' where id='65200000-0000-4000-8000-000000000007';
${actor(7)}
do $$ declare changed integer; begin
 update public.practice_assignment_retention_policy set member_visible_days=10,completed_visible_days=2,guided_practice_days=1 where ensemble_id='${ensA}';
 get diagnostics changed=row_count;
 if changed<>1 then raise exception 'Admin update denied'; end if;
end $$;
${actor(2)}
${count(2, "Shorter retention failed")}
${actor(99)}
do $$ begin if exists(select 1 from public.practice_assignment_retention_policy) then raise exception 'Unrelated actor read'; end if; end $$;
select pg_temp.denied($test$${policy(ensA)}$test$);
reset role; set local role anon;
select pg_temp.denied($test$select * from public.practice_assignment_retention_policy$test$);
select pg_temp.denied($test$${policy(ensA)}$test$);
select pg_temp.denied($test$select private.cleanup_expired_practice_assignments()$test$);
reset role; set local role service_role;
select pg_temp.denied($test$select private.cleanup_expired_practice_assignments()$test$);
reset role;
do $$ begin
 if private.cleanup_expired_practice_assignments()<>0 then raise exception 'Cleanup ran while disabled'; end if;
end $$;
update public.practice_assignment_retention_policy set delete_after_days=365 where ensemble_id='${ensA}';
do $$ begin
 if private.cleanup_expired_practice_assignments()<>2 then raise exception 'Cleanup did not delete exact eligible assignments'; end if;
 if exists(select 1 from public.practice_assignments where id in ('${id(8)}','${id(9)}')) then raise exception 'Expired assignment survived'; end if;
 if exists(select 1 from public.user_resource_activity where resource_id='${id(9)}') or exists(select from public.practice_assignment_completions where resource_id='${id(9)}') then raise exception 'Orphaned completion'; end if;
 if (select count(*) from public.practice_assignments where id in ('${id(3)}','${id(4)}','${id(6)}','${id(7)}'))<>4 then raise exception 'Future, undated, disabled ensemble or other tenant deleted'; end if;
 if not exists(select 1 from public.practice_assignment_completions where resource_id='${id(5)}') then raise exception 'Retained completion deleted'; end if;
 if private.cleanup_expired_practice_assignments()<>0 then raise exception 'Cleanup not idempotent'; end if;
 if (select count(*) from cron.job where jobname='practice-assignment-retention-cleanup' and active and schedule='35 * * * *' and username='postgres' and command='select private.cleanup_expired_practice_assignments();')<>1 then raise exception 'Cleanup scheduler drift'; end if;
end $$;
insert into public.practice_assignments (id,ensemble_id,title,due_at,is_active)
select md5('retention-batch-'||n)::uuid,'${ensA}','Batch expiry',now()-interval '400 days',false
from generate_series(1,1001) n;
do $$ begin
 if private.cleanup_expired_practice_assignments()<>1000 then raise exception 'Cleanup exceeded or missed its batch limit'; end if;
 if private.cleanup_expired_practice_assignments()<>1 then raise exception 'Cleanup did not drain the remaining batch'; end if;
end $$;
rollback;
select 'ASSIGNMENT_RETENTION|PASS|owner_admin_member_anonymous_inactive_cross_ensemble_default_custom_boundary_cleanup_denials';
`;
  console.log(runLocalPsql(sql, container).trim().split("\n").filter(line => line.startsWith("ASSIGNMENT_RETENTION|")).join("\n"));
}
