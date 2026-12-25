\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- These addresses, users and records are generated for this transaction only.
create function pg_temp.fixture(kind integer, n integer) returns uuid
language sql immutable set search_path = '' as $$
  select ('9dea000' || kind || '-0000-4000-8000-00000000000' || n)::uuid
$$;
grant execute on function pg_temp.fixture(integer,integer) to authenticated;

insert into public.choir(id,slug,name,status)
values ('00000000-0000-0000-0000-000000000001','choirspace','Choirspace','active')
on conflict (id) do nothing;
insert into public.organization_settings(id, organization_name, is_active)
select id, name, true from public.choir on conflict (id) do nothing;
insert into auth.users(id,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select pg_temp.fixture(1,i), 'privacy-'||i||'@example.invalid','fixture-password-hash',
  '{"password_setup_completed":true}'::jsonb,'{}'::jsonb, now()-interval '30 days', now()
from generate_series(1,7) i;
insert into public.organization_memberships(id,user_id,email_normalized,display_name,role,
  status,approved_at,onboarding_method,account_setup_status)
select pg_temp.fixture(2,i),pg_temp.fixture(1,i),'privacy-'||i||'@example.invalid','Participant '||i,
  member_role,'active',now(),'admin_created','ready'
from (values (1,'owner'),(2,'admin'),(3,'member'),(4,'member'),(5,'member'),(6,'owner')) users(i,member_role);
insert into public.ensembles(id,name,status,sort_order) values (pg_temp.fixture(3,1),'Privacy','active',1);
insert into public.voice_groups(id,ensemble_id,name,short_name,sort_order,is_active)
values (pg_temp.fixture(3,2),pg_temp.fixture(3,1),'Mezzo','M',1,true);
insert into public.ensemble_memberships(organization_membership_id,ensemble_id,voice_group_id)
select pg_temp.fixture(2,i),pg_temp.fixture(3,1),pg_temp.fixture(3,2) from generate_series(3,5) i;
insert into public.rehearsals(id,ensemble_id,starts_at,ends_at)
values (pg_temp.fixture(4,1),pg_temp.fixture(3,1), now()-interval '2 hours',now()-interval '1 hour');
insert into public.rehearsal_attendance(id,rehearsal_id,user_id,attended,note)
select pg_temp.fixture(4,i),pg_temp.fixture(4,1),pg_temp.fixture(1,i),i<>4,'Private note '||i
from generate_series(3,5) i;
insert into public.pieces(id,title,slug) values (pg_temp.fixture(5,1),'Privacy','privacy-check');
insert into public.user_piece_activity(user_id,piece_id)
select pg_temp.fixture(1,i),pg_temp.fixture(5,1) from generate_series(3,5) i;
insert into public.user_resource_activity(user_id,resource_type,resource_id,activity_type)
select pg_temp.fixture(1,i),'piece',pg_temp.fixture(5,1),'practice_piece_opened' from generate_series(3,5) i;
insert into public.user_activity_summary(user_id,last_meaningful_at,last_activity_type)
select pg_temp.fixture(1,i),now(),'practice_piece_opened' from generate_series(3,5) i;
insert into public.choir_invitations(id,email_normalized,display_name,intended_role,onboarding_method,
  auth_user_id,invited_by,expires_at)
select pg_temp.fixture(6,i),'privacy-'||i||'@example.invalid','Recipient '||i,'member','admin_invite',
  case when i<>7 then pg_temp.fixture(1,i) end, pg_temp.fixture(1,2), now()+interval '1 day'
from unnest(array[3,4,5,7]) i;
set constraints all immediate;

do $$
begin
  if has_function_privilege('anon','public.request_account_deletion()','execute')
    or has_function_privilege('service_role','public.request_account_deletion()','execute')
    or not has_function_privilege('authenticated','public.request_account_deletion()','execute')
    or exists (select from pg_proc where pronamespace='public'::regnamespace
      and (proname in ('self_leave_organization','self_remove_all_memberships')
        or (proname='request_account_deletion' and pronargs<>0)))
    or has_table_privilege('authenticated','private.account_deletion_requests','select,update,insert,delete')
    then raise exception 'Unexpected account deletion interface'; end if;
  begin
    set local role authenticated;
    perform public.request_account_deletion();
    raise exception 'Missing identity accepted';
  exception when insufficient_privilege then null;
  end;
  if exists (select from private.account_deletion_requests where user_id::text like '9dea0001-%')
    then raise exception 'Unauthenticated request changed state'; end if;
end $$;
select 'CHOIR_PRIVACY|PASS|anonymous, service and missing identity denied';

-- Exercise both owner cases with or without the historical replay fixture.
savepoint one_owner;
set local session_replication_role = replica;
update public.organization_memberships set role='member' where role='owner' and user_id<>pg_temp.fixture(1,1);
set local session_replication_role = origin;
select set_config('request.jwt.claim.sub', pg_temp.fixture(1,1)::text, true);
set local role authenticated;
do $$
begin
  if not exists (select from public.request_account_deletion()
    where outcome='blocked' and blocking_reason='sole_owner')
    then raise exception 'Sole active owner was allowed to leave'; end if;
end $$;
reset role;
do $$
begin
  if not exists (select from public.organization_memberships where user_id=pg_temp.fixture(1,1) and role='owner')
    or exists (select from private.account_deletion_requests where user_id=pg_temp.fixture(1,1))
    or exists (select from private.auth_identity_evaluation_queue where user_id=pg_temp.fixture(1,1))
    then raise exception 'Refused request wrote partial state'; end if;
end $$;
rollback to one_owner;
select 'CHOIR_PRIVACY|PASS|sole owner blocked atomically';

select set_config('request.jwt.claim.sub',pg_temp.fixture(1,3)::text,true);
set local role authenticated;
do $$
declare started timestamptz;
begin
  begin
    perform public.remove_organization_member(pg_temp.fixture(2,5));
    raise exception 'Member removed another user';
  exception when insufficient_privilege then null; end;
  if not exists (select from public.request_account_deletion()
    where outcome='account_deletion_requested' and blocking_reason is null)
    then raise exception 'Self deletion did not complete'; end if;
  select requested_at into started from public.current_account_deletion_state()
    where deletion_pending and status='pending';
  if started is null or exists(select from public.choir) or exists(select from public.ensembles)
    then raise exception 'Pending requester retained access or cannot see pending state'; end if;
  perform public.request_account_deletion();
  if not exists (select from public.current_account_deletion_state() where requested_at=started)
    then raise exception 'Retry changed initial request time'; end if;
end $$;
reset role;
select 'CHOIR_PRIVACY|PASS|member cannot remove peers, pending state survives retry and content access ends';

select set_config('request.jwt.claim.sub',pg_temp.fixture(1,2)::text,true);
set local role authenticated;
do $$
begin
  if (select deletion_pending from public.current_account_deletion_state())
    then raise exception 'Deletion status leaked'; end if;
  for i in 1..2 loop
    begin
      perform public.remove_organization_member(pg_temp.fixture(2,i));
      raise exception 'Administrator removed an owner or themselves';
    exception when insufficient_privilege then null; end;
  end loop;
  perform public.remove_organization_member(pg_temp.fixture(2,4));
  begin
    perform public.remove_organization_member(pg_temp.fixture(2,4));
    raise exception 'Removed membership could be removed twice';
  exception when no_data_found then null; end;
end $$;
reset role;
select 'CHOIR_PRIVACY|PASS|administrator removal checks, isolated status and repeat denial';

do $$
declare subject uuid;
begin
  for i in 3..4 loop
    subject := pg_temp.fixture(1,i);
    if exists(select from public.organization_memberships where user_id=subject)
      or exists(select from public.profiles where id=subject)
      or exists(select from public.ensemble_memberships where organization_membership_id=pg_temp.fixture(2,i))
      or exists(select from public.user_piece_activity where user_id=subject)
      or exists(select from public.user_resource_activity where user_id=subject)
      or exists(select from public.user_activity_summary where user_id=subject)
      or not exists(select from public.rehearsal_attendance where id=pg_temp.fixture(4,i)
        and user_id is null and membership_id is null and note is null and anonymized_at is not null
        and attended=(i=3) and voice_group_label_snapshot='Mezzo')
      or not exists(select from public.choir_invitations where id=pg_temp.fixture(6,i)
        and cancelled_at is not null and auth_user_id is null and pii_redacted_at is not null
        and display_name is null and email_normalized='redacted-'||id::text||'@redacted.invalid')
      or not exists(select from public.organization_audit_events where target_id=pg_temp.fixture(2,i)
        and action='organization.membership_removed' and metadata::text not like '%@example.invalid%')
      or private.auth_identity_deletion_blocker(subject) is not null
      then raise exception 'Incomplete privacy cleanup for subject %',i; end if;
  end loop;
  if not exists(select from public.organization_memberships where user_id=pg_temp.fixture(1,5))
    or not exists(select from public.profiles where id=pg_temp.fixture(1,5))
    or not exists(select from public.rehearsal_attendance where id=pg_temp.fixture(4,5)
      and user_id=pg_temp.fixture(1,5) and membership_id=pg_temp.fixture(2,5) and note='Private note 5')
    or not exists(select from public.user_piece_activity where user_id=pg_temp.fixture(1,5))
    or not exists(select from public.user_resource_activity where user_id=pg_temp.fixture(1,5))
    or not exists(select from public.user_activity_summary where user_id=pg_temp.fixture(1,5))
    or not exists(select from public.choir_invitations where id=pg_temp.fixture(6,5)
      and auth_user_id=pg_temp.fixture(1,5) and cancelled_at is null and pii_redacted_at is null)
    or private.auth_identity_deletion_blocker(pg_temp.fixture(1,5)) is distinct from 'membership_exists'
    then raise exception 'Unrelated member was affected'; end if;
  if (select count(*) from private.account_deletion_requests where user_id=pg_temp.fixture(1,3)
      and status='pending') <> 1
    or exists(select from private.account_deletion_requests where user_id=pg_temp.fixture(1,4))
    or (select count(*) from private.auth_identity_evaluation_queue where user_id=pg_temp.fixture(1,3)
      and status='pending' and eligible_after>now()) <> 1
    or not exists(select from private.identity_audit_events where action='platform.self_account_deletion_requested'
      and target_id=pg_temp.fixture(1,3) and metadata @> '{"attendance_rows_anonymized":1,"invitations_closed":1}'::jsonb)
    then raise exception 'Deletion request, queue, audit or grace period incorrect'; end if;
end $$;
select 'CHOIR_PRIVACY|PASS|personal data removed, totals retained and other participants untouched';

do $$
begin
  begin
    insert into public.organization_memberships(id,user_id,email_normalized,role,status,onboarding_method,account_setup_status)
    values (pg_temp.fixture(2,3),pg_temp.fixture(1,3),'privacy-3@example.invalid','member','pending','self_signup','ready');
    raise exception 'Pending requester allowed to rejoin';
  exception when sqlstate '55000' then
    if sqlerrm <> 'onboarding_identity_unavailable' then raise; end if;
  end;
  begin
    insert into public.choir_invitations(email_normalized,intended_role,onboarding_method)
    values ('privacy-3@example.invalid','member','admin_invite');
    raise exception 'Pending identity permitted to acquire a new invitation';
  exception when sqlstate '55000' then
    if sqlerrm <> 'onboarding_identity_unavailable' then raise; end if;
  end;
  begin
    delete from auth.users where id=pg_temp.fixture(1,5);
    raise exception 'Membership did not block deletion of an unrelated Auth identity';
  exception when foreign_key_violation then null; end;
end $$;
select 'CHOIR_PRIVACY|PASS|pending lock protects against relinking and deletion of members is blocked';

set local role authenticated;
do $$
declare changed integer;
begin
  begin
    update public.rehearsal_attendance set note='Re-identification attempt' where id=pg_temp.fixture(4,3);
    get diagnostics changed = row_count;
    if changed<>0 then raise exception 'Re-identification succeeded'; end if;
  exception when raise_exception then
    if sqlerrm <> 'Anonymized rehearsal attendance is historical and immutable' then raise; end if;
  end;
  begin
    update public.rehearsal_attendance set voice_group_label_snapshot='Forgery' where id=pg_temp.fixture(4,5);
    get diagnostics changed = row_count;
    if changed<>0 then raise exception 'Live attendance accepted a voice snapshot'; end if;
  exception when raise_exception then
    if sqlerrm <> 'A live rehearsal attendance row carries no voice snapshot' then raise; end if;
  end;
  if has_function_privilege('private.anonymize_organization_member_attendance(uuid,uuid)','execute')
    or has_function_privilege('private.delete_organization_member_activity(uuid)','execute')
    then raise exception 'Administrator can directly invoke private cleanup'; end if;
end $$;
reset role;
delete from auth.users where id=pg_temp.fixture(1,3);
do $$
begin
  if not exists(select from public.rehearsal_attendance where id=pg_temp.fixture(4,3)
      and voice_group_label_snapshot='Mezzo' and user_id is null and note is null and attended)
    or exists(select from private.account_deletion_requests where user_id=pg_temp.fixture(1,3))
    then raise exception 'Auth deletion lost anonymous attendance or retained the pending lock'; end if;
end $$;
select 'CHOIR_PRIVACY|PASS|immutable attendance survives Auth deletion';

set local role authenticated;
do $$
begin
  for i in 6..7 loop
    perform set_config('request.jwt.claim.sub',pg_temp.fixture(1,i)::text,true);
    if not exists(select from public.request_account_deletion() where outcome='account_deletion_requested')
      then raise exception 'Co-owner or invitation-only account cannot delete itself'; end if;
  end loop;
end $$;
reset role;
do $$
begin
  if not exists(select from public.organization_memberships where id=pg_temp.fixture(2,1) and role='owner')
    or exists(select from public.organization_memberships where id=pg_temp.fixture(2,6))
    or not exists(select from public.choir_invitations where id=pg_temp.fixture(6,7)
      and cancelled_at is not null and pii_redacted_at is not null and display_name is null)
    or not exists(select from public.choir_invitations where id=pg_temp.fixture(6,5) and cancelled_at is null)
    then raise exception 'Co-owner removal or invitation-only cleanup drifted'; end if;
end $$;
select 'CHOIR_PRIVACY|PASS|co-owner and invitation-only requests are scoped to the caller';
rollback;
