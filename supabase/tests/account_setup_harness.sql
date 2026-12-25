-- Runs after the shared invitation fixtures, inside rollback.
-- The reviewed SECURITY DEFINER RPC returns only the current caller's boolean.
-- Neither anonymous callers nor direct private helpers expose credential state.
do $$
begin
  if not pg_catalog.has_function_privilege('authenticated', 'public.current_user_has_password()', 'EXECUTE')
    or not pg_catalog.has_function_privilege(
      'phase3_control_plane_owner',
      'private.membership_setup_allows_access(text,text)',
      'EXECUTE'
    )
    or not exists (
      select 1
      from pg_catalog.pg_proc as function_row
      where function_row.oid =
        'private.membership_setup_allows_access(text,text)'::regprocedure
        and function_row.proowner = 'phase3_authorization_owner'::regrole
        and not function_row.prosecdef
        and function_row.provolatile = 'i'
        and function_row.proconfig @> array['search_path=""']::text[]
    )
    or exists (
      select 1 from (values ('public'), ('anon'), ('service_role')) as client(role_name)
      where pg_catalog.has_function_privilege(client.role_name, 'public.current_user_has_password()', 'EXECUTE')
    ) or exists (
      select 1
      from (values ('public'), ('anon'), ('authenticated'), ('service_role')) as client(role_name)
      cross join (values
        ('private.account_has_chosen_password(uuid)'),
        ('private.membership_setup_allows_access(text,text)'),
        ('private.mark_password_setup_completed()'),
        ('private.complete_setup_after_password_change()'),
        ('private.require_password_for_onboarded_membership()')
      ) as helper(signature)
      where pg_catalog.has_function_privilege(client.role_name, helper.signature, 'EXECUTE')
    ) then
    raise exception 'Credential RPC or trigger privileges drifted';
  end if;
end;
$$;
set local role anon;
select set_config('request.jwt.claims', '{}', true);
do $$ begin
  begin
    perform public.current_user_has_password();
    raise exception 'Anonymous caller read credential state';
  exception when insufficient_privilege then null; end;
end; $$;
set local role authenticated;
do $$ begin
  if public.current_user_has_password() then
    raise exception 'Missing caller identity returned a password';
  end if;
