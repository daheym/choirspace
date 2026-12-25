import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertLocalMigrationHistory, localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";

const container = localDatabaseContainer();
assertLocalMigrationHistory(container);
// Reuse the existing rolled-back exact-Ensemble actors, before any content fixtures.
const fixture = readFileSync("supabase/tests/phase6_5g_practice_learning_harness.sql", "utf8").split("insert into public.pieces (")[0];
assert(fixture.includes("insert into public.ensemble_memberships"));
const ensembleA = "65300000-0000-4000-8000-000000000001";
const ensembleA2 = "65300000-0000-4000-8000-000000000002";
const ensembleB = "65300000-0000-4000-8000-000000000003";
const actor = suffix => `reset role; select set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-${suffix.padStart(12, "0")}","role":"authenticated"}', true); set local role authenticated;`;
const insert = (ensemble) => `insert into public.guided_practice_settings (ensemble_id,settings) values ('${ensemble}', '{"test":true}')`;
const sql = `${fixture}
create function pg_temp.expect_denied(statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when insufficient_privilege or check_violation or foreign_key_violation then return;
  end;
  raise exception 'Expected denial: %', statement;
end; $$;

${actor("1")}
${insert(ensembleA)};
${insert(ensembleA2)};
update public.guided_practice_settings set settings = '{"updated":true}' where ensemble_id = '${ensembleA}';
do $$ begin
  if (select count(*) from public.guided_practice_settings where ensemble_id in ('${ensembleA}','${ensembleA2}')) <> 2
    or not exists (select 1 from public.guided_practice_settings where settings = '{"updated":true}') then
    raise exception 'Owner save/read failed';
  end if;
end; $$;
select pg_temp.expect_denied($test$${insert('00000000-0000-4000-8000-000000000099')}$test$);
select pg_temp.expect_denied($test$update public.guided_practice_settings set ensemble_id='00000000-0000-4000-8000-000000000099' where ensemble_id='${ensembleA}'$test$);

${actor("6")}
select pg_temp.expect_denied($test$${insert(ensembleB)}$test$);
do $$ begin
  if exists (select 1 from public.guided_practice_settings) then raise exception 'Inactive member read'; end if;
end; $$;

${actor("2")}
do $$ declare changed integer; begin
  if (select count(*) from public.guided_practice_settings) <> 1 then raise exception 'Member must see only own Ensemble'; end if;
  update public.guided_practice_settings set settings='{}';
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Member write allowed'; end if;
end; $$;
select pg_temp.expect_denied($test$${insert(ensembleA2)}$test$);
select pg_temp.expect_denied($test$delete from public.guided_practice_settings$test$);

reset role;
update public.organization_memberships set role='admin' where id='65200000-0000-4000-8000-000000000007';
${actor("7")}
do $$ declare changed integer; begin
  update public.guided_practice_settings set settings='{"admin":true}' where ensemble_id='${ensembleA}';
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Admin update failed'; end if;
end; $$;
select pg_temp.expect_denied($test$update public.guided_practice_settings set settings='[]' where ensemble_id='${ensembleA}'$test$);
select pg_temp.expect_denied($test$${insert('00000000-0000-4000-8000-000000000099')}$test$);

reset role;
select set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000099","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if exists (select 1 from public.guided_practice_settings) then raise exception 'Unrelated actor read'; end if;
end; $$;
select pg_temp.expect_denied($test$${insert(ensembleA)}$test$);

reset role;
set local role anon;
select pg_temp.expect_denied($test$select * from public.guided_practice_settings$test$);
select pg_temp.expect_denied($test$${insert(ensembleA)}$test$);
reset role;
rollback;
select 'GUIDED_SETTINGS|PASS|owner_admin_member_anonymous_outsider_cross_ensemble';
`;
console.log(runLocalPsql(sql, container).trim().split("\n").filter(line => line.startsWith("GUIDED_SETTINGS|")).join("\n"));
