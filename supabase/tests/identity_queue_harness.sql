\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
declare routine regprocedure;
begin
  if to_regprocedure('public.get_auth_identity_deletion_queue_health(uuid)') is not null
    or to_regprocedure('public.reset_auth_identity_deletion_job(uuid,uuid)') is not null
    then raise exception 'An operator endpoint remains exposed'; end if;
  foreach routine in array array[
    'private.reconcile_orphaned_auth_identities()'::regprocedure,
    'private.auth_identity_deletion_queue_health()'::regprocedure,
    'private.auth_identity_deletion_blocker(uuid)'::regprocedure,
    'private.record_self_account_deletion_request(uuid,jsonb)'::regprocedure
  ] loop
    if has_function_privilege('authenticated',routine,'execute')
      or has_function_privilege('anon',routine,'execute')
      or has_function_privilege('service_role',routine,'execute')
      or not exists(select from pg_proc where oid=routine and prosecdef
        and proowner='choirspace_identity_owner'::regrole and 'search_path=""'=any(proconfig))
      then raise exception 'Unexpected execution path for %',routine; end if;
  end loop;
  foreach routine in array array[
    'public.get_auth_identity_deletion_dry_run_summary()'::regprocedure,
    'public.claim_auth_identity_deletion_batch(integer)'::regprocedure,
    'public.enqueue_orphaned_auth_identity(uuid)'::regprocedure,
    'public.revalidate_auth_identity_deletion_claim(uuid,uuid)'::regprocedure,
    'public.record_auth_identity_deletion_result(uuid,uuid,text,text)'::regprocedure
  ] loop
    if has_function_privilege('authenticated',routine,'execute')
      or has_function_privilege('anon',routine,'execute')
      or not has_function_privilege('service_role',routine,'execute')
      then raise exception 'Wrong worker grant for %',routine; end if;
  end loop;
  if exists(select from pg_roles where rolname='choirspace_identity_owner' and (rolcanlogin or rolsuper))
    or exists(select from pg_auth_members where roleid='choirspace_identity_owner'::regrole
      and member in ('authenticated'::regrole,'anon'::regrole,'service_role'::regrole))
    or has_table_privilege('authenticated','private.auth_identity_evaluation_queue','select,update,insert,delete')
    then raise exception 'Identity queue or role is exposed'; end if;

  if (select count(*) from cron.job where jobname='reconcile-orphaned-auth-identities'
      and command='select private.reconcile_orphaned_auth_identities();'
      and schedule='0 2 * * *' and username='postgres')<>1
    or exists(select from cron.job where command ~* 'claim_auth_identity_deletion|delete from auth\.users|platform_|commercial_')
    then raise exception 'Unexpected scheduling of identity reconciliation or deletion'; end if;
end $$;
select 'IDENTITY_QUEUE|PASS|private reconciliation, worker-only RPC grants and no operator routes';

insert into auth.users(id,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select ('9deb0000-0000-4000-8000-00000000000'||i)::uuid, 'queue-'||i||'@example.invalid',
  'fixture-password-hash','{}','{}', case when i=1 then now() else now()-interval '90 days' end, now()
from generate_series(1,5) i;
insert into public.choir_invitations(email_normalized,intended_role,onboarding_method,auth_user_id,expires_at)
values ('queue-2@example.invalid','member','admin_invite',null,now()+interval '1 day'),
  ('queue-3@example.invalid','member','admin_invite','9deb0000-0000-4000-8000-000000000003',now()+interval '1 day');

do $$
declare report record;
begin
  select * into report from private.reconcile_orphaned_auth_identities();
  if report.enqueued_count<2 or report.blocked_count<2
    or (select count(*) from private.auth_identity_evaluation_queue
      where user_id::text like '9deb0000-%' and status='pending') <> 2
    or exists(select from private.auth_identity_evaluation_queue where user_id in
      ('9deb0000-0000-4000-8000-000000000001','9deb0000-0000-4000-8000-000000000002',
       '9deb0000-0000-4000-8000-000000000003'))
    or private.auth_identity_deletion_blocker('9deb0000-0000-4000-8000-000000000001') is distinct from 'identity_grace_period'
    or private.auth_identity_deletion_blocker('9deb0000-0000-4000-8000-000000000003') is distinct from 'open_invitation'
    then raise exception 'Identity eligibility drifted. Counts %', report; end if;
  select * into report from private.reconcile_orphaned_auth_identities();
  if report.already_queued_count<2 or report.enqueued_count<>0
    then raise exception 'Reconciliation duplicated jobs'; end if;
end $$;
select 'IDENTITY_QUEUE|PASS|grace period, open invitations by address and ID, orphan discovery and retry';

update private.auth_identity_evaluation_queue
set status='failed',attempt_count=private.auth_identity_deletion_max_attempts(),last_result_code='fixture_failure'
where user_id='9deb0000-0000-4000-8000-000000000005';
do $$
declare report record;
begin
  select * into report from private.reconcile_orphaned_auth_identities();
  if report.health_state is distinct from 'exhausted_jobs_present' or report.health_warning_recorded is not true
    or not exists(select from private.identity_audit_events where action='platform.auth_identity_deletion_health_warning'
      and metadata->>'health_state'='exhausted_jobs_present' and metadata::text not like '%example.invalid%')
    or not exists(select from private.auth_identity_evaluation_queue where user_id='9deb0000-0000-4000-8000-000000000005'
      and status='failed' and attempt_count=private.auth_identity_deletion_max_attempts())
    or (select count(*) from auth.users where id::text like '9deb0000-%')<>5
    then raise exception 'Health observation silently retried a job or deleted an account'; end if;
end $$;
select 'IDENTITY_QUEUE|PASS|observation reports failed jobs without retry or account removal';
rollback;
