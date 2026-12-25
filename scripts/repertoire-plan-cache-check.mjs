import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { assertLocalMigrationHistory, localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";

const container = localDatabaseContainer(process.argv.slice(2).filter((arg) => !arg.startsWith("--evidence=")));
assertLocalMigrationHistory(container);
const names = [
  "current_active_membership", "current_user_participant_ensembles",
  "current_user_readable_ensemble_pieces", "current_user_readable_ensemble_piece_files",
  "current_user_readable_piece_file_keys", "current_user_readable_piece_files",
];
const fixture = readFileSync("supabase/tests/personal_pdf_annotations_harness.sql", "utf8")
  .split("select pg_catalog.set_config(", 1)[0]
  + readFileSync("supabase/tests/measure_time_map_entry_select_rls_harness.sql", "utf8")
    .split("-- A larger, independently bounded target", 1)[0];
const aggregate = (query) => `(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]'::jsonb) from (${query}) x)`;
const reads = ["pieces", "piece_files", "measure_time_maps", "measure_time_map_entries", "ensemble_piece_file_audiences", "voice_groups"]
  .map((table) => `'${table}',${aggregate(`select id from public.${table}`)}`);
const helperReads = names.filter((name) => name !== "current_active_membership")
  .map((name) => `'${name}',${aggregate(`select * from private.${name}()`)}`);
const snapshot = `select jsonb_build_object(${[...reads, ...helperReads].join(",")},
 'targetFiles',(select count(*) from public.piece_files),
 'targetEntries',(select count(*) from public.measure_time_map_entries))`;
const diagnostic = readFileSync("supabase/tests/repertoire_plans.sql", "utf8")
  .replace("begin read only;", "").replace("rollback;", "").replace("1..2 loop", "1..7 loop");
const sql = fixture + `
-- Snapshot the migrated definitions, restore their exact reviewed SQL bodies,
-- then compare both models using ONE prepared statement and ONE backend.
create temporary table repertoire_definitions as
select p.oid,p.proname,p.prosrc,pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='private' and p.proname in (${names.map((n) => `'${n}'`).join(",")});
do $$ begin
 if (select count(*) from repertoire_definitions)<>6 or exists (
   select 1 from repertoire_definitions where prosrc not like E'\\nBEGIN\\n RETURN QUERY\\n%'
 ) then raise exception 'Expected all six migrated helpers'; end if;
end $$;
-- A selected PDF must disappear when the member loses their voice group.
set constraints all deferred;
update public.ensemble_piece_file_audiences set audience_scope='selected'
where id='7a900000-0000-4000-8000-000000000002';
insert into public.ensemble_piece_file_voice_groups
 (ensemble_id,audience_id,voice_group_id) values
 (
  '7a300000-0000-4000-8000-000000000001','7a900000-0000-4000-8000-000000000002',
  '7a400000-0000-4000-8000-000000000001');
set constraints all immediate;
create temporary table repertoire_results(model text,scenario text,snapshot jsonb);
prepare repertoire_cached_read as ${snapshot};
do $equivalence$
declare model text; scenario text; f record; actor text; result jsonb; legacy_source text;
begin
 foreach model in array array['sql','plpgsql'] loop
  for f in select * from repertoire_definitions loop
   if model='sql' then
    legacy_source:=substr(f.prosrc,length(E'\\nBEGIN\\n RETURN QUERY\\n')+1,
      length(f.prosrc)-length(E'\\nBEGIN\\n RETURN QUERY\\n')-length(E'\\nEND;\\n'));
    execute replace(replace(f.definition,'LANGUAGE plpgsql','LANGUAGE sql'),f.prosrc,legacy_source);
   else execute f.definition; end if;
  end loop;
  foreach scenario in array array['member','voice_revoked','member_restored','admin','owner','former_singer',
    'guest_pdf','guest_no_pdf','guest_expired','inactive','setup_required','ensemble_revoked',
    'membership_blocked','unknown_user','no_subject','member_after_denials'] loop
   update public.organization_memberships set status='active',account_setup_status='ready',guest_can_view_sheet_music=true,
     guest_access_expires_at=null where id::text like '7a200000-%' and id<>'7a200000-0000-4000-8000-000000000004';
   update public.ensembles set status='active' where id='7a300000-0000-4000-8000-000000000001';
   update public.ensemble_memberships set voice_group_id='7a400000-0000-4000-8000-000000000001'
     where id='7a500000-0000-4000-8000-000000000001';
   actor:=case scenario when 'admin' then '7a100000-0000-4000-8000-000000000003'
    when 'owner' then '7a100000-0000-4000-8000-000000000006'
    when 'former_singer' then '7a100000-0000-4000-8000-000000000004'
    when 'guest_pdf' then '7a100000-0000-4000-8000-000000000005'
    when 'guest_no_pdf' then '7a100000-0000-4000-8000-000000000005'
    when 'guest_expired' then '7a100000-0000-4000-8000-000000000005'
    when 'unknown_user' then '9effffff-0000-4000-8000-000000000001'
    else '7a100000-0000-4000-8000-000000000001' end;
   if scenario='voice_revoked' then update public.ensemble_memberships set voice_group_id=null where id='7a500000-0000-4000-8000-000000000001'; end if;
   if scenario='inactive' then update public.organization_memberships set status='inactive' where user_id=actor::uuid; end if;
   if scenario='setup_required' then update public.organization_memberships set account_setup_status='setup_required' where user_id=actor::uuid; end if;
   if scenario='ensemble_revoked' then update public.ensembles set status='archived' where id='7a300000-0000-4000-8000-000000000001'; end if;
   if scenario='membership_blocked' then update public.organization_memberships set status='blocked' where user_id=actor::uuid; end if;
   if scenario='guest_no_pdf' then update public.organization_memberships set guest_can_view_sheet_music=false where user_id=actor::uuid; end if;
   if scenario='guest_expired' then update public.organization_memberships set guest_access_expires_at=now()-interval '1 day' where user_id=actor::uuid; end if;
   perform set_config('request.jwt.claims',case when scenario='no_subject' then '{}' else jsonb_build_object('sub',actor,'role','authenticated')::text end,true);
   set local role authenticated;
   execute 'execute repertoire_cached_read' into result;
   reset role;
   insert into repertoire_results values(model,scenario,result);
  end loop;
 end loop;
 if exists ((select r.scenario,r.snapshot from repertoire_results r where r.model='sql'
   except select r.scenario,r.snapshot from repertoire_results r where r.model='plpgsql') union all
  (select r.scenario,r.snapshot from repertoire_results r where r.model='plpgsql'
   except select r.scenario,r.snapshot from repertoire_results r where r.model='sql')) then
  raise exception 'Cached plans changed authorization results';
 end if;
 if exists (select 1 from repertoire_results r where r.scenario in ('former_singer','guest_no_pdf','guest_expired',
  'inactive','setup_required','ensemble_revoked','membership_blocked','unknown_user','no_subject')
  and ((r.snapshot->>'targetFiles')::int<>0 or (r.snapshot->>'targetEntries')::int<>0)) then
  raise exception 'A revoked, unauthorized or blocked caller retained access'; end if;
 if exists (select 1 from repertoire_results r where r.scenario='guest_pdf' and
  ((r.snapshot->>'targetFiles')::int=0 or (r.snapshot->>'targetEntries')::int<>0)) then
  raise exception 'Guest PDF access or entry denial changed'; end if;
 if exists(select 1 from repertoire_results r where r.scenario='member'
  and (r.snapshot->>'targetEntries')::int<>1044) then
  raise exception 'Member did not read the full representative entry set'; end if;
 if not exists(select 1 from repertoire_results a join repertoire_results b using(model)
  where a.scenario='member' and b.scenario='voice_revoked'
  and (a.snapshot->>'targetFiles')::int>(b.snapshot->>'targetFiles')::int) then
  raise exception 'Voice-group revocation was not exercised'; end if;
 if exists(select 1 from repertoire_results a join repertoire_results b using(model)
  where a.scenario='member' and b.scenario in ('member_restored','member_after_denials') and a.snapshot<>b.snapshot) then
  raise exception 'Restored caller reused a denial/other caller result'; end if;
end $equivalence$;
select 'REPERTOIRE_PLAN_CACHE|PASS|exact_sets_16_states_same_prepared_backend';
do $grants$
declare f record;
begin
 set local role authenticated;
 begin perform 1 from private.current_active_membership();
  raise exception 'Internal membership helper became callable'; exception when insufficient_privilege then null; end;
 reset role;
 set local role anon;
 for f in select unnest(array[${names.map((n) => `'${n}'`).join(",")}]) as name loop
  begin execute format('select 1 from private.%I()',f.name);
   raise exception 'Anonymous helper execution allowed'; exception when insufficient_privilege then null; end;
 end loop;
 reset role;
end $grants$;
select 'REPERTOIRE_PLAN_CACHE|PASS|anonymous_and_internal_execute_denied';
deallocate repertoire_cached_read;
-- Restore state after the denial matrix before measuring the two shapes.
update public.ensembles set status='active' where id='7a300000-0000-4000-8000-000000000001';
`;
// The fixture transaction rolls back functions, synthetic data and prepared work.
const restoreSql = `do $$ declare f record; original text; begin for f in select * from repertoire_definitions loop
 original:=substr(f.prosrc,length(E'\\nBEGIN\\n RETURN QUERY\\n')+1,length(f.prosrc)-length(E'\\nBEGIN\\n RETURN QUERY\\n')-length(E'\\nEND;\\n'));
 execute replace(replace(f.definition,'LANGUAGE plpgsql','LANGUAGE sql'),f.prosrc,original);
end loop; end $$;`;
const applySql = "do $$ declare f record; begin for f in select * from repertoire_definitions loop execute f.definition; end loop; end $$;";
const output = runLocalPsql(sql + restoreSql + diagnostic + applySql + diagnostic + "\nrollback;", container);
const captures = output.split(/\r?\n/u).filter((line) => line.startsWith('{"capturedAt"')).map(JSON.parse);
assert.equal(captures.length, 2);
const summaries = ["measure_maps_member_projection", "piece_files_musicxml_member_projection"].map((shape) => {
  const samples = captures.map((capture) => capture.plans.filter((p) => p.mode === "authenticated_member" && p.shape === shape && p.attempt > 1).map((p) => p.executionMs).sort((a,b) => a-b));
  const medians = samples.map((s) => (s[2]+s[3])/2);
  assert.ok(medians[1] < medians[0] * 0.85, `${shape} did not improve by at least 15%: ${medians}`);
  return { shape, sqlMedianMs: medians[0], cachedPlanMedianMs: medians[1], samplesPerModel: samples[0].length };
});
const markers = output.split(/\r?\n/u).filter((line) => line.startsWith("REPERTOIRE_PLAN_CACHE|PASS|"));
assert.equal(markers.length, 2);
console.log(markers.join("\n"));
console.log(`REPERTOIRE_PLAN_CACHE|PASS|nested_shape_execution|${JSON.stringify(summaries)}`);
// Optional local, sanitized evidence. No credentials, claims or row values.
const evidence = process.argv.find((arg) => arg.startsWith("--evidence="))?.slice(11);
if (evidence) writeFileSync(evidence, JSON.stringify({ summaries, captures }, null, 2) + "\n", { flag: "wx" });