end; $$;
select set_config('request.jwt.claims', '{"sub":"0aa10000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ begin
  if public.current_user_has_password() then
    raise exception 'Passwordless caller inherited another identity credential state';
  end if;
  begin
    perform private.account_has_chosen_password('0aa10000-0000-4000-8000-000000000002');
    raise exception 'Caller inspected another identity credential state';
  exception when insufficient_privilege then null; end;
  begin
    perform encrypted_password from auth.users
    where id = '0aa10000-0000-4000-8000-000000000002';
    raise exception 'Caller read private Auth credential data';
  exception when insufficient_privilege then null; end;
end; $$;
select 'ACCOUNT_SETUP|PASS|credential_rpc_boundary';
set local role supabase_admin;

-- Reproduce GoTrue signupVerify: an unconfirmed invited identity receives a
-- random password, then email confirmation and a stale provider-metadata save.
-- None of these writes means that the recipient chose a password.
update auth.users set invited_at = now(), email_confirmed_at = null
where id = '0aa10000-0000-4000-8000-000000000003';
set local role supabase_auth_admin;
update auth.users set encrypted_password = 'gotrue-random-invitation-password'
where id = '0aa10000-0000-4000-8000-000000000003';
update auth.users set email_confirmed_at = now(),
  raw_app_meta_data = '{"provider":"email","providers":["email"]}'
where id = '0aa10000-0000-4000-8000-000000000003';
set local role supabase_admin;
update public.choir_invitations set requires_password_setup = false
where id = '0aa30000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"0aa10000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$
declare needs_setup boolean;
begin
  if public.current_user_has_password() then raise exception 'Temporary invitation password skipped setup'; end if;
  select requires_password_setup into needs_setup from public.accept_member_invitation('0aa30000-0000-4000-8000-000000000003');
  if not needs_setup then raise exception 'Passwordless acceptance skipped setup'; end if;
  if not private.has_org_capability(
       'content_read'
     )
     or not private.has_ensemble_membership(
       '0aa40000-0000-4000-8000-00000000000a'
     ) then
    raise exception 'Accepted admin invitation lost its intentional authority';
  end if;
  begin
    perform public.complete_account_setup_state('0aa20000-0000-4000-8000-000000000003', 'Singer');
    raise exception 'Completed without a password';
  exception when check_violation then null; end;
  begin
    perform public.complete_recovered_account_setup_state();
    raise exception 'Recovered without a password';
  exception when check_violation then null; end;
end;
$$;
select 'ACCOUNT_SETUP|PASS|credential_authority';

-- Simulate Auth saving a password followed by the browser disappearing: there
-- is deliberately no complete_account_setup_state call after this update.
set local role supabase_auth_admin;
update auth.users set encrypted_password = 'local-test-password-hash'
where id = '0aa10000-0000-4000-8000-000000000003';
-- A subsequent provider metadata write must not erase a genuine completion.
update auth.users set raw_app_meta_data = '{"provider":"email","providers":["email"]}'
where id = '0aa10000-0000-4000-8000-000000000003';
set local role supabase_admin;
do $$
begin
  if not exists (select 1 from public.organization_memberships
    where id = '0aa20000-0000-4000-8000-000000000003' and account_setup_status = 'ready') then
    raise exception 'Interrupted password update left setup required';
  end if;
end;
$$;
set local role authenticated;
do $$
declare needs_setup boolean;
begin
  select requires_password_setup into needs_setup from public.accept_member_invitation('0aa30000-0000-4000-8000-000000000003');
  if needs_setup then raise exception 'Spent invitation retained stale setup requirement'; end if;
end;
$$;
select 'ACCOUNT_SETUP|PASS|atomic_password_completion';

-- Saving a password must not accept an unrelated invitation or skip naming.
set local role supabase_admin;
update public.organization_memberships set account_setup_status = 'setup_required', display_name = null
where id = '0aa20000-0000-4000-8000-000000000002';
set local role supabase_auth_admin;
update auth.users set encrypted_password = 'local-test-another-hash'
where id = '0aa10000-0000-4000-8000-000000000002';
set local role supabase_admin;
do $$
begin
  if not exists (select 1 from public.organization_memberships where id = '0aa20000-0000-4000-8000-000000000004' and status = 'pending' and account_setup_status = 'invited') then
    raise exception 'Password update accepted another user''s invitation';
  end if;
  if not exists (select 1 from public.organization_memberships where id = '0aa20000-0000-4000-8000-000000000002' and account_setup_status = 'setup_required') then
    raise exception 'Missing display name was ignored';
  end if;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"0aa10000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select public.complete_account_setup_state('0aa20000-0000-4000-8000-000000000002', 'Named Singer');
do $$
begin
  begin
    perform public.complete_account_setup_state('0aa20000-0000-4000-8000-000000000003', 'Foreign');
    raise exception 'Foreign membership was edited';
  exception when insufficient_privilege then null; end;
end;
$$;
set local role supabase_admin;
do $$
begin
  if pg_catalog.has_function_privilege('anon', 'public.current_user_has_password()', 'EXECUTE')
    or pg_catalog.has_function_privilege('authenticated', 'private.complete_setup_after_password_change()', 'EXECUTE') then
    raise exception 'Credential helper or trigger grants are too broad';
  end if;
end;
$$;
select 'ACCOUNT_SETUP|PASS|name_and_membership_boundaries';

-- Admin createUser without a password generates a random bootstrap hash. Neither
-- that hash nor forged user_metadata may turn setup into a completed account.
insert into auth.users(id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('0aa10000-0000-4000-8000-000000000008', 'setup-bootstrap@example.invalid',
  'random-bootstrap-hash', '{"password_setup_completed":false}', '{"password_setup_completed":true}');
insert into public.organization_memberships(id, user_id,
  email_normalized, display_name, role, status, onboarding_method, account_setup_status)
values ('0aa20000-0000-4000-8000-000000000008',
  '0aa10000-0000-4000-8000-000000000008', 'setup-bootstrap@example.invalid',
  'Bootstrap Singer', 'admin', 'active', 'admin_created', 'ready');
insert into public.pieces (id, title, slug)
values ('0aa50000-0000-4000-8000-000000000008',
  'Setup-gated piece', 'setup-gated-piece');
insert into public.calendar_subscription_tokens (organization_membership_id, token_hash, token_ciphertext
) values (
  '0aa20000-0000-4000-8000-000000000008',
  repeat('8', 64), repeat('c', 80)
);

create or replace function pg_temp.assert_incomplete_choir_denied(
  expected_setup_status text
)
returns void
language plpgsql
set search_path = ''
as $assertion$
declare
  storage_scopes jsonb;
begin
  if not private.has_active_membership()
     or (select count(*) from public.choir
         where id = '00000000-0000-0000-0000-000000000001') <> 1
     or (select count(*) from public.organization_memberships
         where id = '0aa20000-0000-4000-8000-000000000008'
           and account_setup_status = expected_setup_status) <> 1 then
    raise exception 'Minimum account-setup context was denied for %',
      expected_setup_status;
  end if;

  if private.has_org_role(array['admin']
     )
     or private.has_org_capability(
       'membership_administration'
     )
     or exists (
       select 1 from public.pieces
       where id = '0aa50000-0000-4000-8000-000000000008'
     )
     or exists (
       select 1 from public.organization_settings
       where id = '00000000-0000-0000-0000-000000000001'
     )
     or exists (
       select 1
       from public.get_calendar_subscription_token(
         '0aa20000-0000-4000-8000-000000000008'
       )
     ) then
    raise exception 'Incomplete % account retained choir read access',
      expected_setup_status;
  end if;

  select scopes into storage_scopes
  from private.current_storage_read_scopes();
  if pg_catalog.jsonb_array_length(storage_scopes->'memberships') <> 0
     or pg_catalog.jsonb_array_length(storage_scopes->'participants') <> 0 then
    raise exception 'Incomplete % account retained Storage scopes',
      expected_setup_status;
  end if;

  begin
    perform public.revoke_calendar_subscription_token(
      '0aa20000-0000-4000-8000-000000000008'
    );
    raise exception 'Incomplete % account revoked a calendar token',
      expected_setup_status;
  exception when insufficient_privilege then null;
  end;
end;
$assertion$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"0aa10000-0000-4000-8000-000000000008","role":"authenticated"}', true);
do $$
begin
  if public.current_user_has_password() then raise exception 'Bootstrap password mistaken for chosen password'; end if;
  if not exists (select 1 from public.organization_memberships where id = '0aa20000-0000-4000-8000-000000000008' and account_setup_status = 'setup_required') then
    raise exception 'Direct creation skipped password setup';
  end if;
  -- Keep only what /account-setup needs: the active Organization and the
  -- caller's own membership remain readable. Choir roles, content, Storage
  -- scopes, and privileged operations all fail closed until completion.
  perform pg_temp.assert_incomplete_choir_denied('setup_required');
  begin
    perform public.approve_member_with_ensemble_assignments(
      '0aa20000-0000-4000-8000-000000000006',
      'member', '[]'::jsonb, false, null, 'Denied'
    );
    raise exception 'Incomplete admin-created account performed member administration';
  exception when insufficient_privilege then null;
  end;
end;
$$;
set local role supabase_admin;
do $$ begin
  if exists (
    select 1 from public.calendar_subscription_tokens
    where organization_membership_id =
      '0aa20000-0000-4000-8000-000000000008'
      and revoked_at is not null
  ) then
    raise exception 'Denied setup-required revoke changed the token';
  end if;
end; $$;
update public.organization_memberships
set account_setup_status = 'delivery_failed'
where id = '0aa20000-0000-4000-8000-000000000008';
set local role authenticated;
select pg_temp.assert_incomplete_choir_denied('delivery_failed');
set local role supabase_admin;
update public.organization_memberships
set account_setup_status = 'invited'
where id = '0aa20000-0000-4000-8000-000000000008';
set local role authenticated;
select pg_temp.assert_incomplete_choir_denied('invited');
set local role supabase_admin;
do $$ begin
  if exists (
    select 1 from public.calendar_subscription_tokens
    where organization_membership_id =
      '0aa20000-0000-4000-8000-000000000008'
      and revoked_at is not null
  ) then
    raise exception 'Denied incomplete-account revoke changed the token';
  end if;
end; $$;
update public.organization_memberships
set account_setup_status = 'delivery_failed'
where id = '0aa20000-0000-4000-8000-000000000008';
select 'ACCOUNT_SETUP|PASS|choir_authority_setup_gate';
-- Legacy direct accounts have no marker; the unfinished creation record is
-- the conservative fallback. Clearing only app_metadata cannot bypass it.
update auth.users set raw_app_meta_data = '{}' where id = '0aa10000-0000-4000-8000-000000000008';
insert into public.choir_invitations(id, auth_user_id, email_normalized,
  display_name, intended_role, onboarding_method, delivery_kind, delivery_status,
  requires_password_setup, invited_by, accepted_at)
values ('0aa30000-0000-4000-8000-000000000008',
  '0aa10000-0000-4000-8000-000000000008', 'setup-bootstrap@example.invalid',
  'Bootstrap Singer', 'member', 'admin_created', 'recovery', 'sent', true,
  '0aa10000-0000-4000-8000-000000000001', now());
set local role authenticated;
do $$ begin
  if public.current_user_has_password() then raise exception 'Legacy bootstrap password mistaken for chosen password'; end if;
end; $$;
set local role supabase_auth_admin;
update auth.users set encrypted_password = 'chosen-password-hash' where id = '0aa10000-0000-4000-8000-000000000008';
set local role authenticated;
do $$ begin
  if not public.current_user_has_password() then raise exception 'Chosen password not recorded'; end if;
  if not exists (select 1 from public.organization_memberships where id = '0aa20000-0000-4000-8000-000000000008' and account_setup_status = 'ready') then
    raise exception 'Direct account did not complete after password change';
  end if;
  if not private.has_org_capability(
       'membership_administration'
     )
     or not exists (
       select 1 from public.pieces
       where id = '0aa50000-0000-4000-8000-000000000008'
     )
     or (select count(*) from public.organization_settings
         where id = '00000000-0000-0000-0000-000000000001') <> 1
     or (select count(*)
         from public.get_calendar_subscription_token(
           '0aa20000-0000-4000-8000-000000000008'
         )) <> 1
     or not public.revoke_calendar_subscription_token(
       '0aa20000-0000-4000-8000-000000000008'
     ) then
    raise exception 'Completed admin-created account did not regain choir access';
  end if;
end; $$;
select 'ACCOUNT_SETUP|PASS|bootstrap_password_and_metadata';
