-- Included inside a rolled-back local transaction by the Node harness.
set local statement_timeout = '120s';

do $$
begin
  if has_function_privilege('anon', 'public.storage_janitor_current_references()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.storage_janitor_current_references()', 'EXECUTE')
    or has_function_privilege('anon', 'private.storage_janitor_current_references()', 'EXECUTE')
    or has_function_privilege('authenticated', 'private.storage_janitor_current_references()', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.storage_janitor_current_references()', 'EXECUTE') then
    raise exception 'Unexpected reference reader grants';
  end if;
  if (select prosecdef from pg_proc where oid='public.storage_janitor_current_references()'::regprocedure)
    or has_schema_privilege('phase3_storage_owner','private','CREATE')
    or has_schema_privilege('service_role','private','USAGE') then
    raise exception 'Public definer or retained CREATE privilege';
  end if;
  raise notice 'JANITOR_REFERENCES|PASS|service_only_invoker_and_grant_cleanup';
end $$;

-- Ordinary Auth roles cannot invoke either surface, even with forged claims.
set local request.jwt.claims = '{"role":"service_role"}';
set local role authenticated;
do $$ begin
  perform public.storage_janitor_current_references();
  raise exception 'Authenticated user invoked service reader';
exception when insufficient_privilege then null; end $$;
reset role;
set local role anon;
do $$ begin
  perform public.storage_janitor_current_references();
  raise exception 'Anonymous caller invoked service reader';
exception when insufficient_privilege then null; end $$;
reset role;
set local request.jwt.claims = '{}';
set local role service_role;
do $$ begin
  perform public.storage_janitor_current_references();
  raise exception 'Missing service claims accepted';
exception when insufficient_privilege then null; end $$;
reset role;

-- Avoid application triggers while constructing hostile catalog fixtures.
-- These synthetic rows and replication setting never leave the transaction.
set local session_replication_role = replica;

insert into public.piece_files(id,file_type,title,storage_path)
select ('7a610000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid, 'pdf', 'Janitor fixture', 'janitor-live/' || i
 from generate_series(1,1001) as i;
insert into private.storage_object_bindings(
  bucket_id,object_name,resource_kind,resource_id,state,is_legacy,object_size_bytes,finalized_at
)
select 'choir-files', storage_path,'piece_file',id,'finalized',true,123,now()
 from public.piece_files where storage_path like 'janitor-live/%';

create function pg_temp.janitor_fixture_rows() returns setof jsonb language sql as $$
  select entry from jsonb_array_elements(public.storage_janitor_current_references()->'references') entry
  where entry->>'identity_sha256' in (
    select encode(extensions.digest(convert_to('choir-files','UTF8')||decode('00','hex')
      ||convert_to('janitor-live/'||i,'UTF8'),'sha256'),'hex') from generate_series(1,1001)i
  );
$$;
grant execute on function pg_temp.janitor_fixture_rows() to service_role;
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;
do $$ declare snapshot jsonb; begin
  snapshot := public.storage_janitor_current_references();
  if (snapshot->>'reference_count')::int <> jsonb_array_length(snapshot->'references') then
    raise exception 'Incomplete snapshot';
  end if;
  if (select count(*) from pg_temp.janitor_fixture_rows()) <> 1001
    or (select count(*) from pg_temp.janitor_fixture_rows() r where (r->>'binding_matches')::boolean) <> 1001 then
    raise exception 'Reference snapshot truncated or binding check failed';
  end if;
  if snapshot::text like '%janitor-live/%' then raise exception 'Raw object keys leaked'; end if;
  raise notice 'JANITOR_REFERENCES|PASS|complete_snapshot_above_rest_row_cap_and_hashed_keys';
end $$;
reset role;

-- Exact key, resource kind, resource ID and lifecycle checks are independent.
update private.storage_object_bindings set object_name='janitor-live/moved'
  where object_name='janitor-live/1';
update private.storage_object_bindings set resource_id='7a610000-0000-4000-8000-000000001001'
  where object_name='janitor-live/2';
update private.storage_object_bindings set resource_kind='piece_reference_recording'
  where object_name='janitor-live/3';
update private.storage_object_bindings set state='retired' where object_name='janitor-live/4';
delete from private.storage_object_bindings where object_name='janitor-live/5';
set local role service_role;
do $$ begin
  if (select count(*) from pg_temp.janitor_fixture_rows() r where not (r->>'binding_matches')::boolean) <> 5 then
    raise exception 'Mismatched or missing finalized binding accepted';
  end if;
  raise notice 'JANITOR_REFERENCES|PASS|key_kind_resource_state_and_missing_binding_denials';
end $$;
reset role;

-- A replacement/removal follows the live references, not yesterday's keys.
update public.piece_files set storage_path='janitor-live/replacement'
  where storage_path='janitor-live/1001';
update private.storage_object_bindings set object_name='janitor-live/replacement'
  where object_name='janitor-live/1001';
delete from public.piece_files where storage_path='janitor-live/1000';
set local role service_role;
do $$ declare snapshot jsonb; replacement text; begin
  snapshot := public.storage_janitor_current_references();
  replacement := encode(extensions.digest(convert_to('choir-files','UTF8')||decode('00','hex')
    ||convert_to('janitor-live/replacement','UTF8'),'sha256'),'hex');
  if (select count(*) from pg_temp.janitor_fixture_rows()) <> 999
    or not exists(select 1 from jsonb_array_elements(snapshot->'references') r
      where r->>'identity_sha256'=replacement and (r->>'binding_matches')::boolean) then
    raise exception 'Live replacement/removal was not reflected';
  end if;
  raise notice 'JANITOR_REFERENCES|PASS|live_replacement_and_removal';
end $$;
reset role;

-- Bound overflow is a hard error, never a silently truncated reference set.
insert into public.piece_files(id,file_type,title,storage_path)
select ('7a620000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid, 'pdf', 'Overflow fixture', 'janitor-overflow/' || i
 from generate_series(1,10001) as i;
set local role service_role;
do $$ begin
  perform public.storage_janitor_current_references();
  raise exception 'Reference bound was not enforced';
exception when program_limit_exceeded then
  raise notice 'JANITOR_REFERENCES|PASS|reference_bound_fails_closed';
end $$;
reset role;
