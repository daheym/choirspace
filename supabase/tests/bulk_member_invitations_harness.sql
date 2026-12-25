-- Appended to the rollback-only H2 fixture by bulk-member-invitations-check.
select set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.add_member_initial_ensemble(
  '72200000-0000-4000-8000-000000000007', '72300000-0000-4000-8000-000000000002', '72400000-0000-4000-8000-000000000002');
-- Repeated request must not overwrite the assignment or duplicate it.
select public.add_member_initial_ensemble(
  '72200000-0000-4000-8000-000000000007', '72300000-0000-4000-8000-000000000002', null);
set local role postgres;
do $$ begin
  if (select count(*) from public.ensemble_memberships where organization_membership_id = '72200000-0000-4000-8000-000000000007') <> 2 then
    raise exception 'Existing relationship lost or duplicate relationship created';
  end if;
  if not exists (select 1 from public.ensemble_memberships where organization_membership_id = '72200000-0000-4000-8000-000000000007'
      and ensemble_id = '72300000-0000-4000-8000-000000000002' and voice_group_id = '72400000-0000-4000-8000-000000000002') then
    raise exception 'Voice group not preserved';
  end if;
  if (select display_name from public.organization_memberships where id = '72200000-0000-4000-8000-000000000007') <> 'Existing' then
    raise exception 'Established name overwritten';
  end if;
  if has_table_privilege('service_role','public.organization_memberships','INSERT,UPDATE,DELETE') then
    raise exception 'Service membership writes widened';
  end if;
  if has_table_privilege('authenticated','public.bulk_member_operations','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'Client can access journal';
  end if;
  if has_function_privilege('anon','public.add_member_initial_ensemble(uuid,uuid,uuid)','EXECUTE')
    or has_function_privilege('service_role','public.add_member_initial_ensemble(uuid,uuid,uuid)','EXECUTE') then
    raise exception 'Unauthenticated privileged assignment';
  end if;
end $$;

set local role authenticated;
do $$ begin
  begin
    perform public.add_member_initial_ensemble(
      '72200000-0000-4000-8000-000000000007', '72300000-0000-4000-8000-000000000003', '72400000-0000-4000-8000-000000000002');
    raise exception 'Voice group from another ensemble allowed';
  exception when check_violation then null; end;
end $$;
set local role postgres;
select set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.add_member_initial_ensemble(
      '72200000-0000-4000-8000-000000000007', '72300000-0000-4000-8000-000000000002', null);
    raise exception 'Member voice/ensemble self-service allowed';
  exception when insufficient_privilege then null; end;
end $$;
set local role postgres;

insert into public.bulk_member_operations (id, actor_membership_id, rows) values
  ('72600000-0000-4000-8000-000000000001', '72200000-0000-4000-8000-000000000001', '[{}]'),
  ('72600000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-000000000001', '[{}]');
insert into public.bulk_member_operation_rows (operation_id, row_id, email_normalized, status) values
  ('72600000-0000-4000-8000-000000000001','1','test@example.invalid','processing');
do $$ begin
  begin
    insert into public.bulk_member_operation_rows (operation_id, row_id, email_normalized, status) values
      ('72600000-0000-4000-8000-000000000002','1','test@example.invalid','processing');
    raise exception 'Concurrent recipient delivery allowed';
  exception when unique_violation then null; end;
end $$;
select 'BULK_MEMBERS|PASS|additive idempotent assignments, retained names/voices, manager and ensemble boundaries, journal grants and delivery exclusion';

-- Atomic initialization, replay and rollback of incomplete initialization.
set local role service_role;
select public.start_bulk_member_operation('72600000-0000-4000-8000-000000000003', '72200000-0000-4000-8000-000000000001',
  '[{"id":"1","email":"journal@example.invalid"}]', '[{"id":"1","status":"queued"}]');
select public.start_bulk_member_operation('72600000-0000-4000-8000-000000000003', '72200000-0000-4000-8000-000000000001',
  '[{"id":"1","email":"journal@example.invalid"}]', '[{"id":"1","status":"queued"}]');
do $$ begin
  begin
    perform public.start_bulk_member_operation('72600000-0000-4000-8000-000000000003', '72200000-0000-4000-8000-000000000001',
      '[{"id":"1","email":"changed@example.invalid"}]', '[{"id":"1","status":"queued"}]');
    raise exception 'Changed replay accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.start_bulk_member_operation('72600000-0000-4000-8000-000000000004', '72200000-0000-4000-8000-000000000001',
      '[{"id":"1","email":"incomplete@example.invalid"}]', '[]');
    raise exception 'Incomplete initialization accepted';
  exception when invalid_parameter_value then null; end;
  if exists(select 1 from public.bulk_member_operations where id = '72600000-0000-4000-8000-000000000004') then
    raise exception 'Incomplete parent survived rollback';
  end if;
  if (select count(*) from public.bulk_member_operation_rows where operation_id = '72600000-0000-4000-8000-000000000003') <> 1 then
    raise exception 'Duplicate operation rows';
  end if;
end $$;
set local role postgres;
select 'BULK_MEMBERS|PASS|atomic initialization and immutable replay';
