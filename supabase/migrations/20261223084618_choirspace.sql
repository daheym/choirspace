-- Choirspace • empty, dedicated Supabase project (PostgreSQL 17)
-- Apply with Supabase migrations as postgres. The CLI runs each file atomically.
-- Do not apply to a shared project. Auth and Storage retain their managed tables.
SET LOCAL lock_timeout = '10s';
SET LOCAL check_function_bodies = false;
SET LOCAL search_path = '';

DO $empty$
BEGIN
  IF EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM storage.buckets)
     OR EXISTS (SELECT FROM storage.objects)
     OR EXISTS (SELECT FROM pg_catalog.pg_class WHERE relnamespace = 'public'::regnamespace
                AND relkind IN ('r', 'v', 'm', 'p', 'f'))
     OR to_regnamespace('private') IS NOT NULL THEN
    RAISE EXCEPTION 'Choirspace requires an empty, dedicated Supabase project. Check the target before migrating.';
  END IF;
END
$empty$;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated, service_role;

-- Explicit grants follow the definitions. Older and newer Supabase projects
-- may supply different default grants. Future migrations must grant access too.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

-- Separate non-login function owners keep authorization, storage and other
-- privileged operations scoped to their explicit table and column grants.
-- Temporary membership allows postgres to assign ownership during this migration.

CREATE ROLE choirspace_identity_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
CREATE ROLE phase1a_compatibility_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
CREATE ROLE phase3_activity_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
CREATE ROLE phase3_authorization_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
CREATE ROLE phase3_background_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
CREATE ROLE phase3_control_plane_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
CREATE ROLE phase3_storage_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
CREATE ROLE phase6_5h1_ensemble_management_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
CREATE ROLE phase6_settings_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
GRANT choirspace_identity_owner, phase1a_compatibility_owner, phase3_activity_owner, phase3_authorization_owner, phase3_background_owner, phase3_control_plane_owner, phase3_storage_owner, phase6_5h1_ensemble_management_owner, phase6_settings_owner TO postgres WITH INHERIT TRUE, SET TRUE;
GRANT CREATE ON SCHEMA private, public TO choirspace_identity_owner, phase1a_compatibility_owner, phase3_activity_owner, phase3_authorization_owner, phase3_background_owner, phase3_control_plane_owner, phase3_storage_owner, phase6_5h1_ensemble_management_owner, phase6_settings_owner;

GRANT USAGE ON SCHEMA extensions TO phase3_storage_owner;
GRANT USAGE ON SCHEMA extensions TO phase3_control_plane_owner;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT USAGE ON SCHEMA private TO phase1a_compatibility_owner;
GRANT USAGE ON SCHEMA private TO choirspace_identity_owner;
GRANT USAGE ON SCHEMA private TO phase3_authorization_owner;
GRANT USAGE ON SCHEMA private TO phase3_control_plane_owner;
GRANT USAGE ON SCHEMA private TO phase3_activity_owner;
GRANT USAGE ON SCHEMA private TO phase3_background_owner;
GRANT USAGE ON SCHEMA private TO phase3_storage_owner;
GRANT USAGE ON SCHEMA private TO phase6_settings_owner;
GRANT USAGE ON SCHEMA private TO phase6_5h1_ensemble_management_owner;
GRANT USAGE ON SCHEMA public TO phase1a_compatibility_owner;
GRANT USAGE ON SCHEMA public TO choirspace_identity_owner;
GRANT USAGE ON SCHEMA public TO phase3_authorization_owner;
GRANT USAGE ON SCHEMA public TO phase3_control_plane_owner;
GRANT USAGE ON SCHEMA public TO phase3_activity_owner;
GRANT USAGE ON SCHEMA public TO phase3_background_owner;
GRANT USAGE ON SCHEMA public TO phase3_storage_owner;
GRANT USAGE ON SCHEMA public TO phase6_settings_owner;
GRANT USAGE ON SCHEMA public TO phase6_5h1_ensemble_management_owner;
GRANT USAGE ON SCHEMA storage TO phase3_storage_owner;
GRANT EXECUTE ON FUNCTION extensions.digest(bytea, text) TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION extensions.gen_random_uuid() TO phase3_storage_owner;
GRANT SELECT ON TABLE storage.objects TO phase3_storage_owner;
CREATE FUNCTION private.account_deletion_lock_exists(target_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_user_id is not null
    and exists (
      select 1
      from private.account_deletion_requests as pending
      where pending.user_id = target_user_id
    );
$$;

ALTER FUNCTION private.account_deletion_lock_exists(target_user_id uuid) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.account_deletion_lock_exists(target_user_id uuid) IS 'True while this account is pending deletion. Does not expose request details.';

CREATE FUNCTION private.account_deletion_lock_exists_for_relation(target_user_id uuid, target_email_normalized text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  normalized_email text := pg_catalog.lower(
    pg_catalog.btrim(coalesce(target_email_normalized, ''))
  );
begin
  if target_user_id is null and normalized_email = '' then
    return false;
  end if;

  return exists (
    select 1
    from private.account_deletion_requests as deletion_request
    where (
      target_user_id is not null
      and deletion_request.user_id = target_user_id
    )
    or (
      normalized_email <> ''
      and exists (
        select 1
        from private.auth_identity_directory_fact(
          deletion_request.user_id
        ) as directory
        where directory.email_normalized = normalized_email
      )
    )
  );
end;
$$;

ALTER FUNCTION private.account_deletion_lock_exists_for_relation(target_user_id uuid, target_email_normalized text) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.account_deletion_lock_exists_for_relation(target_user_id uuid, target_email_normalized text) IS 'Trigger check for an existing account deletion request by Auth ID or normalized live email.';

CREATE FUNCTION private.account_has_chosen_password(target_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select exists (
    select 1 from auth.users as account
    where account.id = target_user_id
      and coalesce(account.encrypted_password, '') <> ''
      and (
        account.raw_app_meta_data->>'password_setup_completed' = 'true'
        or (account.raw_app_meta_data->>'password_setup_completed' is null
          and account.invited_at is null
          and not exists (
            select 1 from public.organization_memberships as membership
            join public.choir_invitations as invitation
              on invitation.auth_user_id = membership.user_id
            where membership.user_id = account.id
              and membership.onboarding_method = 'admin_created'
              and membership.account_setup_status in ('setup_required', 'delivery_failed')
              and invitation.onboarding_method = 'admin_created'
              and invitation.requires_password_setup
          ))
      )
  );
$$;

ALTER FUNCTION private.account_has_chosen_password(target_user_id uuid) OWNER TO postgres;

CREATE FUNCTION private.activity_resource_exists(target_resource_type text, target_resource_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select case
    when target_resource_type in ('piece', 'interactive_score', 'practice_notes') then
      (select true from public.pieces piece where piece.id = target_resource_id)
    when target_resource_type = 'sheet_music' then
      (select true from public.piece_files file where file.id = target_resource_id)
    when target_resource_type = 'audio_reference' then
      (select true
       from public.piece_reference_recordings recording
       where recording.id = target_resource_id)
    when target_resource_type in ('rehearsal', 'rehearsal_notes') then
      (select true
       from public.rehearsals rehearsal
       where rehearsal.id = target_resource_id)
    when target_resource_type = 'concert' then
      (select true from public.projects project where project.id = target_resource_id)
    when target_resource_type = 'practice_assignment' then
      (select true
       from public.practice_assignments assignment
       where assignment.id = target_resource_id)
    else false
  end;
$$;

ALTER FUNCTION private.activity_resource_exists(target_resource_type text, target_resource_id uuid) OWNER TO phase3_activity_owner;

CREATE FUNCTION private.admin_management_governance_allows_actor() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select not exists (
    select 1
    from public.organization_memberships as actor_membership
    join public.choir as organization
      on true
    where actor_membership.user_id = private.current_auth_user_id()
      and actor_membership.status = 'active'
      and actor_membership.role = 'admin'
      and organization.status = 'active'

      and organization.admins_can_manage_admins = false
  );
$$;

ALTER FUNCTION private.admin_management_governance_allows_actor() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.anonymize_organization_member_attendance(target_membership_id uuid, target_user_id uuid) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  anonymized_total bigint;
begin

  if target_membership_id is null and target_user_id is null then
    raise exception 'Attendance anonymization requires a membership or an identity'
      using errcode = '22004';
  end if;

  with anonymized as (
    update public.rehearsal_attendance as attendance
    set user_id = null,
        membership_id = null,
        note = null,
        voice_group_label_snapshot = coalesce(
          attendance.voice_group_label_snapshot,
          (
            select pg_catalog.btrim(voice_group.name)
            from public.rehearsals as rehearsal
            join public.ensemble_memberships as ensemble_membership
              on ensemble_membership.ensemble_id = rehearsal.ensemble_id
            join public.voice_groups as voice_group
              on voice_group.ensemble_id = ensemble_membership.ensemble_id
             and voice_group.id = ensemble_membership.voice_group_id
            where rehearsal.id = attendance.rehearsal_id
              and (
                (target_membership_id is not null
                  and ensemble_membership.organization_membership_id = target_membership_id)
                or (
                  target_membership_id is null
                  and exists (
                    select 1
                    from public.organization_memberships as membership
                    where membership.id = ensemble_membership.organization_membership_id
                      and membership.user_id = target_user_id
                  )
                )
              )
            limit 1
          )
        ),
        anonymized_at = pg_catalog.now()
    where attendance.anonymized_at is null
      and (
        (target_membership_id is not null
          and attendance.membership_id = target_membership_id)
        or (target_user_id is not null and attendance.user_id = target_user_id)
      )
    returning attendance.id
  )
  select pg_catalog.count(*)::bigint
  into anonymized_total
  from anonymized;

  return anonymized_total;
end;
$$;

ALTER FUNCTION private.anonymize_organization_member_attendance(target_membership_id uuid, target_user_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.append_auth_identity_audit_event(target_action text, target_id uuid, target_metadata jsonb DEFAULT '{}'::jsonb, target_actor_user_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  event_id uuid;
  normalized_metadata jsonb := coalesce(target_metadata, '{}'::jsonb);
begin
  if target_action not in (
    'platform.auth_identity_deletion_queued',
    'platform.auth_identity_deleted',
    'platform.auth_identity_deletion_skipped',
    'platform.auth_identity_deletion_failed',
    'platform.auth_identity_deletion_job_reset',
    'platform.self_account_deletion_requested',
    'platform.account_deletion_lock_released'
  ) then
    raise exception 'Unsupported Auth identity audit action' using errcode = '22023';
  end if;

  if target_id is null then
    raise exception 'Auth identity audit requires a target identity'
      using errcode = '22023';
  end if;

  if jsonb_typeof(normalized_metadata) <> 'object' then
    raise exception 'Auth identity audit metadata must be a JSON object'
      using errcode = '22023';
  end if;

  if private.audit_metadata_has_forbidden_key(normalized_metadata) then
    raise exception 'Auth identity audit metadata contains a forbidden field';
  end if;

  -- Stricter than the general guard on purpose. Every value this service
  -- records is a counter or a closed-vocabulary code, so anything that looks
  -- like an address or reads like free text is a bug, and this is the last
  -- place it can be stopped before it becomes durable history.
  if normalized_metadata::text ~ '@'
     or pg_catalog.length(normalized_metadata::text) > 400 then
    raise exception 'Auth identity audit metadata may only carry counters and codes';
  end if;

  insert into private.identity_audit_events (
    actor_user_id,
    action,
    target_type,
    target_id,
    metadata
  ) values (
    target_actor_user_id,
    target_action,
    'auth_user',
    target_id,
    normalized_metadata
  )
  returning id into event_id;

  return event_id;
end;
$$;

ALTER FUNCTION private.append_auth_identity_audit_event(target_action text, target_id uuid, target_metadata jsonb, target_actor_user_id uuid) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.append_auth_identity_audit_event(target_action text, target_id uuid, target_metadata jsonb, target_actor_user_id uuid) IS 'Appends a closed-vocabulary Auth identity lifecycle event. Metadata may carry counters and codes only; an actor is recorded for manual operator actions and for self-service account deletion, and is null for worker-driven events.';

CREATE FUNCTION private.append_auth_identity_deletion_health_event(target_metadata jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  event_id uuid;
  normalized_metadata jsonb := coalesce(target_metadata, '{}'::jsonb);
  unexpected_key text;
begin
  if jsonb_typeof(normalized_metadata) <> 'object' then
    raise exception 'Deletion queue health metadata must be a JSON object'
      using errcode = '22023';
  end if;

  select key.name into unexpected_key
  from pg_catalog.jsonb_object_keys(normalized_metadata) as key(name)
  where key.name not in (
    'health_state',
    'stale_claim_count',
    'failed_count',
    'exhausted_pending_count'
  )
  limit 1;

  if unexpected_key is not null then
    raise exception
      'Deletion queue health metadata may not carry the field %', unexpected_key
      using errcode = '22023';
  end if;

  -- The general guard and the stricter identity-lifecycle guard both still
  -- apply. Every value here is a counter or a closed-vocabulary code, so
  -- anything that looks like an address or reads like free text is a bug.
  if private.audit_metadata_has_forbidden_key(normalized_metadata) then
    raise exception 'Deletion queue health metadata contains a forbidden field';
  end if;

  if normalized_metadata::text ~ '@'
     or pg_catalog.length(normalized_metadata::text) > 400 then
    raise exception
      'Deletion queue health metadata may only carry counters and codes';
  end if;

  -- The scheduled queue audit has no human actor or individual target.
  insert into private.identity_audit_events (
    actor_user_id,
    action,
    target_type,
    target_id,
    metadata
  ) values (
    null,
    'platform.auth_identity_deletion_health_warning',
    'auth_identity_deletion_queue',
    null,
    normalized_metadata
  )
  returning id into event_id;

  return event_id;
end;
$$;

ALTER FUNCTION private.append_auth_identity_deletion_health_event(target_metadata jsonb) OWNER TO choirspace_identity_owner;

CREATE FUNCTION private.append_organization_audit_event(target_actor_user_id uuid, target_actor_membership_id uuid, target_action text, target_type text, target_id uuid, target_metadata jsonb DEFAULT '{}'::jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  event_id uuid;
  normalized_metadata jsonb := coalesce(target_metadata, '{}'::jsonb);
begin
  if not exists (
    select 1
    from public.choir as organization
    where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
  ) then
    raise exception 'Audit organization was not found';
  end if;

  if (target_actor_user_id is null)
     <> (target_actor_membership_id is null) then
    raise exception 'Audit actor must be a membership pair or a null system actor';
  end if;

  if target_actor_user_id is not null and not exists (
    select 1
    from public.organization_memberships as membership
    where membership.id = target_actor_membership_id
      and membership.user_id = target_actor_user_id
  ) then
    raise exception 'Audit actor membership does not match the organization and user';
  end if;

  if jsonb_typeof(normalized_metadata) <> 'object' then
    raise exception 'Audit metadata must be a JSON object';
  end if;

  if private.audit_metadata_has_forbidden_key(normalized_metadata) then
    raise exception 'Audit metadata contains a forbidden secret-bearing field';
  end if;

  insert into public.organization_audit_events (
    actor_user_id,
    actor_membership_id,
    action,
    target_type,
    target_id,
    metadata
  ) values (
    target_actor_user_id,
    target_actor_membership_id,
    pg_catalog.btrim(target_action),
    pg_catalog.btrim(target_type),
    target_id,
    normalized_metadata
  )
  returning id into event_id;

  return event_id;
end;
$$;

ALTER FUNCTION private.append_organization_audit_event(target_actor_user_id uuid, target_actor_membership_id uuid, target_action text, target_type text, target_id uuid, target_metadata jsonb) OWNER TO postgres;

CREATE FUNCTION private.assert_organization_accepts_onboarding() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform 1
  from public.choir as organization
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
    and organization.status = 'active'

  for update;

  if not found then
    raise exception 'organization_not_active_for_onboarding'
      using errcode = '55000';
  end if;
end;
$$;

ALTER FUNCTION private.assert_organization_accepts_onboarding() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.audit_metadata_has_forbidden_key(target_value jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  item record;
  array_value jsonb;
begin
  if target_value is null then
    return false;
  end if;

  if jsonb_typeof(target_value) = 'object' then
    for item in select key, value from jsonb_each(target_value)
    loop
      if lower(item.key) = any(array[
        'password', 'secret', 'service_role_key', 'authorization',
        'signed_url', 'signup_token', 'token', 'api_key', 'payment_method',
        'card_number', 'webhook_secret'
      ]) or private.audit_metadata_has_forbidden_key(item.value) then
        return true;
      end if;
    end loop;
  elsif jsonb_typeof(target_value) = 'array' then
    for array_value in select value from jsonb_array_elements(target_value)
    loop
      if private.audit_metadata_has_forbidden_key(array_value) then
        return true;
      end if;
    end loop;
  end if;

  return false;
end;
$$;

ALTER FUNCTION private.audit_metadata_has_forbidden_key(target_value jsonb) OWNER TO postgres;

CREATE FUNCTION private.audit_organization_admin_governance_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  actor_membership_id uuid;
begin
  if new.admins_can_manage_admins is not distinct from old.admins_can_manage_admins then
    return new;
  end if;

  select membership.id
  into actor_membership_id
  from public.organization_memberships as membership
  where membership.user_id = actor_user_id
    and membership.status = 'active'
    and membership.role = 'owner';

  if actor_membership_id is null then
    raise exception 'organization_governance_owner_required'
      using errcode = '42501';
  end if;

  perform private.append_organization_audit_event(
    actor_user_id,
    actor_membership_id,
    'organization.admin_governance_updated',
    'organization',
    new.id,
    pg_catalog.jsonb_build_object(
      'previous_admins_can_manage_admins', old.admins_can_manage_admins,
      'admins_can_manage_admins', new.admins_can_manage_admins
    )
  );

  return new;
end;
$$;

ALTER FUNCTION private.audit_organization_admin_governance_update() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.audit_organization_membership_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare

  affected_membership_id uuid;
  requester_user_id uuid := auth.uid();
  requester_membership_id uuid;
  requester_present boolean;
  self_initiated boolean := false;
  event_action text;
  event_metadata jsonb;
begin

  affected_membership_id := case when tg_op = 'DELETE'
    then old.id else new.id end;
  requester_present := requester_user_id is not null;

  if requester_present then
    select membership.id
    into requester_membership_id
    from public.organization_memberships as membership
    where membership.user_id = requester_user_id
    limit 1;

    -- The actor holds no live membership here. The only way an authenticated
    -- caller reaches this state is by removing their own membership, so the
    -- pair is reduced to the system-actor shape rather than written invalid.
    if requester_membership_id is null then
      self_initiated := tg_op = 'DELETE'
        and old.user_id = requester_user_id;
      requester_user_id := null;
    end if;
  end if;

  if tg_op = 'INSERT' then
    event_action := 'organization_membership.created';
    event_metadata := pg_catalog.jsonb_build_object(
      'role', new.role,
      'status', new.status,
      'privileged_operation', not requester_present,
      'is_self_initiated', self_initiated
    );
  elsif tg_op = 'DELETE' then
    event_action := 'organization_membership.deleted';
    event_metadata := pg_catalog.jsonb_build_object(
      'previous_role', old.role,
      'previous_status', old.status,
      'privileged_operation', not requester_present,
      'is_self_initiated', self_initiated
    );
  else
    event_action := 'organization_membership.updated';
    event_metadata := pg_catalog.jsonb_build_object(
      'previous_role', old.role,
      'role', new.role,
      'previous_status', old.status,
      'status', new.status,
      'privileged_operation', not requester_present,
      'is_self_initiated', self_initiated
    );
  end if;

  perform private.append_organization_audit_event(
    requester_user_id,
    requester_membership_id,
    event_action,
    'organization_membership',
    affected_membership_id,
    event_metadata
  );

  return coalesce(new, old);
end;
$$;

ALTER FUNCTION private.audit_organization_membership_change() OWNER TO postgres;

COMMENT ON FUNCTION private.audit_organization_membership_change() IS 'Automatic organization_membership lifecycle audit. Records the authenticated actor and their membership when both exist; falls back to the system-actor shape when the actor is deleting their own membership, flagged as is_self_initiated.';

CREATE FUNCTION private.audit_organization_settings_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_user_id uuid := private.current_auth_user_id();
  requester_membership_id uuid;
begin
  if old is not distinct from new or pg_trigger_depth() > 1 then
    return new;
  end if;

  select membership.id
  into requester_membership_id
  from public.organization_memberships as membership
  where membership.user_id = requester_user_id
    and membership.status = 'active'
    and membership.role in ('owner', 'admin');

  if requester_membership_id is null then
    raise exception 'The organization settings audit actor is not authorized'
      using errcode = '42501';
  end if;

  perform private.append_organization_audit_event(
    requester_user_id,
    requester_membership_id,
    'organization.settings_updated',
    'organization_settings',
    new.id,
    pg_catalog.jsonb_build_object(
      'name_changed', old.organization_name is distinct from new.organization_name,
      'short_name_changed', old.organization_short_name is distinct from new.organization_short_name,
      'logo_changed', old.logo_path is distinct from new.logo_path,
      'locale_changed', old.locale is distinct from new.locale,
      'timezone_changed', old.timezone is distinct from new.timezone
    )
  );

  return new;
end;
$$;

ALTER FUNCTION private.audit_organization_settings_update() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.auth_identity_blocking_dependencies() RETURNS TABLE(dependency text, delete_action text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select
    dependent_schema.nspname || '.' || dependent.relname || '.'
      || dependent_column.attname,
    case constraint_row.confdeltype
      when 'a' then 'no action'
      when 'r' then 'restrict'
    end
  from pg_catalog.pg_constraint as constraint_row
  join pg_catalog.pg_class as dependent
    on dependent.oid = constraint_row.conrelid
  join pg_catalog.pg_namespace as dependent_schema
    on dependent_schema.oid = dependent.relnamespace
  join pg_catalog.pg_attribute as dependent_column
    on dependent_column.attrelid = dependent.oid
   and dependent_column.attnum = constraint_row.conkey[1]
  -- Resolved by catalog join rather than by 'auth.users'::regclass: this
  -- function's owner deliberately holds no USAGE on the auth schema, and a
  -- regclass cast would need it. The catalogs themselves are world-readable.
  join pg_catalog.pg_class as referenced
    on referenced.oid = constraint_row.confrelid
  join pg_catalog.pg_namespace as referenced_schema
    on referenced_schema.oid = referenced.relnamespace
   and referenced_schema.nspname = 'auth'
   and referenced.relname = 'users'
  where constraint_row.contype = 'f'
    and constraint_row.confdeltype in ('a', 'r')
    -- Only the auth schema is exempt, and only because GoTrue owns the
    -- lifecycle of its own tables. Every other schema is in scope, including
    -- the ones Supabase manages: a blocker in storage, realtime or an
    -- extension schema would refuse the delete just as effectively as one in
    -- public, and reporting it as an unclassified dependency is the difference
    -- between a decision and an opaque constraint violation from GoTrue.
    and dependent_schema.nspname <> 'auth'
  order by 1;
$$;

ALTER FUNCTION private.auth_identity_blocking_dependencies() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.auth_identity_blocking_dependencies() IS 'Every foreign key outside the auth schema that structurally refuses an auth.users deletion. The global predicate fails closed on any entry it does not recognise.';

CREATE FUNCTION private.auth_identity_deletion_blocker(target_user_id uuid) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  directory record;
  unexpected text;
begin
  if target_user_id is null then
    return 'identity_missing';
  end if;

  -- Fail closed on an unclassified structural dependency before looking at the
  -- identity at all. This is a property of the schema, not of the person, so a
  -- new blocker stops the whole service rather than one job.
  select dependency into unexpected
  from private.auth_identity_blocking_dependencies()
  where dependency not in (
    'public.organization_memberships.user_id',
    'public.profiles.id'
  )
  limit 1;

  if unexpected is not null then
    raise log 'Global Auth deletion halted by unclassified dependency: %',
      unexpected;
    return 'unclassified_blocking_dependency';
  end if;

  if exists (select 1 from private.protected_historical_auth_dependencies()) then
    raise log 'Global Auth deletion halted: a cascade reaches protected history';
    return 'protected_history_cascade';
  end if;

  select * into directory
  from private.auth_identity_directory_fact(target_user_id);

  if not found then
    -- Already gone. Not deletable, and nothing to do: the worker treats this
    -- as completion rather than as a failure.
    return 'identity_missing';
  end if;

  -- Retain the identity for any membership status, including pending and inactive.
  if exists (
    select 1
    from public.organization_memberships as membership
    where membership.user_id = target_user_id
  ) then
    return 'membership_exists';
  end if;

  -- 2. The retained compatibility projection. profiles.id references
  --    auth.users with no delete action, so a surviving projection row is a
  --    hard database-level blocker. It is maintained one-way from
  --    organization_memberships, so this can only be true if that projection
  --    has drifted -- which is exactly when a deletion attempt must not run.
  if exists (
    select 1
    from public.profiles as projection
    where projection.id = target_user_id
  ) then
    return 'legacy_profile_exists';
  end if;
  -- 5. Open invitations linked directly to this identity, anywhere.
  --    choir_invitations.auth_user_id is ON DELETE SET NULL, so this condition
  --    is not enforced by the schema and must be evaluated explicitly.
  if exists (
    select 1
    from public.choir_invitations as invitation
    where invitation.auth_user_id = target_user_id
      and invitation.accepted_at is null
      and invitation.cancelled_at is null
  ) then
    return 'open_invitation';
  end if;

  -- 6. Open invitations whose identity relationship is still expressed through
  --    the normalized email. An invitation row is created before the Auth
  --    identity is linked to it (createOnboardingRecord runs before
  --    linkAuthIdentity), so there is a real window in which an in-flight
  --    onboarding for this exact address holds no auth_user_id yet. Deleting
  --    the identity in that window would strand the invitation.
  if directory.email_normalized is not null and exists (
    select 1
    from public.choir_invitations as invitation
    where invitation.auth_user_id is null
      and invitation.accepted_at is null
      and invitation.cancelled_at is null
      and invitation.pii_redacted_at is null
      and invitation.email_normalized = directory.email_normalized
  ) then
    return 'open_invitation_by_email';
  end if;

  -- 7. The operational grace period, measured from the identity's own creation
  --    time. The queue's eligible_after already covers everything that reaches
  --    the claim path; this is the same guarantee expressed on the identity
  --    itself, so any future caller of the predicate inherits it.
  if pg_catalog.now()
     < directory.identity_created_at
       + private.auth_identity_deletion_grace_period() then
    return 'identity_grace_period';
  end if;

  return null;
end;
$$;

ALTER FUNCTION private.auth_identity_deletion_blocker(target_user_id uuid) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.auth_identity_deletion_blocker(target_user_id uuid) IS 'Returns the reason an Auth identity must be retained, or null if deletion is permitted. Restricted to the identity worker.';

CREATE FUNCTION private.auth_identity_deletion_claim_ttl() RETURNS interval
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select interval '15 minutes';
$$;

ALTER FUNCTION private.auth_identity_deletion_claim_ttl() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.auth_identity_deletion_claim_ttl() IS 'How long a claim may be held before a crashed worker''s job is treated as abandoned and becomes reclaimable.';

CREATE FUNCTION private.auth_identity_deletion_grace_period() RETURNS interval
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select interval '24 hours';
$$;

ALTER FUNCTION private.auth_identity_deletion_grace_period() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.auth_identity_deletion_grace_period() IS 'Operational delay between an identity becoming a deletion candidate and becoming eligible. Protects in-flight onboarding retries; not a legal retention period.';

CREATE FUNCTION private.auth_identity_deletion_max_attempts() RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select 5;
$$;

ALTER FUNCTION private.auth_identity_deletion_max_attempts() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.auth_identity_deletion_max_attempts() IS 'Bound on retries. An identity that has failed this many times stops being claimed and is left for human follow-up rather than retried forever.';

CREATE FUNCTION private.auth_identity_deletion_queue_health() RETURNS TABLE(pending_count bigint, claiming_count bigint, skipped_count bigint, failed_count bigint, queue_total bigint, claimable_now_count bigint, stale_claim_count bigint, exhausted_failure_count bigint, exhausted_pending_count bigint, oldest_pending_age interval, oldest_failed_age interval, last_successful_deletion_at timestamp with time zone, last_failed_attempt_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  attempt_cap constant integer := private.auth_identity_deletion_max_attempts();
  claim_ttl constant interval := private.auth_identity_deletion_claim_ttl();
begin
  return query
  select
    count(*) filter (where queue.status = 'pending'),
    count(*) filter (where queue.status = 'claiming'),
    count(*) filter (where queue.status = 'skipped'),
    count(*) filter (where queue.status = 'failed'),
    count(*),

    -- Queued is not the same as due. A failed-but-retryable row is pushed into
    -- the future by linear backoff, and counting it as actionable would make
    -- ordinary retry look like a stall.
    count(*) filter (
      where queue.status = 'pending'
        and queue.eligible_after <= pg_catalog.now()
        and queue.attempt_count < attempt_cap
    ),

    -- A claim older than the TTL belongs to a worker that is not coming back.
    -- The claim path releases these lazily, at the head of the next batch --
    -- which means that with no worker running, nothing releases them and
    -- nothing reports them. This counter is the only thing that does.
    count(*) filter (
      where queue.status = 'claiming'
        and queue.claimed_at < pg_catalog.now() - claim_ttl
    ),

    -- Terminal failure: attempts spent, left for a human by design.
    count(*) filter (
      where queue.status = 'failed' and queue.attempt_count >= attempt_cap
    ),

    -- The quiet one. A pending row at or past the attempt cap is excluded by
    -- the claim query's attempt_count < cap predicate and cannot be revived by
    -- a later enqueue, because enqueue is a no-op on a row that is already
    -- pending. It is stalled forever while looking perfectly healthy in a
    -- status histogram, and it is why exhausted jobs get an explicit reset.
    count(*) filter (
      where queue.status = 'pending' and queue.attempt_count >= attempt_cap
    ),

    pg_catalog.now() - min(queue.requested_at)
      filter (where queue.status = 'pending'),
    pg_catalog.now() - min(queue.updated_at)
      filter (where queue.status = 'failed'),

    -- Neither timestamp can come from the queue: a completed deletion removes
    -- its own row, and the auth.users foreign key would cascade it away
    -- regardless. The append-only audit trail is the only durable record.
    (
      select max(event.created_at)
      from private.identity_audit_events as event
      where event.action = 'platform.auth_identity_deleted'
    ),
    (
      select max(event.created_at)
      from private.identity_audit_events as event
      where event.action = 'platform.auth_identity_deletion_failed'
    )
  from private.auth_identity_evaluation_queue as queue;
end;
$$;

ALTER FUNCTION private.auth_identity_deletion_queue_health() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.auth_identity_deletion_queue_health() IS 'Aggregate health of the global Auth identity deletion queue: counts, ages, and two audit timestamps, and no identifier of any kind. Shared by the actor-checked operator RPC and by actor-less background reconciliation, so both observe one definition of stale, failed, and exhausted.';

CREATE FUNCTION private.auth_identity_directory_fact(target_user_id uuid) RETURNS TABLE(email_normalized text, identity_created_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select
    nullif(pg_catalog.lower(pg_catalog.btrim(identity.email)), ''),
    identity.created_at
  from auth.users as identity
  where target_user_id is not null
    and identity.id = target_user_id;
$$;

ALTER FUNCTION private.auth_identity_directory_fact(target_user_id uuid) OWNER TO postgres;

COMMENT ON FUNCTION private.auth_identity_directory_fact(target_user_id uuid) IS 'Restricted lookup of one Auth account for the deletion worker. Returns its normalized email and creation time if present.';

CREATE FUNCTION private.auth_identity_reconciliation_candidates(identity_cutoff timestamp with time zone, scan_limit integer DEFAULT NULL::integer) RETURNS TABLE(candidate_user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select identity.id
  from auth.users as identity
  where identity_cutoff is not null
    and identity.created_at <= identity_cutoff
    and not exists (
      select 1
      from public.organization_memberships as membership
      where membership.user_id = identity.id
    )
  -- Oldest first, so a bounded scan always makes progress on the identities
  -- that have been waiting longest rather than resampling the same window.
  order by identity.created_at, identity.id
  limit scan_limit;
$$;

ALTER FUNCTION private.auth_identity_reconciliation_candidates(identity_cutoff timestamp with time zone, scan_limit integer) OWNER TO postgres;

COMMENT ON FUNCTION private.auth_identity_reconciliation_candidates(identity_cutoff timestamp with time zone, scan_limit integer) IS 'Broad, deliberately over-inclusive discovery of Auth identities that may have missed their lifecycle handoff: outside the grace period and holding no membership in any organization in any status. Decides nothing -- private.auth_identity_deletion_blocker is the authority on every candidate it returns.';

CREATE FUNCTION private.bind_pdf_annotation_layer() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  layer_row public.pdf_annotation_layers;
begin
  if new.layer_id is null and new.user_id is not null then
    insert into public.pdf_annotation_layers (
      piece_file_id,
      learning_resource_id,
      layer_type,
      owner_user_id,
      created_by_user_id
    ) values (
      new.piece_file_id,
      new.learning_resource_id,
      'personal',
      new.user_id,
      new.user_id
    )
    on conflict do nothing;

    select *
    into layer_row
    from public.pdf_annotation_layers
    where piece_file_id is not distinct from new.piece_file_id
      and learning_resource_id is not distinct from new.learning_resource_id
      and owner_user_id = new.user_id
      and layer_type = 'personal';
    new.layer_id := layer_row.id;
  else
    select *
    into layer_row
    from public.pdf_annotation_layers
    where id = new.layer_id;
  end if;

  if layer_row.id is null
    or layer_row.piece_file_id is distinct from new.piece_file_id
    or layer_row.learning_resource_id
      is distinct from new.learning_resource_id
    or layer_row.owner_user_id is distinct from new.user_id
  then
    raise exception 'Invalid annotation layer binding'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.bind_pdf_annotation_layer() OWNER TO postgres;

CREATE FUNCTION private.can_delete_storage_object(target_bucket_id text, target_object_name text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select exists (
    select 1
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and private.has_org_capability(
        'content_management'
      )
      and (
        binding.state = 'cleanup'
        and binding.cleanup_authorized_by = private.current_auth_user_id()
        and binding.cleanup_authorized_generation = binding.cleanup_generation
        and binding.cleanup_authorized_at >= binding.cleanup_requested_at
        and binding.cleanup_authorization_expires_at > pg_catalog.clock_timestamp()
        and private.storage_binding_reference_count(
          binding.bucket_id,
          binding.object_name
        ) = 0
      )
  );
$$;

ALTER FUNCTION private.can_delete_storage_object(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.can_edit_shared_annotations(file_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select private.has_org_capability('content_management')
    and private.can_read_pdf_annotation_file(file_id);
$$;

ALTER FUNCTION private.can_edit_shared_annotations(file_id uuid) OWNER TO postgres;

CREATE FUNCTION private.can_edit_shared_annotations(target_piece_file_id uuid, target_learning_resource_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select private.has_org_capability('content_management')
    and private.can_read_pdf_annotation_target(
      target_piece_file_id,
      target_learning_resource_id
    );
$$;

ALTER FUNCTION private.can_edit_shared_annotations(target_piece_file_id uuid, target_learning_resource_id uuid) OWNER TO postgres;

CREATE FUNCTION private.can_guest_view_sheet_music() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select private.organization_is_active()
    and (select private.current_auth_user_id()) is not null
    and exists (
      select 1
      from public.organization_memberships as membership
      where membership.user_id = (select private.current_auth_user_id())
        and membership.role = 'guest'
        and membership.guest_can_view_sheet_music = true
        and private.membership_allows_access(
          membership.status,
          membership.role,
          membership.guest_access_expires_at,
          membership.onboarding_method,
          membership.account_setup_status
        )
    );
$$;

ALTER FUNCTION private.can_guest_view_sheet_music() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_insert_storage_object(target_bucket_id text, target_object_name text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select exists (
    select 1
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.state = 'reserved'
      and binding.reserved_by = private.current_auth_user_id()
      and binding.expires_at > pg_catalog.clock_timestamp()
      and private.has_org_capability(
        'content_management'
      )
  );
$$;

ALTER FUNCTION private.can_insert_storage_object(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.can_manage_active_rehearsal_ensemble(target_ensemble_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and private.ensemble_is_active(target_ensemble_id)
    and private.has_org_capability(
      'content_management'
    );
$$;

ALTER FUNCTION private.can_manage_active_rehearsal_ensemble(target_ensemble_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_manage_choir_file_storage_object(target_bucket_id text, target_object_name text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_bucket_id = 'choir-files'
    and private.can_read_managed_storage_object(
      target_bucket_id,
      target_object_name
    );
$$;

ALTER FUNCTION private.can_manage_choir_file_storage_object(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.can_manage_practice_ensemble(target_ensemble_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and private.ensemble_is_active(
      target_ensemble_id
    )
    and private.has_org_capability(
      'content_management'
    );
$$;

ALTER FUNCTION private.can_manage_practice_ensemble(target_ensemble_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_manage_rehearsal(target_rehearsal_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_rehearsal_id is not null
    and exists (
      select 1
      from public.rehearsals as rehearsal
      where rehearsal.id = target_rehearsal_id
        and rehearsal.ensemble_id is not null
        and private.can_manage_active_rehearsal_ensemble(
          rehearsal.ensemble_id
        )
    );
$$;

ALTER FUNCTION private.can_manage_rehearsal(target_rehearsal_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_choir_file_storage_object(target_bucket_id text, target_object_name text, target_metadata jsonb) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  resolved_count integer;
  resolved_access boolean;
  target_mime_type text;
begin
  if target_bucket_id is distinct from 'choir-files'
    or target_object_name is null
    or target_object_name = ''
    or target_object_name is distinct from pg_catalog.btrim(target_object_name)
    or exists (
      select 1
      from pg_catalog.unnest(
        pg_catalog.string_to_array(target_object_name, '/')
      ) as path_segment(value)
      where path_segment.value in ('', '.', '..')
    )
    or pg_catalog.jsonb_typeof(target_metadata) is distinct from 'object'
  then
    return false;
  end if;

  target_mime_type := pg_catalog.btrim(target_metadata ->> 'mimetype');
  if target_mime_type is null or target_mime_type = '' then
    return false;
  end if;

  select
    pg_catalog.count(*)::integer,
    coalesce(
      pg_catalog.bool_and(
        candidate.metadata_is_consistent
        and candidate.actor_is_authorized
      ),
      false
    )
  into resolved_count, resolved_access
  from (
    select
      file.id as content_id,
      case file.file_type
        when 'pdf' then target_mime_type = 'application/pdf'
        when 'audio' then target_mime_type in (
          'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
          'audio/mp4', 'audio/aac', 'audio/ogg',
          'application/octet-stream'
        )
        when 'musicxml' then target_mime_type in (
          'application/vnd.recordare.musicxml+xml',
          'application/vnd.recordare.musicxml',
          'application/musicxml+xml', 'application/xml', 'text/xml'
        )
        when 'text' then target_mime_type = 'text/plain'
        when 'other' then target_mime_type = 'application/octet-stream'
        else false
      end as metadata_is_consistent,
      private.can_read_piece_file(
        file.piece_id,
        file.id
      ) as actor_is_authorized
    from public.piece_files as file
    where file.storage_path = target_object_name

    union all

    select
      reference.id,
      target_mime_type in (
        'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
        'audio/mp4', 'audio/aac', 'audio/ogg',
        'application/octet-stream'
      ),
      (
        private.has_org_capability(
          'content_management'
        )
        or (
          reference.is_published = true
          and private.can_read_piece(
            reference.piece_id
          )
        )
      )
    from public.piece_reference_recordings as reference
    where reference.storage_path = target_object_name

    union all

    select
      resource.id,
      target_mime_type = 'application/pdf',
      (
        private.has_org_capability(
          'content_management'
        )
        or (
          private.has_org_role(
            array['owner', 'admin', 'member']::text[]
          )
          and resource.is_visible = true
        )
      )
    from public.learning_resources as resource
    where resource.resource_type in (
        'pdf', 'pdf_youtube', 'musicxml_exercise'
      )
      and resource.file_path = target_object_name

    union all

    select
      resource.id,
      target_mime_type in (
        'application/vnd.recordare.musicxml+xml',
        'application/vnd.recordare.musicxml',
        'application/musicxml+xml', 'application/xml', 'text/xml'
      ),
      (
        private.has_org_capability(
          'content_management'
        )
        or (
          private.has_org_role(
            array['owner', 'admin', 'member']::text[]
          )
          and resource.is_visible = true
        )
      )
    from public.learning_resources as resource
    where resource.resource_type = 'musicxml_exercise'
      and resource.musicxml_file_path = target_object_name

    union all

    select
      resource.id,
      target_mime_type in (
        'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
        'audio/mp4', 'audio/aac', 'audio/ogg',
        'application/octet-stream'
      ),
      (
        private.has_org_capability(
          'content_management'
        )
        or (
          private.has_org_role(
            array['owner', 'admin', 'member']::text[]
          )
          and resource.is_visible = true
        )
      )
    from public.learning_resources as resource
    where resource.resource_type = 'musicxml_exercise'
      and resource.audio_file_path = target_object_name
  ) as candidate;

  return resolved_count = 1 and resolved_access;
end;
$$;

ALTER FUNCTION private.can_read_choir_file_storage_object(target_bucket_id text, target_object_name text, target_metadata jsonb) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and target_piece_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or (
        private.has_exact_ensemble_access(
          target_ensemble_id
        )
        and exists (
          select 1
          from public.ensemble_pieces as association
          join public.pieces as piece
            on piece.id = association.piece_id
          where association.ensemble_id = target_ensemble_id
            and association.piece_id = target_piece_id
            and (
              association.status = 'active'
              or (
                association.status = 'archived'
                and piece.status = 'archived'
              )
            )
            and piece.is_visible = true
        )
        and (
          not private.is_active_guest()
          or exists (
            select 1
            from public.project_pieces as program_piece
            join public.projects as project
              on project.id = program_piece.project_id
            join public.project_ensembles as project_ensemble
              on project_ensemble.project_id = project.id
            where program_piece.piece_id = target_piece_id
              and project.is_published = true
              and project_ensemble.ensemble_id = target_ensemble_id
          )
        )
      )
    );
$$;

ALTER FUNCTION private.can_read_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_ensemble_piece_file(target_ensemble_id uuid, target_piece_id uuid, target_piece_file_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and target_piece_id is not null
    and target_piece_file_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or (
        private.can_read_ensemble_piece(
          target_ensemble_id,
          target_piece_id
        )
        and exists (
          select 1
          from public.piece_files as file
          join public.ensemble_pieces as ensemble_piece
            on ensemble_piece.ensemble_id = target_ensemble_id
           and ensemble_piece.piece_id = file.piece_id
          join public.ensemble_piece_file_audiences as audience
            on audience.ensemble_id = ensemble_piece.ensemble_id
           and audience.ensemble_piece_id = ensemble_piece.id
           and audience.piece_id = ensemble_piece.piece_id
           and audience.piece_file_id = file.id
          where file.piece_id = target_piece_id
            and file.id = target_piece_file_id
            and (
              (
                private.has_org_capability(
                  'content_read'
                )
                and (
                  (file.file_type = 'audio' or (file.file_type = 'musicxml' and file.is_musicxml_playback))
                  or audience.audience_scope = 'all'
                  or (
                    audience.audience_scope = 'selected'
                    and exists (
                      select 1
                      from public.ensemble_piece_file_voice_groups as link
                      where link.ensemble_id = audience.ensemble_id
                        and link.audience_id = audience.id
                        and link.voice_group_id =
                          private.current_ensemble_voice_group_id(
                            audience.ensemble_id
                          )
                    )
                  )
                )
              )
              or (
                private.can_guest_view_sheet_music()
                and file.file_type = 'pdf'
                and file.is_sheet_music = true
                and audience.audience_scope = 'all'
              )
            )
        )
      )
    );
$$;

ALTER FUNCTION private.can_read_ensemble_piece_file(target_ensemble_id uuid, target_piece_id uuid, target_piece_file_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_ensemble_practice_section(target_ensemble_id uuid, target_piece_id uuid, target_practice_section_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and target_piece_id is not null
    and target_practice_section_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or (
        private.can_read_ensemble_piece(
          target_ensemble_id,
          target_piece_id
        )
        and exists (
          select 1
          from public.practice_sections as section
          join public.ensemble_pieces as association
            on association.ensemble_id = target_ensemble_id
           and association.piece_id = section.piece_id
           and association.status = 'active'
          join public.ensemble_practice_section_audiences as audience
            on audience.ensemble_id = association.ensemble_id
           and audience.ensemble_piece_id = association.id
           and audience.piece_id = association.piece_id
           and audience.practice_section_id = section.id
          where section.piece_id = target_piece_id
            and section.id = target_practice_section_id
            and section.is_active = true
            and audience.is_active = true
            and (
              audience.audience_scope = 'all'
              or exists (
                select 1
                from public.ensemble_practice_section_voice_groups as link
                where link.ensemble_id = audience.ensemble_id
                  and link.audience_id = audience.id
                  and link.voice_group_id =
                    private.current_ensemble_voice_group_id(
                      audience.ensemble_id
                    )
              )
            )
        )
      )
    );
$$;

ALTER FUNCTION private.can_read_ensemble_practice_section(target_ensemble_id uuid, target_piece_id uuid, target_practice_section_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and target_voice_group_id is not null
    and private.has_ensemble_membership(
      target_ensemble_id
    )
    and exists (
      select 1
      from public.voice_groups as voice_group
      where voice_group.ensemble_id = target_ensemble_id
        and voice_group.id = target_voice_group_id
        and (
          voice_group.is_active
          or exists (
            select 1
            from public.ensemble_memberships as ensemble_membership
            join public.organization_memberships as membership
              on membership.id = ensemble_membership.organization_membership_id
            where ensemble_membership.ensemble_id = target_ensemble_id
              and ensemble_membership.voice_group_id = target_voice_group_id
              and membership.user_id = (select private.current_auth_user_id())
              and membership.status = 'active'
          )
        )
    );
$$;

ALTER FUNCTION private.can_read_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_learning_resource_pdf(resource_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select private.has_org_capability('content_read')
    and exists (
      select 1
      from public.learning_resources as resource
      where resource.id = resource_id
        and resource.is_visible = true
        and resource.file_path is not null
        and resource.resource_type in (
          'pdf',
          'pdf_youtube',
          'musicxml_exercise'
        )
    );
$$;

ALTER FUNCTION private.can_read_learning_resource_pdf(resource_id uuid) OWNER TO postgres;

CREATE FUNCTION private.can_read_managed_storage_object(target_bucket_id text, target_object_name text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select exists (
    select 1
    from private.storage_object_bindings as binding
    join public.choir as organization
      on true
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.state = 'finalized'
      and organization.status = 'active'

      and private.has_org_capability(
        'content_management'
      )
  );
$$;

ALTER FUNCTION private.can_read_managed_storage_object(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

COMMENT ON FUNCTION private.can_read_managed_storage_object(target_bucket_id text, target_object_name text) IS 'Exact finalized-binding and active-organization manager read gate. It grants no Storage mutation capability.';

CREATE FUNCTION private.can_read_mixer_playback_set(target_piece_id uuid, target_ensemble_id uuid, target_playback_set_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_piece_id is not null
    and target_ensemble_id is not null
    and target_playback_set_id is not null
    and private.can_read_piece(target_piece_id)
    and (
      private.has_org_capability(
        'content_management'
      )
      or (
        private.has_org_capability(
          'content_read'
        )
        and private.has_exact_ensemble_access(
          target_ensemble_id
        )
      )
    )
    and exists (
      select 1
      from public.playback_sets as playback_set
      where playback_set.piece_id = target_piece_id
        and playback_set.ensemble_id = target_ensemble_id
        and playback_set.id = target_playback_set_id
        and playback_set.mode = 'mixer_ready'
        and playback_set.synchronization_status = 'duration_validated'
    );
$$;

ALTER FUNCTION private.can_read_mixer_playback_set(target_piece_id uuid, target_ensemble_id uuid, target_playback_set_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_pdf_annotation_file(file_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select private.has_org_capability('content_read') and exists (
    select 1 from public.piece_files f where f.id = file_id and f.file_type = 'pdf'
      and private.can_read_piece_file(f.piece_id, f.id)
  );
$$;

ALTER FUNCTION private.can_read_pdf_annotation_file(file_id uuid) OWNER TO postgres;

CREATE FUNCTION private.can_read_pdf_annotation_layer(target_layer_id uuid) RETURNS boolean
    LANGUAGE sql
    SET search_path TO ''
    AS $$
select exists (
    select 1 from public.pdf_annotation_layers l where l.id = target_layer_id
  );
$$;

ALTER FUNCTION private.can_read_pdf_annotation_layer(target_layer_id uuid) OWNER TO postgres;

CREATE FUNCTION private.can_read_pdf_annotation_target(target_piece_file_id uuid, target_learning_resource_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select case
    when target_piece_file_id is not null
      and target_learning_resource_id is null
      then private.can_read_pdf_annotation_file(target_piece_file_id)
    when target_piece_file_id is null
      and target_learning_resource_id is not null
      then private.can_read_learning_resource_pdf(
        target_learning_resource_id
      )
    else false
  end;
$$;

ALTER FUNCTION private.can_read_pdf_annotation_target(target_piece_file_id uuid, target_learning_resource_id uuid) OWNER TO postgres;

CREATE FUNCTION private.can_read_pending_storage_object(target_bucket_id text, target_object_name text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select exists (
    select 1
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and (
        (
          binding.state in ('reserved', 'claimed')
          and binding.reserved_by = private.current_auth_user_id()
        )
        or (
          binding.state = 'cleanup'
          and binding.cleanup_authorized_by = private.current_auth_user_id()
          and binding.cleanup_authorized_generation = binding.cleanup_generation
          and binding.cleanup_authorized_at >= binding.cleanup_requested_at
          and binding.cleanup_authorization_expires_at > pg_catalog.clock_timestamp()
        )
      )
      and private.has_org_capability(
        'content_management'
      )
  );
$$;

ALTER FUNCTION private.can_read_pending_storage_object(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.can_read_piece(target_piece_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_piece_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or exists (
        select 1
        from public.ensemble_pieces as association
        where association.piece_id = target_piece_id
          and private.can_read_ensemble_piece(
            association.ensemble_id,
            association.piece_id
          )
      )
    );
$$;

ALTER FUNCTION private.can_read_piece(target_piece_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_piece_file(target_piece_id uuid, target_piece_file_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_piece_id is not null
    and target_piece_file_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or exists (
        select 1
        from public.ensemble_pieces as association
        where association.piece_id = target_piece_id
          and private.can_read_ensemble_piece_file(
            association.ensemble_id,
            association.piece_id,
            target_piece_file_id
          )
      )
      or exists (
        select 1
        from public.playback_tracks as track
        where track.piece_id = target_piece_id
          and track.piece_file_id = target_piece_file_id
          and private.can_read_mixer_playback_set(
            track.piece_id,
            track.ensemble_id,
            track.playback_set_id
          )
      )
    );
$$;

ALTER FUNCTION private.can_read_piece_file(target_piece_id uuid, target_piece_file_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and target_assignment_id is not null
    and exists (
      select 1
      from public.practice_assignments as assignment
      where assignment.ensemble_id = target_ensemble_id
        and assignment.id = target_assignment_id
        and (
          private.can_manage_practice_ensemble(
            assignment.ensemble_id
          )
          or (
            assignment.is_active = true
            and private.has_org_capability(
              'content_read'
            )
            and private.has_ensemble_membership(
              assignment.ensemble_id
            )
            and (
              assignment.audience_scope = 'all'
              or (
                assignment.audience_scope = 'selected'
                and exists (
                  select 1
                  from public.practice_assignment_voice_groups as audience
                  where audience.ensemble_id = assignment.ensemble_id
                    and audience.practice_assignment_id = assignment.id
                    and audience.voice_group_id =
                      private.current_ensemble_voice_group_id(
                        assignment.ensemble_id
                      )
                )
              )
            )
            and (
              assignment.piece_id is null
              or private.can_read_ensemble_piece(
                assignment.ensemble_id,
                assignment.piece_id
              )
            )
            and (
              assignment.rehearsal_id is null
              or private.can_read_rehearsal(
                assignment.rehearsal_id
              )
            )
          )
        )
    );
$$;

ALTER FUNCTION private.can_read_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_project(target_project_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_project_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or (
        (
          private.has_org_capability(
            'content_read'
          )
          or private.is_active_guest()
        )
        and exists (
          select 1
          from public.projects as project
          join public.project_ensembles as association
            on association.project_id = project.id
          where project.id = target_project_id
            and project.is_published = true
            and private.has_ensemble_membership(
              association.ensemble_id
            )
        )
      )
    );
$$;

ALTER FUNCTION private.can_read_project(target_project_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_rehearsal(target_rehearsal_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_rehearsal_id is not null
    and exists (
      select 1
      from public.rehearsals as rehearsal
      where rehearsal.id = target_rehearsal_id
        and rehearsal.ensemble_id is not null
        and (
          private.can_manage_active_rehearsal_ensemble(
            rehearsal.ensemble_id
          )
          or (
            private.has_org_capability(
              'content_read'
            )
            and private.has_ensemble_membership(
              rehearsal.ensemble_id
            )
            and rehearsal.member_hidden_at is null
            and private.is_voice_audience_member(
              rehearsal.audience_scope,
              'rehearsal',
              rehearsal.id
            )
          )
        )
    );
$$;

ALTER FUNCTION private.can_read_rehearsal(target_rehearsal_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_rehearsal_practice_section(target_rehearsal_id uuid, target_practice_section_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_rehearsal_id is not null
    and target_practice_section_id is not null
    and private.can_read_rehearsal(
      target_rehearsal_id
    )
    and exists (
      select 1
      from public.practice_sections as section
      join public.pieces as piece
        on piece.id = section.piece_id
      join public.rehearsal_practice_sections as link
        on link.practice_section_id = section.id
       and link.rehearsal_id = target_rehearsal_id
      where section.id = target_practice_section_id
        and section.is_active = true
        and piece.is_visible = true
        and (
          private.has_org_capability(
            'content_management'
          )
          or link.target_voice_group_id is null
          or link.target_voice_group_id =
            private.current_ensemble_voice_group_id(
              link.ensemble_id
            )
        )
    );
$$;

ALTER FUNCTION private.can_read_rehearsal_practice_section(target_rehearsal_id uuid, target_practice_section_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_shared_practice_section(target_section_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_section_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or exists (
        select 1
        from public.practice_sections as section
        join public.ensemble_practice_section_audiences as audience
          on audience.piece_id = section.piece_id
         and audience.practice_section_id = section.id
        where section.id = target_section_id
          and private.can_read_ensemble_practice_section(
            audience.ensemble_id,
            section.piece_id,
            section.id
          )
      )
    );
$$;

ALTER FUNCTION private.can_read_shared_practice_section(target_section_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_read_storage_object_candidate(target_bucket_id text, target_object_name text, target_metadata jsonb, caller_scopes jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  actor_id uuid := nullif(caller_scopes ->> 'userId', '')::uuid;
  binding record;
  binding_is_valid boolean := false;
  binding_membership_role text;
  resolved_count integer := 0;
  resolved_access boolean := false;
  target_mime_type text;

begin
  if actor_id is null then
    return false;
  end if;

  if target_bucket_id = 'organization-branding'
     and target_object_name ~
       '^organization/00000000-0000-0000-0000-000000000001/[a-z0-9][a-z0-9._-]*$' then
    return exists (
      select 1
      from pg_catalog.jsonb_to_recordset(
        caller_scopes -> 'memberships'
      ) as membership(
        role text,
        "guestCanViewSheetMusic" boolean
      )
      where membership.role in ('owner', 'admin')
    );
  end if;

  select
    candidate.bucket_id,
    candidate.object_name,
    candidate.resource_kind,
    candidate.resource_id,
    candidate.reserved_by,
    candidate.state,
    candidate.cleanup_authorized_by,
    candidate.cleanup_authorized_generation,
    candidate.cleanup_generation,
    candidate.cleanup_authorized_at,
    candidate.cleanup_requested_at,
    candidate.cleanup_authorization_expires_at
  into binding
  from private.storage_object_bindings as candidate

  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name;

  if not found then
    return false;
  end if;

  select membership.role into binding_membership_role
  from pg_catalog.jsonb_to_recordset(
    caller_scopes -> 'memberships'
  ) as membership(
    role text,
    "guestCanViewSheetMusic" boolean
  );

  if binding_membership_role in ('owner', 'admin') then
    if binding.state = 'finalized' then
      return true;
    end if;
    if binding.state in ('reserved', 'claimed')
       and binding.reserved_by = actor_id then
      return true;
    end if;
    if binding.state = 'cleanup'
       and binding.cleanup_authorized_by = actor_id
       and binding.cleanup_authorized_generation = binding.cleanup_generation
       and binding.cleanup_authorized_at >= binding.cleanup_requested_at
       and binding.cleanup_authorization_expires_at >
         pg_catalog.clock_timestamp() then
      return true;
    end if;
  end if;

  if binding.state <> 'finalized' or binding.resource_id is null then
    return false;
  end if;

  binding_is_valid := case binding.resource_kind
    when 'piece_file' then exists (
      select 1
      from public.piece_files as file
      where file.id = binding.resource_id
        and file.storage_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'piece_reference_recording' then exists (
      select 1
      from public.piece_reference_recordings as reference
      where reference.id = binding.resource_id
        and reference.storage_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'learning_resource_pdf' then exists (
      select 1
      from public.learning_resources as resource
      where resource.id = binding.resource_id
        and resource.file_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'learning_resource_musicxml' then exists (
      select 1
      from public.learning_resources as resource
      where resource.id = binding.resource_id
        and resource.musicxml_file_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'learning_resource_audio' then exists (
      select 1
      from public.learning_resources as resource
      where resource.id = binding.resource_id
        and resource.audio_file_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'concert_recording' then exists (
      select 1
      from public.recordings as recording
      where recording.id = binding.resource_id
        and recording.storage_path = binding.object_name
        and binding.bucket_id = 'concert-recordings'
    )
    else false
  end;

  if not binding_is_valid then
    return false;
  end if;

  if target_bucket_id = 'choir-files' then
    if target_object_name is null
       or target_object_name = ''
       or target_object_name is distinct from
         pg_catalog.btrim(target_object_name)
       or exists (
         select 1
         from pg_catalog.unnest(
           pg_catalog.string_to_array(target_object_name, '/')
         ) as segment(value)
         where segment.value in ('', '.', '..')
       )
       or pg_catalog.jsonb_typeof(target_metadata) is distinct from
         'object' then
      return false;
    end if;

    target_mime_type := pg_catalog.btrim(target_metadata ->> 'mimetype');
    if target_mime_type is null or target_mime_type = '' then
      return false;
    end if;

    with participants as materialized (
      select participant.*
      from pg_catalog.jsonb_to_recordset(
        caller_scopes -> 'participants'
      ) as participant(
        role text,
        "guestCanViewSheetMusic" boolean,
        "ensembleId" uuid,
        "voiceGroupId" uuid
      )
    ),
    readable_associations as materialized (
      select
        participant.role,
        participant."guestCanViewSheetMusic" as guest_can_view_sheet_music,
        participant."ensembleId" as ensemble_id,
        participant."voiceGroupId" as voice_group_id,
        association.id as ensemble_piece_id,
        association.piece_id
      from participants as participant
      join public.ensemble_pieces as association
        on association.ensemble_id = participant."ensembleId"
      join public.pieces as piece
        on piece.id = association.piece_id
       and piece.is_visible = true
      where (
        association.status = 'active'
        or (
          association.status = 'archived'
          and piece.status = 'archived'
        )
      )
      and (
        participant.role <> 'guest'
        or exists (
          select 1
          from public.project_pieces as project_piece
          join public.projects as project
            on project.id = project_piece.project_id
           and project.is_published = true
          join public.project_ensembles as project_ensemble
            on project_ensemble.project_id = project.id
           and project_ensemble.ensemble_id = participant."ensembleId"
          where project_piece.piece_id = association.piece_id
        )
      )
    ),
    candidates as (
      select
        case file.file_type
          when 'pdf' then target_mime_type = 'application/pdf'
          when 'audio' then target_mime_type in (
            'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
            'audio/mp4', 'audio/aac', 'audio/ogg',
            'application/octet-stream'
          )
          when 'musicxml' then target_mime_type in (
            'application/vnd.recordare.musicxml+xml',
            'application/vnd.recordare.musicxml',
            'application/musicxml+xml', 'application/xml', 'text/xml'
          )
          when 'text' then target_mime_type = 'text/plain'
          when 'other' then target_mime_type = 'application/octet-stream'
          else false
        end as metadata_is_consistent,
        (
          exists (
            select 1
            from readable_associations as readable
            join public.ensemble_piece_file_audiences as audience
              on audience.ensemble_id = readable.ensemble_id
             and audience.ensemble_piece_id = readable.ensemble_piece_id
             and audience.piece_id = readable.piece_id
             and audience.piece_file_id = file.id
            where readable.piece_id = file.piece_id
              and (
                (
                  readable.role = 'member'
                  and (
                    file.file_type = 'audio'
                    or (file.file_type = 'musicxml' and file.is_musicxml_playback)
                    or audience.audience_scope = 'all'
                    or (
                      audience.audience_scope = 'selected'
                      and exists (
                        select 1
                        from public.ensemble_piece_file_voice_groups
                          as voice_audience
                        where voice_audience.ensemble_id =
                              audience.ensemble_id
                          and voice_audience.audience_id = audience.id
                          and voice_audience.voice_group_id =
                              readable.voice_group_id
                      )
                    )
                  )
                )
                or (
                  readable.role = 'guest'
                  and readable.guest_can_view_sheet_music = true
                  and file.file_type = 'pdf'
                  and file.is_sheet_music = true
                  and audience.audience_scope = 'all'
                )
              )
          )
          or exists (
            select 1
            from public.playback_tracks as track
            join public.playback_sets as playback_set
              on playback_set.piece_id = track.piece_id
             and playback_set.ensemble_id = track.ensemble_id
             and playback_set.id = track.playback_set_id
             and playback_set.mode = 'mixer_ready'
             and playback_set.synchronization_status = 'duration_validated'
            join participants as participant
              on participant."ensembleId" = track.ensemble_id
             and participant.role = 'member'
            where track.piece_id = file.piece_id
              and track.piece_file_id = file.id
              and exists (
                select 1
                from readable_associations as readable_piece
                where readable_piece.piece_id = track.piece_id
                  and readable_piece.role = 'member'
              )
          )
        ) as actor_is_authorized
      from public.piece_files as file
      where binding.resource_kind = 'piece_file'
        and file.id = binding.resource_id
        and file.storage_path = target_object_name

      union all

      select
        target_mime_type in (
          'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
          'audio/mp4', 'audio/aac', 'audio/ogg',
          'application/octet-stream'
        ),
        reference.is_published = true
        and exists (
          select 1
          from readable_associations as readable
          where readable.piece_id = reference.piece_id
        )
      from public.piece_reference_recordings as reference
      where binding.resource_kind = 'piece_reference_recording'
        and reference.id = binding.resource_id
        and reference.storage_path = target_object_name

      union all

      select
        target_mime_type = 'application/pdf',
        resource.is_visible = true
        and exists (
          select 1
          from pg_catalog.jsonb_to_recordset(
            caller_scopes -> 'memberships'
          ) as membership(
            role text,
            "guestCanViewSheetMusic" boolean
          )
          where membership.role = 'member'
        )
      from public.learning_resources as resource
      where binding.resource_kind = 'learning_resource_pdf'
        and resource.id = binding.resource_id
        and resource.resource_type in (
          'pdf', 'pdf_youtube', 'musicxml_exercise'
        )
        and resource.file_path = target_object_name

      union all

      select
        target_mime_type in (
          'application/vnd.recordare.musicxml+xml',
          'application/vnd.recordare.musicxml',
          'application/musicxml+xml', 'application/xml', 'text/xml'
        ),
        resource.is_visible = true
        and exists (
          select 1
          from pg_catalog.jsonb_to_recordset(
            caller_scopes -> 'memberships'
          ) as membership(
            role text,
            "guestCanViewSheetMusic" boolean
          )
          where membership.role = 'member'
        )
      from public.learning_resources as resource
      where binding.resource_kind = 'learning_resource_musicxml'
        and resource.id = binding.resource_id
        and resource.resource_type = 'musicxml_exercise'
        and resource.musicxml_file_path = target_object_name

      union all

      select
        target_mime_type in (
          'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
          'audio/mp4', 'audio/aac', 'audio/ogg',
          'application/octet-stream'
        ),
        resource.is_visible = true
        and exists (
          select 1
          from pg_catalog.jsonb_to_recordset(
            caller_scopes -> 'memberships'
          ) as membership(
            role text,
            "guestCanViewSheetMusic" boolean
          )
          where membership.role = 'member'
        )
      from public.learning_resources as resource
      where binding.resource_kind = 'learning_resource_audio'
        and resource.id = binding.resource_id
        and resource.resource_type = 'musicxml_exercise'
        and resource.audio_file_path = target_object_name
    )
    select
      pg_catalog.count(*)::integer,
      coalesce(pg_catalog.bool_and(
        candidate.metadata_is_consistent
        and candidate.actor_is_authorized
      ), false)
    into resolved_count, resolved_access
    from candidates as candidate;

    return resolved_count = 1 and resolved_access;
  end if;

  if target_bucket_id = 'concert-recordings' then
    return exists (
      with participants as materialized (
        select participant.*
        from pg_catalog.jsonb_to_recordset(
          caller_scopes -> 'participants'
        ) as participant(
          role text,
          "guestCanViewSheetMusic" boolean,
          "ensembleId" uuid,
          "voiceGroupId" uuid
        )
      ),
      readable_associations as materialized (
        select
          participant.role,
          participant."ensembleId" as ensemble_id,
          association.piece_id
        from participants as participant
        join public.ensemble_pieces as association
          on association.ensemble_id = participant."ensembleId"
        join public.pieces as piece
          on piece.id = association.piece_id
         and piece.is_visible = true
        where (
          association.status = 'active'
          or (
            association.status = 'archived'
            and piece.status = 'archived'
          )
        )
        and (
          participant.role <> 'guest'
          or exists (
            select 1
            from public.project_pieces as project_piece
            join public.projects as project
              on project.id = project_piece.project_id
             and project.is_published = true
            join public.project_ensembles as project_ensemble
              on project_ensemble.project_id = project.id
             and project_ensemble.ensemble_id = participant."ensembleId"
            where project_piece.piece_id = association.piece_id
          )
        )
      )
      select 1
      from public.recordings as recording
      where binding.resource_kind = 'concert_recording'
        and recording.id = binding.resource_id
        and recording.storage_path = target_object_name
        and recording.is_published = true
        and (
          exists (
            select 1
            from pg_catalog.jsonb_to_recordset(
              caller_scopes -> 'memberships'
            ) as membership(
              role text,
              "guestCanViewSheetMusic" boolean
            )
            where membership.role in ('owner', 'admin')
          )
          or exists (
            select 1
            from public.projects as project
            join public.project_ensembles as project_ensemble
              on project_ensemble.project_id = project.id
            join participants as participant
              on participant."ensembleId" = project_ensemble.ensemble_id
            where project.id = recording.project_id
              and project.is_published = true
          )
        )
        and (
          recording.piece_id is null
          or exists (
            select 1
            from readable_associations as readable
            where readable.piece_id = recording.piece_id
          )
        )
    );
  end if;

  return false;
end;
$_$;

ALTER FUNCTION private.can_read_storage_object_candidate(target_bucket_id text, target_object_name text, target_metadata jsonb, caller_scopes jsonb) OWNER TO phase3_authorization_owner;

COMMENT ON FUNCTION private.can_read_storage_object_candidate(target_bucket_id text, target_object_name text, target_metadata jsonb, caller_scopes jsonb) IS 'Candidate-first exact Storage authorization. Uses the binding primary key and authoritative resource, audience, Project, mixer, learning, Concert, lifecycle, MIME, and branding state without scanning storage.objects or constructing all readable object tokens.';

CREATE FUNCTION private.can_update_storage_object(target_bucket_id text, target_object_name text) RETURNS boolean
    LANGUAGE sql IMMUTABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select false;
$$;

ALTER FUNCTION private.can_update_storage_object(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

COMMENT ON FUNCTION private.can_update_storage_object(target_bucket_id text, target_object_name text) IS 'Phase 5D fail-closed compatibility helper. Managed private storage.objects UPDATE is never authorized for authenticated application users.';

CREATE FUNCTION private.can_upsert_rehearsal_attendance_target(target_rehearsal_id uuid, target_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_rehearsal_id is not null
    and target_user_id is not null
    and private.can_manage_rehearsal(
      target_rehearsal_id
    )
    and exists (
      select 1
      from public.rehearsals as rehearsal
      join public.ensemble_memberships as ensemble_membership
        on ensemble_membership.ensemble_id = rehearsal.ensemble_id
      join public.organization_memberships as target_membership
        on target_membership.id = ensemble_membership.organization_membership_id
      where rehearsal.id = target_rehearsal_id
        and rehearsal.ensemble_id is not null
        and target_membership.user_id = target_user_id
        and target_membership.status = 'active'
        and target_membership.role in ('owner', 'admin', 'member')
    );
$$;

ALTER FUNCTION private.can_upsert_rehearsal_attendance_target(target_rehearsal_id uuid, target_user_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.can_write_pdf_annotation_layer(target_layer_id uuid) RETURNS boolean
    LANGUAGE sql
    SET search_path TO ''
    AS $$
select exists (
    select 1
    from public.pdf_annotation_layers as layer
    where layer.id = target_layer_id
      and (
        (
          layer.layer_type = 'personal'
          and layer.owner_user_id = (select auth.uid())
        )
        or (
          layer.layer_type = 'shared'
          and private.can_edit_shared_annotations(
            layer.piece_file_id,
            layer.learning_resource_id
          )
        )
      )
  );
$$;

ALTER FUNCTION private.can_write_pdf_annotation_layer(target_layer_id uuid) OWNER TO postgres;

CREATE FUNCTION private.claim_auth_identity_deletion_batch(batch_limit integer DEFAULT 10) RETURNS TABLE(claimed_user_id uuid, claimed_claim_token uuid, claimed_attempt_count integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  effective_limit constant integer :=
    least(greatest(coalesce(batch_limit, 10), 0), 100);
  attempt_cap constant integer := private.auth_identity_deletion_max_attempts();
  candidate record;
  blocker text;
  issued_token uuid;
  issued_attempts integer;
begin
  -- A worker that crashed after claiming leaves its row in 'claiming' forever
  -- unless something releases it. Releasing it is safe precisely because the
  -- claim is rechecked: whatever the crashed worker may or may not have done,
  -- the next claim re-evaluates the identity from scratch, and a successful
  -- deletion would have removed this row through the cascade already.
  --
  -- Releasing to 'pending' is only right while attempts remain. A job whose
  -- worker crashed on its last permitted attempt would otherwise sit in
  -- 'pending' forever: the claim query excludes it for being exhausted, and a
  -- later enqueue is a no-op because the status is already 'pending'. Marking
  -- it terminally 'failed' instead keeps it visible to an operator and lets a
  -- fresh enqueue reopen it.
  update private.auth_identity_evaluation_queue as queue
  set status = case
        when queue.attempt_count >= attempt_cap then 'failed'
        else 'pending'
      end,
      claimed_at = null,
      claim_token = null,
      updated_at = pg_catalog.now(),
      last_result_code = 'claim_expired'
  where queue.status = 'claiming'
    and queue.claimed_at
        < pg_catalog.now() - private.auth_identity_deletion_claim_ttl();

  if effective_limit = 0 then
    return;
  end if;

  for candidate in
    select queue.user_id, queue.attempt_count
    from private.auth_identity_evaluation_queue as queue
    where queue.status = 'pending'
      and queue.eligible_after <= pg_catalog.now()
      and queue.attempt_count < attempt_cap
    order by queue.eligible_after, queue.requested_at, queue.user_id
    limit effective_limit
    for update skip locked
  loop
    blocker := private.auth_identity_deletion_blocker(candidate.user_id);

    if blocker is not null then
      -- Not a claim and not a failure: a decision. The identity is kept, the
      -- reason is recorded in the closed vocabulary, and nothing is returned
      -- to the worker, so no Auth Admin call can be made for it.
      update private.auth_identity_evaluation_queue as queue
      set status = 'skipped',
          claimed_at = null,
          claim_token = null,
          updated_at = pg_catalog.now(),
          last_result_code = 'skipped_' || blocker
      where queue.user_id = candidate.user_id;

      perform private.append_auth_identity_audit_event(
        'platform.auth_identity_deletion_skipped',
        candidate.user_id,
        pg_catalog.jsonb_build_object(
          'stage', 'claim',
          'reason_code', blocker
        )
      );
      continue;
    end if;

    issued_token := pg_catalog.gen_random_uuid();
    issued_attempts := candidate.attempt_count + 1;

    update private.auth_identity_evaluation_queue as queue
    set status = 'claiming',
        claimed_at = pg_catalog.now(),
        claim_token = issued_token,
        attempt_count = issued_attempts,
        updated_at = pg_catalog.now(),
        last_result_code = null
    where queue.user_id = candidate.user_id;

    -- Durable evidence that this identity entered the deletion pipeline,
    -- written before the Auth Admin call rather than after it. A worker that
    -- dies mid-flight therefore still leaves a record that an attempt was made
    -- against this target, which no post-hoc write could guarantee.
    perform private.append_auth_identity_audit_event(
      'platform.auth_identity_deletion_queued',
      candidate.user_id,
      pg_catalog.jsonb_build_object('attempt', issued_attempts)
    );

    claimed_user_id := candidate.user_id;
    claimed_claim_token := issued_token;
    claimed_attempt_count := issued_attempts;
    return next;
  end loop;

  return;
end;
$$;

ALTER FUNCTION private.claim_auth_identity_deletion_batch(batch_limit integer) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.claim_auth_identity_deletion_batch(batch_limit integer) IS 'Claims eligible global Auth identities for deletion after re-running the complete predicate for each one. Returns internal identifiers only: user id, claim token, attempt number.';

CREATE FUNCTION private.claim_storage_object_binding() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  row_json jsonb := pg_catalog.to_jsonb(new);
  target_resource_id uuid := (row_json ->> 'id')::uuid;
  target_parent_resource_id uuid := nullif(row_json ->> 'piece_id', '')::uuid;
  target_bucket_id text := tg_argv[0];
  target_object_name text := row_json ->> tg_argv[1];
  target_resource_kind text := tg_argv[2];
  actor_id uuid := private.current_auth_user_id();
  claimed_count integer;
begin
  if not private.is_expected_storage_binding_trigger(
    tg_table_schema,
    tg_table_name,
    tg_argv[1],
    target_bucket_id,
    target_resource_kind
  ) then
    raise exception using
      errcode = '42501',
      message = 'Unexpected managed Storage claim trigger attachment';
  end if;

  if target_object_name is null then
    return new;
  end if;

  if not exists (
    select 1
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.is_legacy
  ) and (
    not private.storage_binding_identity_is_consistent(
      target_bucket_id,
      target_object_name,
      target_resource_kind,
      target_resource_id
    )
    or (
      private.classify_private_storage_object_name(
        target_bucket_id, target_object_name, target_resource_kind
      ) = 'managed'
      and
      target_resource_kind in ('piece_file', 'piece_reference_recording')
      and private.storage_object_parent_resource_id(
        target_bucket_id, target_object_name, target_resource_kind
      ) is distinct from target_parent_resource_id
    )
  ) then
    raise exception using
      errcode = '23514',
      message = 'The Storage key does not match the authoritative resource identity';
  end if;

  update private.storage_object_bindings as binding
  set resource_id = target_resource_id,
      state = 'claimed',
      updated_at = pg_catalog.clock_timestamp()
  where binding.bucket_id = target_bucket_id
    and binding.object_name = target_object_name
    and binding.resource_kind = target_resource_kind
    and binding.state = 'reserved'
    and binding.reserved_by = actor_id
    and binding.expires_at > pg_catalog.clock_timestamp();
  get diagnostics claimed_count = row_count;

  if claimed_count = 1 then
    return new;
  end if;

  update private.storage_object_bindings as binding
  set state = 'finalized',
      finalized_at = coalesce(binding.finalized_at, pg_catalog.clock_timestamp()),
      updated_at = pg_catalog.clock_timestamp()
  where binding.bucket_id = target_bucket_id
    and binding.object_name = target_object_name
    and binding.resource_kind = target_resource_kind
    and binding.resource_id = target_resource_id
    and binding.state = 'ready'
    and binding.reserved_by = actor_id
    and binding.expires_at > pg_catalog.clock_timestamp();
  get diagnostics claimed_count = row_count;

  if claimed_count = 1 then
    return new;
  end if;

  if exists (
    select 1
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.resource_kind = target_resource_kind
      and binding.resource_id = target_resource_id
      and binding.state in ('claimed', 'finalized')
  ) then
    return new;
  end if;

  raise exception using
    errcode = '42501',
    message = 'The content path does not own an exact Storage reservation or binding';
end;
$$;

ALTER FUNCTION private.claim_storage_object_binding() OWNER TO phase3_storage_owner;

CREATE FUNCTION private.classify_private_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
select case
    when not private.is_safe_storage_object_name(target_object_name)
      then 'malformed'
    when case target_resource_kind
      when 'piece_file' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^00000000-0000-0000-0000-000000000001/pieces/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/files/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'piece_reference_recording' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^00000000-0000-0000-0000-000000000001/pieces/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/reference-recordings/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'learning_resource_pdf' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^00000000-0000-0000-0000-000000000001/learning-resources/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/pdf/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'learning_resource_musicxml' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^00000000-0000-0000-0000-000000000001/learning-resources/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/musicxml/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'learning_resource_audio' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^00000000-0000-0000-0000-000000000001/learning-resources/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/audio/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'concert_recording' then
        target_bucket_id = 'concert-recordings'
        and target_object_name ~ '^00000000-0000-0000-0000-000000000001/concert-recordings/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      else false
    end then 'managed'
    when case target_resource_kind
      when 'piece_file' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^pieces/[a-z0-9]+(?:-[a-z0-9]+)*/(pdf|audio|musicxml|text|other)/[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'piece_reference_recording' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^pieces/[a-z0-9]+(?:-[a-z0-9]+)*/reference-recordings/[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'learning_resource_pdf' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^learning/[a-z0-9]+(?:-[a-z0-9]+)*/[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-pdf-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'learning_resource_musicxml' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^learning/[a-z0-9]+(?:-[a-z0-9]+)*/[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-musicxml-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'learning_resource_audio' then
        target_bucket_id = 'choir-files'
        and target_object_name ~ '^learning/[a-z0-9]+(?:-[a-z0-9]+)*/[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-audio-[a-z0-9][a-z0-9._-]{0,199}$'
      when 'concert_recording' then
        target_bucket_id = 'concert-recordings'
        and target_object_name ~ '^recordings/[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[a-z0-9][a-z0-9._-]{0,199}$'
      else false
    end then 'legacy'
    else 'malformed'
  end;
$_$;

ALTER FUNCTION private.classify_private_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.cleanup_assignment_practice_range() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.practice_sections s
  where s.id = old.practice_section_id
    and s.created_for_assignment_id is null
    and not s.is_standalone
    and not exists (select 1 from public.practice_assignments a
      where a.practice_section_id = s.id and a.id <> old.id);
  return old;
end;
$$;

ALTER FUNCTION private.cleanup_assignment_practice_range() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.cleanup_expired_practice_assignments() RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare deleted_count integer;
begin
  with candidates as materialized (
    select assignment.id
    from public.practice_assignment_retention_policy as retention
    join public.practice_assignments as assignment
      on assignment.ensemble_id = retention.ensemble_id
    where retention.delete_after_days is not null
      and assignment.due_at <= pg_catalog.now() - retention.delete_after_days * interval '24 hours'
    order by assignment.due_at, assignment.id
    limit 1000
    for update of assignment, retention skip locked
  ), deleted as (
    delete from public.practice_assignments as assignment using candidates
    where assignment.id = candidates.id
    returning assignment.id
  ), removed_activity as (
    delete from public.user_resource_activity as activity using deleted
    where activity.resource_type = 'practice_assignment' and activity.resource_id = deleted.id
    returning activity.resource_id
  )
  select count(*)::integer into deleted_count from deleted;
  return deleted_count;
end;
$$;

ALTER FUNCTION private.cleanup_expired_practice_assignments() OWNER TO postgres;

COMMENT ON FUNCTION private.cleanup_expired_practice_assignments() IS 'Postgres-only hourly cleanup, at most 1000 expired assignments per run. Exact opt-in Ensemble policy, including inactive assignments. Deletes completion activity atomically; no files or pieces are deleted.';

CREATE FUNCTION private.cleanup_user_resource_activity() RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  cutoff_at constant timestamp with time zone := pg_catalog.transaction_timestamp()
    - interval '30 days';
  batch_deleted bigint;
  total_deleted bigint := 0;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'private.cleanup_user_resource_activity',
      0
    )
  );

  loop
    with selected_rows as (
      select activity.id
      from public.user_resource_activity as activity
      where activity.last_seen_at < cutoff_at
      order by activity.last_seen_at, activity.id
      limit 1000
    ), deleted_rows as (
      delete from public.user_resource_activity as activity
      using selected_rows
      where activity.id = selected_rows.id
      returning activity.id
    )
    select count(*)::bigint
    into batch_deleted
    from deleted_rows;

    total_deleted := total_deleted + batch_deleted;
    exit when batch_deleted = 0;
  end loop;

  raise log 'Resource activity cleanup deleted % expired rows', total_deleted;
  return total_deleted;
end;
$$;

ALTER FUNCTION private.cleanup_user_resource_activity() OWNER TO phase3_background_owner;

CREATE FUNCTION private.complete_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_id uuid := (select private.current_auth_user_id());
begin
  if requester_id is null
     or not private.can_read_practice_assignment(
       target_ensemble_id,
       target_assignment_id
     ) then
    raise exception 'Practice Assignment is not available in the exact Ensemble'
      using errcode = '42501';
  end if;

  perform private.record_meaningful_activity(
    'assignment_completed',
    'practice_assignment',
    target_assignment_id
  );

  update public.user_resource_activity
  set completed_at = now(),
      updated_at = now()
  where user_id = requester_id
    and resource_type = 'practice_assignment'
    and resource_id = target_assignment_id
    and completed_at is null;
end;
$$;

ALTER FUNCTION private.complete_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) OWNER TO phase3_activity_owner;

CREATE FUNCTION private.complete_setup_after_password_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.raw_app_meta_data->>'password_setup_completed' is distinct from 'true' then
    return new;
  end if;
  update public.organization_memberships as membership
  set account_setup_status = 'ready'
  from public.choir as organization
  where membership.user_id = new.id
    and organization.status = 'active'

    and membership.status = 'active'
    and membership.account_setup_status in ('setup_required', 'delivery_failed')
    and nullif(pg_catalog.btrim(membership.display_name), '') is not null;
  return new;
end;
$$;

ALTER FUNCTION private.complete_setup_after_password_change() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.control_plane_actor(target_capability text) RETURNS TABLE(membership_id uuid, user_id uuid, role text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_user_id uuid := private.current_auth_user_id();
  actor_membership public.organization_memberships%rowtype;
  organization_status text;
begin
  if requester_user_id is null then
    raise exception 'The requested organization operation is not authorized'
      using errcode = '42501';
  end if;

  perform private.lock_member_invitations();

  select membership.* into actor_membership
  from public.organization_memberships as membership
  where membership.user_id = requester_user_id
  for update;

  if not found then
    raise exception 'The requested organization operation is not authorized'
      using errcode = '42501';
  end if;

  select organization.status into organization_status
  from public.choir as organization
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
  for update;

  if not found
     or organization_status <> 'active'
     or actor_membership.status <> 'active'
     or not private.membership_setup_allows_access(
       actor_membership.onboarding_method,
       actor_membership.account_setup_status
     )
     or actor_membership.role <> all(
       case target_capability
         when 'membership_administration'
           then array['owner', 'admin']::text[]
         when 'role_administration'
           then array['owner', 'admin']::text[]
         when 'voice_groups_management'
           then array['owner', 'admin']::text[]
         when 'content_management'
           then array['owner', 'admin']::text[]
         when 'owner_transfer'
           then array['owner']::text[]
         else array[]::text[]
       end
     ) then
    raise exception 'The requested organization operation is not authorized'
      using errcode = '42501';
  end if;

  return query
  select actor_membership.id, actor_membership.user_id, actor_membership.role;
end;
$$;

ALTER FUNCTION private.control_plane_actor(target_capability text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.create_storage_reservation(target_bucket_id text, target_object_name text, target_resource_kind text, target_reserved_size_bytes bigint, target_actor_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  new_token uuid := extensions.gen_random_uuid();
begin
  if target_reserved_size_bytes is null or target_reserved_size_bytes <= 0 then
    raise exception 'invalid_upload_reservation' using errcode = '22023';
  end if;

  insert into private.storage_object_bindings (
    bucket_id, object_name, resource_kind,
    reservation_token, reserved_by, state, expires_at,
    reserved_size_bytes
  ) values (
    target_bucket_id, target_object_name, target_resource_kind, new_token, target_actor_id, 'reserved',
    pg_catalog.clock_timestamp() + interval '2 hours',
    target_reserved_size_bytes
  );
  return new_token;
exception
  when unique_violation then
    select binding.reservation_token into new_token
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.resource_kind = target_resource_kind
      and binding.reserved_by = target_actor_id
      and binding.state = 'reserved'
      and binding.reserved_size_bytes = target_reserved_size_bytes;
    if new_token is null then
      raise exception 'invalid_upload_reservation' using errcode = '23505';
    end if;
    return new_token;
end;
$$;

ALTER FUNCTION private.create_storage_reservation(target_bucket_id text, target_object_name text, target_resource_kind text, target_reserved_size_bytes bigint, target_actor_id uuid) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.current_active_membership() RETURNS TABLE(organization_membership_id uuid, member_role text, guest_can_view_sheet_music boolean, guest_access_expires_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
 RETURN QUERY

  with requester as materialized (
    select private.current_auth_user_id() as user_id
  )
  select
    membership.id,
    membership.role,
    membership.guest_can_view_sheet_music,
    membership.guest_access_expires_at
  from public.organization_memberships as membership

  where membership.user_id = (select requester.user_id from requester)
    and private.membership_allows_access(
      membership.status,
      membership.role,
      membership.guest_access_expires_at,
      membership.onboarding_method,
      membership.account_setup_status
    );

END;
$$;

ALTER FUNCTION private.current_active_membership() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_auth_user_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select auth.uid();
$$;

ALTER FUNCTION private.current_auth_user_id() OWNER TO postgres;

COMMENT ON FUNCTION private.current_auth_user_id() IS 'Returns exactly auth.uid() as a scalar managed-auth adapter. Executable only by the Phase 3 authorization-helper owner.';

CREATE FUNCTION private.current_ensemble_voice_group_id(target_ensemble_id uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select ensemble_membership.voice_group_id
  from public.ensemble_memberships as ensemble_membership
  join public.organization_memberships as membership
    on membership.id = ensemble_membership.organization_membership_id
  where ensemble_membership.ensemble_id = target_ensemble_id
    and membership.user_id = (select private.current_auth_user_id())
    and private.membership_allows_access(
      membership.status,
      membership.role,
      membership.guest_access_expires_at,
      membership.onboarding_method,
      membership.account_setup_status
    )
  limit 1;
$$;

ALTER FUNCTION private.current_ensemble_voice_group_id(target_ensemble_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_membership_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select membership.id
  from public.organization_memberships as membership
  where (select private.current_auth_user_id()) is not null
    and membership.user_id = (select private.current_auth_user_id())
    and private.membership_allows_access(
      membership.status,
      membership.role,
      membership.guest_access_expires_at,
      membership.onboarding_method,
      membership.account_setup_status
    )
  limit 1;
$$;

ALTER FUNCTION private.current_membership_id() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_storage_read_scopes() RETURNS TABLE(scopes jsonb)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
with requester as materialized (
    select private.current_auth_user_id() as user_id
  ),
  active_memberships as materialized (
    select
      membership.organization_membership_id as id,
      membership.member_role as role,
      membership.guest_can_view_sheet_music,
      membership.guest_access_expires_at
    from private.current_active_membership() as membership
  ),
  participants as materialized (
    select
      membership.role,
      membership.guest_can_view_sheet_music,
      ensemble_membership.ensemble_id,
      ensemble_membership.voice_group_id
    from active_memberships as membership
    join public.ensemble_memberships as ensemble_membership
      on ensemble_membership.organization_membership_id = membership.id
    join public.ensembles as ensemble
      on ensemble.id = ensemble_membership.ensemble_id
     and ensemble.status = 'active'
    where membership.role = 'member'
       or (
         membership.role = 'guest'
         and (
           membership.guest_access_expires_at is null
           or membership.guest_access_expires_at > pg_catalog.now()
         )
       )
  )
  select pg_catalog.jsonb_build_object(
    'userId', (select requester.user_id from requester),
    'memberships', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'role', membership.role,
          'guestCanViewSheetMusic', membership.guest_can_view_sheet_music
        )
      )
      from active_memberships as membership
    ), '[]'::jsonb),
    'participants', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'role', participant.role,
          'guestCanViewSheetMusic', participant.guest_can_view_sheet_music,
          'ensembleId', participant.ensemble_id,
          'voiceGroupId', participant.voice_group_id
        ) order by participant.ensemble_id
      )
      from participants as participant
    ), '[]'::jsonb)
  ) as scopes;
$$;

ALTER FUNCTION private.current_storage_read_scopes() OWNER TO phase3_authorization_owner;

COMMENT ON FUNCTION private.current_storage_read_scopes() IS 'Compact caller identity, active Organization memberships, and active Ensemble/Voice Group participation for exact Storage candidate authorization.';

CREATE FUNCTION private.current_user_authorized_pdf_piece_files() RETURNS TABLE(piece_file_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct file.id
  from public.piece_files as file
  join private.current_user_readable_piece_file_keys() as readable
    on readable.piece_id = file.piece_id
   and readable.piece_file_id = file.id
  join private.current_user_content_access() as content_reader
    on TRUE
  where file.file_type = 'pdf';
$$;

ALTER FUNCTION private.current_user_authorized_pdf_piece_files() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_content_access() RETURNS TABLE(allowed boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select true
  from private.current_active_membership() as membership
  where membership.member_role in ('owner', 'admin', 'member');
$$;

ALTER FUNCTION private.current_user_content_access() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_manageable_rehearsal_attendance_targets() RETURNS TABLE(rehearsal_id uuid, user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct
    manageable.rehearsal_id,
    target_membership.user_id
  from private.current_user_manageable_rehearsals() as manageable
  join public.ensemble_memberships as ensemble_membership
    on ensemble_membership.ensemble_id = manageable.ensemble_id
  join public.organization_memberships as target_membership
    on target_membership.id = ensemble_membership.organization_membership_id
  where target_membership.status = 'active'
    and target_membership.role in ('owner', 'admin', 'member');
$$;

ALTER FUNCTION private.current_user_manageable_rehearsal_attendance_targets() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_manageable_rehearsals() RETURNS TABLE(rehearsal_id uuid, ensemble_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select rehearsal.id, rehearsal.ensemble_id
  from public.rehearsals as rehearsal
  join private.current_user_managed_active_ensembles() as manageable
    on manageable.ensemble_id = rehearsal.ensemble_id
  where rehearsal.ensemble_id is not null;
$$;

ALTER FUNCTION private.current_user_manageable_rehearsals() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_managed_active_ensembles() RETURNS TABLE(ensemble_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select ensemble.id
  from public.ensembles as ensemble
  join private.current_user_management_access() as managed
    on TRUE
  where ensemble.status = 'active';
$$;

ALTER FUNCTION private.current_user_managed_active_ensembles() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_managed_active_practice_sections() RETURNS TABLE(practice_section_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select section.id
  from public.practice_sections as section
  join public.pieces as piece
    on piece.id = section.piece_id
   and piece.is_visible = true
  join private.current_user_management_access() as managed
    on TRUE
  where section.is_active = true;
$$;

ALTER FUNCTION private.current_user_managed_active_practice_sections() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_management_access() RETURNS TABLE(allowed boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select true
  from private.current_active_membership() as membership
  where membership.member_role in ('owner', 'admin');
$$;

ALTER FUNCTION private.current_user_management_access() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_participant_ensembles() RETURNS TABLE(ensemble_id uuid, member_role text, voice_group_id uuid, guest_can_view_sheet_music boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
 RETURN QUERY

  select
    ensemble_membership.ensemble_id,
    membership.member_role,
    ensemble_membership.voice_group_id,
    membership.guest_can_view_sheet_music
  from private.current_active_membership() as membership
  join public.ensemble_memberships as ensemble_membership
    on ensemble_membership.organization_membership_id =
     membership.organization_membership_id
  join public.ensembles as ensemble
    on ensemble.id = ensemble_membership.ensemble_id
   and ensemble.status = 'active'
  where membership.member_role = 'member'
     or (
       membership.member_role = 'guest'
       and (
         membership.guest_access_expires_at is null
         or membership.guest_access_expires_at > pg_catalog.now()
       )
     );

END;
$$;

ALTER FUNCTION private.current_user_participant_ensembles() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_ensemble_piece_files() RETURNS TABLE(ensemble_id uuid, piece_id uuid, piece_file_id uuid)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
 RETURN QUERY

  select distinct
    readable.ensemble_id,
    readable.piece_id,
    file.id
  from private.current_user_readable_ensemble_pieces() as readable
  join public.piece_files as file
    on file.piece_id = readable.piece_id
  join public.ensemble_piece_file_audiences as audience
    on audience.ensemble_id = readable.ensemble_id
   and audience.ensemble_piece_id = readable.ensemble_piece_id
   and audience.piece_id = readable.piece_id
   and audience.piece_file_id = file.id
  where (
    readable.member_role = 'member'
    and (
      (file.file_type = 'audio' or (file.file_type = 'musicxml' and file.is_musicxml_playback))
      or audience.audience_scope = 'all'
      or (
        audience.audience_scope = 'selected'
        and exists (
          select 1
          from public.ensemble_piece_file_voice_groups as voice_audience
          where voice_audience.ensemble_id = audience.ensemble_id
            and voice_audience.audience_id = audience.id
            and voice_audience.voice_group_id = readable.voice_group_id
        )
      )
    )
  )
  or (
    readable.member_role = 'guest'
    and readable.guest_can_view_sheet_music = true
    and file.file_type = 'pdf'
    and file.is_sheet_music = true
    and audience.audience_scope = 'all'
  );

END;
$$;

ALTER FUNCTION private.current_user_readable_ensemble_piece_files() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_ensemble_pieces() RETURNS TABLE(ensemble_id uuid, ensemble_piece_id uuid, piece_id uuid, member_role text, voice_group_id uuid, guest_can_view_sheet_music boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
 RETURN QUERY

  select distinct
    participant.ensemble_id,
    association.id,
    association.piece_id,
    participant.member_role,
    participant.voice_group_id,
    participant.guest_can_view_sheet_music
  from private.current_user_participant_ensembles() as participant
  join public.ensemble_pieces as association
    on association.ensemble_id = participant.ensemble_id
  join public.pieces as piece
    on piece.id = association.piece_id
   and piece.is_visible = true
  where (
    association.status = 'active'
    or (
      association.status = 'archived'
      and piece.status = 'archived'
    )
  )
  and (
    participant.member_role <> 'guest'
    or exists (
      select 1
      from public.project_pieces as project_piece
      join public.projects as project
        on project.id = project_piece.project_id
       and project.is_published = true
      join public.project_ensembles as project_ensemble
        on project_ensemble.project_id = project.id
       and project_ensemble.ensemble_id = participant.ensemble_id
      where project_piece.piece_id = association.piece_id
    )
  );

END;
$$;

ALTER FUNCTION private.current_user_readable_ensemble_pieces() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_piece_file_keys() RETURNS TABLE(piece_id uuid, piece_file_id uuid)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
 RETURN QUERY

  with readable_piece_keys as materialized (
    select distinct readable.piece_id
    from private.current_user_readable_ensemble_pieces() as readable
    where readable.member_role = 'member'
  ),
  member_ensembles as materialized (
    select participant.ensemble_id
    from private.current_user_participant_ensembles() as participant
    where participant.member_role = 'member'
  )
  select
    exact_file.piece_id,
    exact_file.piece_file_id
  from private.current_user_readable_ensemble_piece_files() as exact_file

  union

  select
    track.piece_id,
    track.piece_file_id
  from public.playback_tracks as track
  join public.playback_sets as playback_set
    on playback_set.piece_id = track.piece_id
   and playback_set.ensemble_id = track.ensemble_id
   and playback_set.id = track.playback_set_id
   and playback_set.mode = 'mixer_ready'
   and playback_set.synchronization_status = 'duration_validated'
  join member_ensembles as ensemble_scope
    on ensemble_scope.ensemble_id = track.ensemble_id
  join readable_piece_keys as piece_scope
    on piece_scope.piece_id = track.piece_id

  union

  select file.piece_id, file.id
  from public.piece_files as file
  join private.current_user_management_access() as managed
    on TRUE;

END;
$$;

ALTER FUNCTION private.current_user_readable_piece_file_keys() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_piece_files() RETURNS TABLE(piece_file_id uuid)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
 RETURN QUERY

  with active_memberships as materialized (
    select
      membership.organization_membership_id,
      membership.member_role as role,
      membership.guest_can_view_sheet_music,
      membership.guest_access_expires_at
    from private.current_active_membership() as membership
  ),
  management_organizations as materialized (
    select true as allowed
    from active_memberships as membership
    where membership.role in ('owner', 'admin')
  ),
  participant_ensembles as materialized (
    select
      membership.organization_membership_id,
      membership.role,
      membership.guest_can_view_sheet_music,
      ensemble_membership.ensemble_id,
      ensemble_membership.voice_group_id
    from active_memberships as membership
    join public.ensemble_memberships as ensemble_membership
      on ensemble_membership.organization_membership_id =
       membership.organization_membership_id
    join public.ensembles as ensemble
      on ensemble.id = ensemble_membership.ensemble_id
     and ensemble.status = 'active'
    where membership.role = 'member'
       or (
         membership.role = 'guest'
         and (
           membership.guest_access_expires_at is null
           or membership.guest_access_expires_at > pg_catalog.now()
         )
       )
  ),
  readable_ensemble_pieces as materialized (
    select
      participant.role,
      participant.guest_can_view_sheet_music,
      participant.ensemble_id,
      participant.voice_group_id,
      association.id as ensemble_piece_id,
      association.piece_id
    from participant_ensembles as participant
    join public.ensemble_pieces as association
      on association.ensemble_id = participant.ensemble_id
    join public.pieces as piece
      on piece.id = association.piece_id
     and piece.is_visible = true
    where (
      association.status = 'active'
      or (
        association.status = 'archived'
        and piece.status = 'archived'
      )
    )
    and (
      participant.role <> 'guest'
      or exists (
        select 1
        from public.project_pieces as project_piece
        join public.projects as project
          on project.id = project_piece.project_id
         and project.is_published = true
        join public.project_ensembles as project_ensemble
          on project_ensemble.project_id = project.id
         and project_ensemble.ensemble_id = participant.ensemble_id
        where project_piece.piece_id = association.piece_id
      )
    )
  ),
  audience_visible_files as materialized (
    select
      file.id as piece_file_id
    from readable_ensemble_pieces as readable_piece
    join public.piece_files as file
      on file.piece_id = readable_piece.piece_id
    join public.ensemble_piece_file_audiences as audience
      on audience.ensemble_id = readable_piece.ensemble_id
     and audience.ensemble_piece_id = readable_piece.ensemble_piece_id
     and audience.piece_id = readable_piece.piece_id
     and audience.piece_file_id = file.id
    where (
      readable_piece.role = 'member'
      and (
        (file.file_type = 'audio' or (file.file_type = 'musicxml' and file.is_musicxml_playback))
        or audience.audience_scope = 'all'
        or (
          audience.audience_scope = 'selected'
          and exists (
            select 1
            from public.ensemble_piece_file_voice_groups as voice_audience
            where voice_audience.ensemble_id = audience.ensemble_id
              and voice_audience.audience_id = audience.id
              and voice_audience.voice_group_id = readable_piece.voice_group_id
          )
        )
      )
    )
    or (
      readable_piece.role = 'guest'
      and readable_piece.guest_can_view_sheet_music = true
      and file.file_type = 'pdf'
      and file.is_sheet_music = true
      and audience.audience_scope = 'all'
    )
  ),
  member_readable_pieces as materialized (
    select distinct readable_piece.piece_id
    from readable_ensemble_pieces as readable_piece
    where readable_piece.role = 'member'
  ),
  mixer_visible_files as materialized (
    select
      track.piece_file_id
    from public.playback_tracks as track
    join public.playback_sets as playback_set
      on playback_set.piece_id = track.piece_id
     and playback_set.ensemble_id = track.ensemble_id
     and playback_set.id = track.playback_set_id
     and playback_set.mode = 'mixer_ready'
     and playback_set.synchronization_status = 'duration_validated'
    join participant_ensembles as participant
      on participant.ensemble_id = track.ensemble_id
     and participant.role = 'member'
    join member_readable_pieces as readable_piece
      on readable_piece.piece_id = track.piece_id
  )
  select file.id
  from public.piece_files as file
  join management_organizations as management
    on TRUE

  union

  select visible_file.piece_file_id
  from audience_visible_files as visible_file

  union

  select visible_file.piece_file_id
  from mixer_visible_files as visible_file;

END;
$$;

ALTER FUNCTION private.current_user_readable_piece_files() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_piece_keys() RETURNS TABLE(piece_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct readable.piece_id
  from private.current_user_readable_ensemble_pieces() as readable;
$$;

ALTER FUNCTION private.current_user_readable_piece_keys() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_pieces() RETURNS TABLE(authorization_keys text[])
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
with active_memberships as materialized (
    select
      membership.organization_membership_id,
      membership.member_role as role,
      membership.guest_access_expires_at
    from private.current_active_membership() as membership
  ),
  management_organizations as materialized (
    select true as allowed
    from active_memberships as membership
    where membership.role in ('owner', 'admin')
  ),
  participant_ensembles as materialized (
    select
      membership.role,
      ensemble_membership.ensemble_id
    from active_memberships as membership
    join public.ensemble_memberships as ensemble_membership
      on ensemble_membership.organization_membership_id =
       membership.organization_membership_id
    join public.ensembles as ensemble
      on ensemble.id = ensemble_membership.ensemble_id
     and ensemble.status = 'active'
    where membership.role = 'member'
       or (
         membership.role = 'guest'
         and (
           membership.guest_access_expires_at is null
           or membership.guest_access_expires_at > pg_catalog.now()
         )
       )
  ),
  participant_readable_pieces as materialized (
    select
      association.piece_id
    from participant_ensembles as participant
    join public.ensemble_pieces as association
      on association.ensemble_id = participant.ensemble_id
    join public.pieces as piece
      on piece.id = association.piece_id
     and piece.is_visible = true
    where (
      association.status = 'active'
      or (
        association.status = 'archived'
        and piece.status = 'archived'
      )
    )
    and (
      participant.role <> 'guest'
      or exists (
        select 1
        from public.project_pieces as project_piece
        join public.projects as project
          on project.id = project_piece.project_id
         and project.is_published = true
        join public.project_ensembles as project_ensemble
          on project_ensemble.project_id = project.id
         and project_ensemble.ensemble_id = participant.ensemble_id
        where project_piece.piece_id = association.piece_id
      )
    )
  ),
  authorization_scope as materialized (
    select
      'manage' as authorization_key
    from management_organizations as management

    union

    select
      'piece:' || readable_piece.piece_id::text
    from participant_readable_pieces as readable_piece
  )
  select coalesce(
    pg_catalog.array_agg(
      scope.authorization_key
      order by scope.authorization_key
    ),
    array[]::text[]
  ) as authorization_keys
  from authorization_scope as scope;
$$;

ALTER FUNCTION private.current_user_readable_pieces() OWNER TO phase3_authorization_owner;

COMMENT ON FUNCTION private.current_user_readable_pieces() IS 'Caller-scoped Piece authorization keys for the SELECT policy. Hoists identity, active Organization membership, management scope, exact active Ensemble membership, association state, and guest Project publication into one statement-level InitPlan evaluation; Organization keys preserve same-statement management RETURNING behavior.';

CREATE FUNCTION private.current_user_readable_playback_tracks() RETURNS TABLE(playback_track_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
with readable_files as materialized (
    select readable.piece_id, readable.piece_file_id
    from private.current_user_readable_piece_file_keys() as readable
  ),
  readable_piece_keys as materialized (
    select distinct readable.piece_id
    from private.current_user_readable_ensemble_pieces() as readable
    where readable.member_role = 'member'
  ),
  member_ensembles as materialized (
    select participant.ensemble_id
    from private.current_user_participant_ensembles() as participant
    where participant.member_role = 'member'
  )
  select track.id
  from public.playback_tracks as track
  join public.playback_sets as playback_set
    on playback_set.id = track.playback_set_id
   and playback_set.mode = 'traditional'
  join readable_files as readable
    on readable.piece_id = track.piece_id
   and readable.piece_file_id = track.piece_file_id

  union

  select track.id
  from public.playback_tracks as track
  join public.playback_sets as playback_set
    on playback_set.piece_id = track.piece_id
   and playback_set.ensemble_id = track.ensemble_id
   and playback_set.id = track.playback_set_id
   and playback_set.mode = 'mixer_ready'
   and playback_set.synchronization_status = 'duration_validated'
  join member_ensembles as ensemble_scope
    on ensemble_scope.ensemble_id = track.ensemble_id
  join readable_piece_keys as piece_scope
    on piece_scope.piece_id = track.piece_id;
$$;

ALTER FUNCTION private.current_user_readable_playback_tracks() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_practice_assignments() RETURNS TABLE(ensemble_id uuid, practice_assignment_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct
    assignment.ensemble_id,
    assignment.id
  from public.practice_assignments as assignment
  left join public.practice_assignment_retention_policy as retention
    on retention.ensemble_id = assignment.ensemble_id
  join private.current_user_participant_ensembles() as participant
    on participant.ensemble_id = assignment.ensemble_id
   and participant.member_role = 'member'
  where assignment.ensemble_id is not null
    and assignment.is_active = true
    and (
      assignment.audience_scope = 'all'
      or (
        assignment.audience_scope = 'selected'
        and participant.voice_group_id is not null
        and exists (
          select 1
          from public.practice_assignment_voice_groups as audience
          where audience.ensemble_id = assignment.ensemble_id
            and audience.practice_assignment_id = assignment.id
            and audience.voice_group_id = participant.voice_group_id
        )
      )
    )
    and (assignment.due_at is null or assignment.due_at >
      (select pg_catalog.now()) - coalesce(retention.member_visible_days, 30) * interval '24 hours')
    and not exists (
      select 1
      from public.user_resource_activity as activity
      where activity.user_id = (select private.current_auth_user_id())
        and activity.resource_type = 'practice_assignment'
        and activity.resource_id = assignment.id
        and activity.completed_at is not null
        and assignment.due_at <= (select pg_catalog.now())
          - coalesce(retention.completed_visible_days, 0) * interval '24 hours'
    )
    and (
      assignment.piece_id is null
      or exists (
        select 1
        from private.current_user_readable_ensemble_pieces() as readable_piece
        where readable_piece.ensemble_id = assignment.ensemble_id
          and readable_piece.piece_id = assignment.piece_id
          and readable_piece.member_role = 'member'
      )
    )
    and (
      assignment.rehearsal_id is null
      or exists (
        select 1
        from private.current_user_readable_rehearsals() as readable_rehearsal
        where readable_rehearsal.rehearsal_id = assignment.rehearsal_id
      )
    );
$$;

ALTER FUNCTION private.current_user_readable_practice_assignments() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_projects() RETURNS TABLE(project_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct project.id
  from public.projects as project
  join public.project_ensembles as association
    on association.project_id = project.id
  join private.current_user_participant_ensembles() as participant
    on participant.ensemble_id = association.ensemble_id
  where project.is_published = true;
$$;

ALTER FUNCTION private.current_user_readable_projects() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_rehearsal_piece_keys() RETURNS TABLE(rehearsal_id uuid, piece_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct
    readable_rehearsal.rehearsal_id,
    readable_piece.piece_id
  from private.current_user_readable_rehearsals() as readable_rehearsal
  join private.current_user_readable_ensemble_pieces() as readable_piece
    on readable_piece.ensemble_id = readable_rehearsal.ensemble_id;
$$;

ALTER FUNCTION private.current_user_readable_rehearsal_piece_keys() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_rehearsal_practice_sections() RETURNS TABLE(rehearsal_id uuid, practice_section_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct
    link.rehearsal_id,
    link.practice_section_id
  from public.rehearsal_practice_sections as link
  join private.current_user_readable_rehearsals() as readable_rehearsal
    on readable_rehearsal.rehearsal_id = link.rehearsal_id
  join public.practice_sections as section
    on section.id = link.practice_section_id
   and section.is_active = true
  join public.pieces as piece
    on piece.id = section.piece_id
   and piece.is_visible = true
  left join private.current_user_participant_ensembles() as participant
    on participant.ensemble_id = link.ensemble_id
   and participant.member_role = 'member'
  where exists (select 1
    from private.current_user_management_access() as managed
  )
  or link.target_voice_group_id is null
  or link.target_voice_group_id = participant.voice_group_id;
$$;

ALTER FUNCTION private.current_user_readable_rehearsal_practice_sections() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_rehearsals() RETURNS TABLE(rehearsal_id uuid, ensemble_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select manageable.rehearsal_id, manageable.ensemble_id
  from private.current_user_manageable_rehearsals() as manageable

  union

  select
    rehearsal.id,
    rehearsal.ensemble_id
  from public.rehearsals as rehearsal
  join private.current_user_participant_ensembles() as participant
    on participant.ensemble_id = rehearsal.ensemble_id
   and participant.member_role = 'member'
  where rehearsal.ensemble_id is not null
    and rehearsal.member_hidden_at is null
    and (
      rehearsal.audience_scope = 'all'
      or (
        rehearsal.audience_scope = 'selected'
        and participant.voice_group_id is not null
        and exists (
          select 1
          from public.rehearsal_voice_groups as audience
          where audience.ensemble_id = rehearsal.ensemble_id
            and audience.rehearsal_id = rehearsal.id
            and audience.voice_group_id = participant.voice_group_id
        )
      )
    );
$$;

ALTER FUNCTION private.current_user_readable_rehearsals() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_shared_practice_sections() RETURNS TABLE(practice_section_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct section.id
  from public.practice_sections as section
  join private.current_user_readable_ensemble_pieces() as readable_piece
    on readable_piece.piece_id = section.piece_id
   and readable_piece.member_role = 'member'
  join public.ensemble_practice_section_audiences as audience
    on audience.ensemble_id = readable_piece.ensemble_id
   and audience.ensemble_piece_id = readable_piece.ensemble_piece_id
   and audience.piece_id = readable_piece.piece_id
   and audience.practice_section_id = section.id
  where section.is_active = true
    and audience.is_active = true
    and (
      audience.audience_scope = 'all'
      or (
        audience.audience_scope = 'selected'
        and exists (
          select 1
          from public.ensemble_practice_section_voice_groups as link
          where link.ensemble_id = audience.ensemble_id
            and link.audience_id = audience.id
            and link.voice_group_id = readable_piece.voice_group_id
        )
      )
    );
$$;

ALTER FUNCTION private.current_user_readable_shared_practice_sections() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.current_user_readable_voice_groups() RETURNS TABLE(ensemble_id uuid, voice_group_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select distinct
    voice_group.ensemble_id,
    voice_group.id
  from private.current_active_membership() as membership
  join public.ensemble_memberships as ensemble_membership
    on ensemble_membership.organization_membership_id =
     membership.organization_membership_id
  join public.ensembles as ensemble
    on ensemble.id = ensemble_membership.ensemble_id
   and ensemble.status = 'active'
  join public.voice_groups as voice_group
    on voice_group.ensemble_id = ensemble_membership.ensemble_id
  where voice_group.is_active = true
     or voice_group.id = ensemble_membership.voice_group_id;
$$;

ALTER FUNCTION private.current_user_readable_voice_groups() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.delete_organization_member_activity(target_user_id uuid) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  deleted_rows bigint;
  deleted_total bigint := 0;
begin
  if target_user_id is null then
    raise exception
      'Activity deletion requires an identity'
      using errcode = '22004';
  end if;

  delete from public.user_piece_activity as activity
  where activity.user_id = target_user_id;
  get diagnostics deleted_rows = row_count;
  deleted_total := deleted_total + deleted_rows;

  delete from public.user_resource_activity as activity
  where activity.user_id = target_user_id;
  get diagnostics deleted_rows = row_count;
  deleted_total := deleted_total + deleted_rows;

  delete from public.user_activity_summary as activity
  where activity.user_id = target_user_id;
  get diagnostics deleted_rows = row_count;
  deleted_total := deleted_total + deleted_rows;

  return deleted_total;
end;
$$;

ALTER FUNCTION private.delete_organization_member_activity(target_user_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.delete_profile_projection(target_user_id uuid) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  removed bigint;
begin
  if target_user_id is null then
    raise exception 'Profile projection removal requires an identity'
      using errcode = '22004';
  end if;

  with removed_rows as (
    delete from public.profiles as projection
    where projection.id = target_user_id
    returning projection.id
  )
  select pg_catalog.count(*)::bigint into removed from removed_rows;

  return removed;
end;
$$;

ALTER FUNCTION private.delete_profile_projection(target_user_id uuid) OWNER TO phase1a_compatibility_owner;

COMMENT ON FUNCTION private.delete_profile_projection(target_user_id uuid) IS 'Removes the retained one-way profiles projection for one identity. Owned by the projection own role; exists so self-service deletion clears the Batch B legacy_profile_exists blocker explicitly instead of relying on a cascade that does not exist.';

CREATE FUNCTION private.enforce_active_organization_owner() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare

  affected_organization_status text;
  owner_state_changed boolean;
begin

  owner_state_changed := case
    when tg_op = 'INSERT' then true
    when tg_op = 'DELETE' then old.role = 'owner' and old.status = 'active'
    else (old.role = 'owner' and old.status = 'active') is distinct from
         (new.role = 'owner' and new.status = 'active')
  end;

  if not owner_state_changed then
    return coalesce(new, old);
  end if;

  -- Every owner-affecting canonical membership write reaches this deferred
  -- point while still holding its membership-row lock. Updating the shared
  -- choir row gives all such writes the same membership -> choir
  -- lock order. The row version change is intentional: under REPEATABLE READ,
  -- a concurrent transaction with an older snapshot aborts instead of counting
  -- a stale owner as active after waiting for the choir lock.
  update public.choir
  set updated_at = updated_at

  returning status into affected_organization_status;

  if not found then
    raise exception 'Membership organization was not found';
  end if;

  if affected_organization_status = 'active'
  and exists (
    select 1
    from public.organization_memberships

  )
  and not exists (
    select 1
    from public.organization_memberships
    where status = 'active'
      and role = 'owner'
  ) then
    raise exception 'An active organization with memberships must retain an active owner';
  end if;

  return coalesce(new, old);
end;
$$;

ALTER FUNCTION private.enforce_active_organization_owner() OWNER TO postgres;

CREATE FUNCTION private.enqueue_auth_identity_evaluation(target_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if target_user_id is null then
    return;
  end if;

  -- Idempotent by construction. A repeated enqueue for an identity already
  -- waiting is a no-op; one whose previous evaluation finished is reopened,
  -- because the organization-local state that made it a candidate has changed
  -- again. Either way exactly one row per identity ever exists.
  insert into private.auth_identity_evaluation_queue as queue (
    user_id, status, eligible_after
  )
  values (
    target_user_id,
    'pending',
    pg_catalog.now() + private.auth_identity_deletion_grace_period()
  )
  on conflict (user_id) do update
    set status = 'pending',
        requested_at = pg_catalog.now(),
        updated_at = pg_catalog.now(),
        eligible_after = pg_catalog.now()
          + private.auth_identity_deletion_grace_period(),
        attempt_count = 0,
        last_result_code = null,
        claimed_at = null,
        claim_token = null
    where queue.status is distinct from 'pending';
end;
$$;

ALTER FUNCTION private.enqueue_auth_identity_evaluation(target_user_id uuid) OWNER TO phase3_control_plane_owner;

COMMENT ON FUNCTION private.enqueue_auth_identity_evaluation(target_user_id uuid) IS 'Records that a global Auth identity should be evaluated for orphan status later. Idempotent, returns nothing, performs no Auth deletion, discloses nothing, and is callable only from control-plane functions.';

CREATE FUNCTION private.enqueue_auth_identity_evaluation_if_absent(target_user_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  inserted_rows integer;
begin
  if target_user_id is null then
    return false;
  end if;

  insert into private.auth_identity_evaluation_queue (
    user_id, status, eligible_after
  )
  values (
    target_user_id,
    'pending',
    pg_catalog.now() + private.auth_identity_deletion_grace_period()
  )
  on conflict (user_id) do nothing;

  get diagnostics inserted_rows = row_count;
  return inserted_rows = 1;
end;
$$;

ALTER FUNCTION private.enqueue_auth_identity_evaluation_if_absent(target_user_id uuid) OWNER TO phase3_control_plane_owner;

COMMENT ON FUNCTION private.enqueue_auth_identity_evaluation_if_absent(target_user_id uuid) IS 'Records a global Auth identity evaluation only when the queue holds no row for it. Contains no UPDATE, so reconciliation cannot reset a failed or exhausted job, shorten a backoff, or disturb a live claim. Returns whether a row was inserted.';

CREATE FUNCTION private.enqueue_orphaned_auth_identity(target_user_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  blocker text;
begin
  if target_user_id is null then
    return false;
  end if;

  blocker := private.auth_identity_deletion_blocker(target_user_id);

  -- The grace period is the expected state here -- the identity was created
  -- moments ago -- so it must not prevent the row from being recorded. Every
  -- other blocker means this is not an orphan and nothing should be enqueued.
  if blocker is not null and blocker <> 'identity_grace_period' then
    return false;
  end if;

  perform private.enqueue_auth_identity_evaluation(target_user_id);
  return true;
end;
$$;

ALTER FUNCTION private.enqueue_orphaned_auth_identity(target_user_id uuid) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.enqueue_orphaned_auth_identity(target_user_id uuid) IS 'Enqueues an Auth identity that holds no application relationship at all -- the failed-onboarding orphan case. Refuses any identity that is still referenced, so it can never schedule an evaluation of a live member.';

CREATE FUNCTION private.ensemble_exists(target_ensemble_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and exists (
      select 1
      from public.ensembles as ensemble
      where ensemble.id = target_ensemble_id
    );
$$;

ALTER FUNCTION private.ensemble_exists(target_ensemble_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.ensemble_is_active(target_ensemble_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and private.organization_is_active()
    and exists (
      select 1
      from public.ensembles as ensemble
      where ensemble.id = target_ensemble_id
        and ensemble.status = 'active'
    );
$$;

ALTER FUNCTION private.ensemble_is_active(target_ensemble_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.ensure_active_voice_group_reference() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  next_voice_group_id uuid;
begin
  next_voice_group_id := new.voice_group_id;

  if next_voice_group_id is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and next_voice_group_id is not distinct from old.voice_group_id
  then
    return new;
  end if;

  if not exists (
    select 1
    from public.voice_groups as voice_group
    where voice_group.id = next_voice_group_id
      and voice_group.is_active = true
  ) then
    raise exception 'Inactive voice groups cannot be selected for new assignments'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.ensure_active_voice_group_reference() OWNER TO postgres;

CREATE FUNCTION private.expire_guest_memberships() RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  expired_count bigint;
begin
  -- Makes concurrent or overlapping runs safe: the second run waits and then
  -- finds nothing left to do.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('private.expire_guest_memberships', 0)
  );

  with expired as (
    update public.organization_memberships as membership
    set status = 'inactive',
        deactivated_at = coalesce(membership.deactivated_at, pg_catalog.now()),
        deactivation_reason = coalesce(
          membership.deactivation_reason,
          'guest_access_expired'
        )
    where membership.role = 'guest'
      and membership.status = 'active'
      and membership.guest_access_expires_at is not null
      and membership.guest_access_expires_at <= pg_catalog.now()
    returning membership.id
  )
  select pg_catalog.count(*)::bigint into expired_count from expired;

  -- Aggregate only: no organization, membership, user, or address is logged.
  raise log 'Expired guest cleanup deactivated % memberships', expired_count;
  return expired_count;
end;
$$;

ALTER FUNCTION private.expire_guest_memberships() OWNER TO phase3_control_plane_owner;

COMMENT ON FUNCTION private.expire_guest_memberships() IS 'Releases the seat held by an expired guest membership by moving it to inactive. Idempotent, never deletes a membership or an Auth identity, and is not scheduled by this migration.';

CREATE FUNCTION private.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) RETURNS TABLE(id uuid, display_name text, voice_group_id uuid, voice_group_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
with requester as (
    select ensemble_membership.ensemble_id,
           ensemble_membership.voice_group_id
    from public.ensemble_memberships as ensemble_membership
    join public.organization_memberships as organization_membership
      on organization_membership.id = ensemble_membership.organization_membership_id
    join public.voice_groups as voice_group
      on voice_group.ensemble_id = ensemble_membership.ensemble_id
     and voice_group.id = ensemble_membership.voice_group_id
    where target_ensemble_id is not null
      and target_voice_group_id is not null
      and private.organization_is_active()
      and private.ensemble_is_active(target_ensemble_id)
      and ensemble_membership.ensemble_id = target_ensemble_id
      and ensemble_membership.voice_group_id = target_voice_group_id
      and organization_membership.user_id = (select private.current_auth_user_id())
      and organization_membership.status = 'active'
      and private.membership_setup_allows_access(
        organization_membership.onboarding_method,
        organization_membership.account_setup_status
      )
      and (
        organization_membership.role <> 'guest'
        or organization_membership.guest_access_expires_at is null
        or organization_membership.guest_access_expires_at > pg_catalog.now()
      )
  )
  select member.user_id,
         coalesce(member.display_name, ''),
         exact_membership.voice_group_id,
         voice_group.name
  from requester
  join public.ensemble_memberships as exact_membership
    on exact_membership.ensemble_id = requester.ensemble_id
   and exact_membership.voice_group_id = requester.voice_group_id
  join public.organization_memberships as member
    on member.id = exact_membership.organization_membership_id
  join public.voice_groups as voice_group
    on voice_group.ensemble_id = exact_membership.ensemble_id
   and voice_group.id = exact_membership.voice_group_id
  where member.status = 'active'
    and (
      member.role <> 'guest'
      or member.guest_access_expires_at is null
      or member.guest_access_expires_at > pg_catalog.now()
    )
  order by pg_catalog.lower(coalesce(member.display_name, '')), member.user_id;
$$;

ALTER FUNCTION private.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.guard_delegated_admin_invitation_management() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  affects_admin_authority boolean := false;
begin
  if tg_op = 'INSERT' then
    affects_admin_authority := new.intended_role = 'admin';
  elsif tg_op = 'DELETE' then
    affects_admin_authority := old.intended_role = 'admin'
      and old.accepted_at is null
      and old.cancelled_at is null;
  else
    -- Invitation acceptance is recipient self-service. Its authorization was
    -- established when the invitation was created, so a later Owner policy
    -- change does not invalidate the valid pending invitation.
    if old.intended_role = 'admin'
       and old.auth_user_id = actor_user_id
       and old.accepted_at is null
       and new.accepted_at is not null
       and old.cancelled_at is not distinct from new.cancelled_at
       and old.intended_role is not distinct from new.intended_role then
      return new;
    end if;

    affects_admin_authority := (
      old.intended_role is distinct from new.intended_role
      and (
        old.intended_role = 'admin'
        or new.intended_role = 'admin'
      )
    ) or (
      old.intended_role = 'admin'
      and old.accepted_at is null
      and old.cancelled_at is null
      and (
        old.cancelled_at is distinct from new.cancelled_at
        or old.delivery_status is distinct from new.delivery_status
        or old.last_sent_at is distinct from new.last_sent_at
        or old.expires_at is distinct from new.expires_at
        or old.auth_user_id is distinct from new.auth_user_id
      )
    );
  end if;

  if affects_admin_authority
     and not private.admin_management_governance_allows_actor() then
    raise exception 'admin_management_restricted_to_owner'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.guard_delegated_admin_invitation_management() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.guard_delegated_admin_membership_management() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  affects_admin_authority boolean := false;
begin
  -- Self-service account deletion has its own authorization checks.
  if actor_user_id is null
     or actor_user_id = (case when tg_op = 'DELETE'
       then old.user_id else new.user_id end) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    affects_admin_authority :=
      private.membership_represents_admin_authority(
        new.user_id,
        new.email_normalized,
        new.role
      );
  elsif tg_op = 'DELETE' then
    affects_admin_authority :=
      private.membership_represents_admin_authority(
        old.user_id,
        old.email_normalized,
        old.role
      );
  else
    -- Voice group, display, and guest-detail edits are not Admin-authority
    -- management. Role/status changes are; resending an Admin invitation is
    -- represented by restoring its pending onboarding state.
    affects_admin_authority := (
      old.role is distinct from new.role
      or old.status is distinct from new.status
      or (
        old.account_setup_status is distinct from new.account_setup_status
        and new.account_setup_status = 'invited'
      )
    ) and (
      private.membership_represents_admin_authority(
        old.user_id,
        old.email_normalized,
        old.role
      )
      or private.membership_represents_admin_authority(
        new.user_id,
        new.email_normalized,
        new.role
      )
    );
  end if;

  if affects_admin_authority
     and not private.admin_management_governance_allows_actor() then
    raise exception 'admin_management_restricted_to_owner'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.guard_delegated_admin_membership_management() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.guard_ensemble_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.id is distinct from old.id then
    raise exception 'Ensemble identity is immutable';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.guard_ensemble_identity() OWNER TO postgres;

CREATE FUNCTION private.guard_ensemble_membership_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.id is distinct from old.id
     or new.organization_membership_id is distinct from old.organization_membership_id
     or new.ensemble_id is distinct from old.ensemble_id then
    raise exception 'Ensemble membership identity is immutable';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.guard_ensemble_membership_identity() OWNER TO postgres;

CREATE FUNCTION private.guard_ensemble_piece_file_audience_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.id is distinct from old.id
     or new.ensemble_id is distinct from old.ensemble_id
     or new.ensemble_piece_id is distinct from old.ensemble_piece_id
     or new.piece_id is distinct from old.piece_id
     or new.piece_file_id is distinct from old.piece_file_id then
    raise exception 'Ensemble Piece-file audience identity is immutable';
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.guard_ensemble_piece_file_audience_identity() OWNER TO postgres;

CREATE FUNCTION private.guard_ensemble_piece_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.id is distinct from old.id
     or new.ensemble_id is distinct from old.ensemble_id
     or new.piece_id is distinct from old.piece_id then
    raise exception 'Ensemble Piece identity is immutable';
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.guard_ensemble_piece_identity() OWNER TO postgres;

CREATE FUNCTION private.guard_membership_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id then
    raise exception 'Membership identity and organization are immutable';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.guard_membership_identity() OWNER TO postgres;

CREATE FUNCTION private.guard_organization_admin_governance_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.admins_can_manage_admins is not distinct from old.admins_can_manage_admins then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.status <> 'active'
     or not exists (
       select 1
       from public.organization_memberships as membership
       where membership.user_id = private.current_auth_user_id()
         and membership.status = 'active'
         and membership.role = 'owner'
     ) then
    raise exception 'organization_governance_owner_required'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.guard_organization_admin_governance_update() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.guard_organization_settings_compatibility() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.id is distinct from old.id then
    raise exception 'Organization identity is immutable';
  end if;

  if pg_trigger_depth() = 1
     and new.is_active is distinct from old.is_active then
    raise exception 'Organization lifecycle changes must use the canonical organization model';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.guard_organization_settings_compatibility() OWNER TO postgres;

CREATE FUNCTION private.guard_practice_assignment_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.id is distinct from old.id
     or (
       old.ensemble_id is not null
       and new.ensemble_id is distinct from old.ensemble_id
     ) then
    raise exception 'Practice Assignment identity and assigned Ensemble are immutable';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.guard_practice_assignment_identity() OWNER TO postgres;

CREATE FUNCTION private.guard_rehearsal_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.id is distinct from old.id
     or (
       old.ensemble_id is not null
       and new.ensemble_id is distinct from old.ensemble_id
     ) then
    raise exception 'Rehearsal identity and assigned Ensemble are immutable';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.guard_rehearsal_identity() OWNER TO postgres;

CREATE FUNCTION private.has_active_membership() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select (select private.current_auth_user_id()) is not null
    and exists (
      select 1
      from public.organization_memberships as membership
      where membership.user_id = (select private.current_auth_user_id())
        and membership.status = 'active'
        and private.membership_guest_access_is_current(
          membership.role,
          membership.guest_access_expires_at
        )
    );
$$;

ALTER FUNCTION private.has_active_membership() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.has_ensemble_membership(target_ensemble_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and (select private.current_auth_user_id()) is not null
    and private.ensemble_is_active(
      target_ensemble_id
    )
    and exists (
      select 1
      from public.ensemble_memberships as ensemble_membership
      join public.organization_memberships as membership
        on membership.id = ensemble_membership.organization_membership_id
      where ensemble_membership.ensemble_id = target_ensemble_id
        and membership.user_id = (select private.current_auth_user_id())
        and private.membership_allows_access(
          membership.status,
          membership.role,
          membership.guest_access_expires_at,
          membership.onboarding_method,
          membership.account_setup_status
        )
    );
$$;

ALTER FUNCTION private.has_ensemble_membership(target_ensemble_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.has_exact_ensemble_access(target_ensemble_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or (
        (
          private.has_org_capability(
            'content_read'
          )
          or private.is_active_guest()
        )
        and private.has_ensemble_membership(
          target_ensemble_id
        )
      )
    );
$$;

ALTER FUNCTION private.has_exact_ensemble_access(target_ensemble_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.has_finalized_storage_binding(target_bucket_id text, target_object_name text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select exists (
    select 1
    from private.storage_object_bindings as binding
    join public.choir as organization
      on true
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.state = 'finalized'
      and binding.resource_id is not null
      and organization.status = 'active'

      and private.storage_binding_reference_exists(
        binding.bucket_id,
        binding.object_name,
        binding.resource_kind,
        binding.resource_id
      )
  );
$$;

ALTER FUNCTION private.has_finalized_storage_binding(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.has_org_capability(capability text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select private.organization_is_active()
    and (select private.current_auth_user_id()) is not null
    and exists (
      select 1
      from public.organization_memberships as membership
      where membership.user_id = (select private.current_auth_user_id())
        and private.membership_allows_access(
          membership.status,
          membership.role,
          membership.guest_access_expires_at,
          membership.onboarding_method,
          membership.account_setup_status
        )
        and membership.role = any(
          case capability
            when 'content_read'
              then array['owner', 'admin', 'member']::text[]
            when 'content_management'
              then array['owner', 'admin']::text[]
            when 'member_directory_read'
              then array['owner', 'admin']::text[]
            when 'membership_administration'
              then array['owner', 'admin']::text[]
            when 'role_administration'
              then array['owner', 'admin']::text[]
            when 'voice_groups_management'
              then array['owner', 'admin']::text[]
            when 'owner_transfer'
              then array['owner']::text[]
            when 'organization_settings_management'
              then array['owner', 'admin']::text[]
            when 'audit_read'
              then array['owner', 'admin']::text[]

            else array[]::text[]
          end
        )
    );
$$;

ALTER FUNCTION private.has_org_capability(capability text) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.has_org_role(allowed_roles text[]) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select private.organization_is_active()
    and (select private.current_auth_user_id()) is not null
    and coalesce(pg_catalog.cardinality(allowed_roles), 0) > 0
    and not exists (
      select 1
      from pg_catalog.unnest(allowed_roles) as requested_role(role_name)
      where role_name is null
         or role_name not in ('owner', 'admin', 'member', 'guest')
    )
    and exists (
      select 1
      from public.organization_memberships as membership
      where membership.user_id = (select private.current_auth_user_id())
        and private.membership_allows_access(
          membership.status,
          membership.role,
          membership.guest_access_expires_at,
          membership.onboarding_method,
          membership.account_setup_status
        )
        and membership.role = any(allowed_roles)
    );
$$;

ALTER FUNCTION private.has_org_role(allowed_roles text[]) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.invalidate_musicxml_file_revision() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if old.file_type = 'musicxml' and old.storage_path is distinct from new.storage_path then
    delete from public.musicxml_part_mappings
    where piece_file_id = old.id;

    delete from public.musicxml_playback_analyses
    where piece_file_id = old.id;
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.invalidate_musicxml_file_revision() OWNER TO postgres;

CREATE FUNCTION private.is_active_guest() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select private.organization_is_active()
    and (select private.current_auth_user_id()) is not null
    and exists (
      select 1
      from public.organization_memberships as membership
      where membership.user_id = (select private.current_auth_user_id())
        and membership.role = 'guest'
        and private.membership_allows_access(
          membership.status,
          membership.role,
          membership.guest_access_expires_at,
          membership.onboarding_method,
          membership.account_setup_status
        )
    );
$$;

ALTER FUNCTION private.is_active_guest() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.is_expected_storage_binding_trigger(target_table_schema text, target_table_name text, target_column_name text, target_bucket_id text, target_resource_kind text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select (target_table_schema, target_table_name, target_column_name,
          target_bucket_id, target_resource_kind) in (
    ('public', 'piece_files', 'storage_path', 'choir-files', 'piece_file'),
    ('public', 'piece_reference_recordings', 'storage_path', 'choir-files', 'piece_reference_recording'),
    ('public', 'learning_resources', 'file_path', 'choir-files', 'learning_resource_pdf'),
    ('public', 'learning_resources', 'musicxml_file_path', 'choir-files', 'learning_resource_musicxml'),
    ('public', 'learning_resources', 'audio_file_path', 'choir-files', 'learning_resource_audio'),
    ('public', 'recordings', 'storage_path', 'concert-recordings', 'concert_recording')
  );
$$;

ALTER FUNCTION private.is_expected_storage_binding_trigger(target_table_schema text, target_table_name text, target_column_name text, target_bucket_id text, target_resource_kind text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.is_piece_in_published_project(target_piece_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_piece_id is not null
    and private.can_read_piece(target_piece_id)
    and exists (
      select 1
      from public.project_pieces as program_piece
      where program_piece.piece_id = target_piece_id
        and private.can_read_project(
          program_piece.project_id
        )
    );
$$;

ALTER FUNCTION private.is_piece_in_published_project(target_piece_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.is_safe_storage_object_name(target_object_name text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
select target_object_name is not null
    and pg_catalog.length(target_object_name) between 1 and 512
    and target_object_name = pg_catalog.btrim(target_object_name)
    and target_object_name ~ '^[a-z0-9][a-z0-9._/-]*$'
    and target_object_name !~ '(^|/)\.{1,2}(/|$)'
    and target_object_name !~ '\.\.'
    and target_object_name !~ '//';
$_$;

ALTER FUNCTION private.is_safe_storage_object_name(target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.is_valid_new_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select private.classify_private_storage_object_name(
    target_bucket_id, target_object_name, target_resource_kind
  ) in ('managed', 'legacy');
$$;

ALTER FUNCTION private.is_valid_new_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.is_valid_pdf_annotation_geometry(candidate jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE
    SET search_path TO ''
    AS $$
declare
  segment_value jsonb;
  point_value jsonb;
  segment_count integer;
  segment_point_count integer;
  total_point_count integer := 0;
begin
  if candidate is null
     or pg_catalog.jsonb_typeof(candidate) <> 'object'
     or pg_catalog.octet_length(candidate::text) > 262144 then
    return false;
  end if;

  if (candidate ? 'points')
     and (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(candidate)) = 1 then
    segment_count := 1;
    candidate := pg_catalog.jsonb_build_object(
      'segments',
      pg_catalog.jsonb_build_array(candidate)
    );
  elsif (candidate ? 'segments')
        and (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(candidate)) = 1
        and pg_catalog.jsonb_typeof(candidate -> 'segments') = 'array' then
    segment_count := pg_catalog.jsonb_array_length(candidate -> 'segments');
  else
    return false;
  end if;

  if segment_count < 1 or segment_count > 16 then
    return false;
  end if;

  for segment_value in
    select value
    from pg_catalog.jsonb_array_elements(candidate -> 'segments')
  loop
    if pg_catalog.jsonb_typeof(segment_value) <> 'object'
       or not (segment_value ? 'points')
       or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(segment_value)) <> 1
       or pg_catalog.jsonb_typeof(segment_value -> 'points') <> 'array' then
      return false;
    end if;

    segment_point_count := pg_catalog.jsonb_array_length(segment_value -> 'points');
    total_point_count := total_point_count + segment_point_count;
    if segment_point_count < 1 or total_point_count > 4096 then
      return false;
    end if;

    for point_value in
      select value
      from pg_catalog.jsonb_array_elements(segment_value -> 'points')
    loop
      if pg_catalog.jsonb_typeof(point_value) <> 'object'
         or not (point_value ? 'x')
         or not (point_value ? 'y')
         or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(point_value)) <> 2
         or pg_catalog.jsonb_typeof(point_value -> 'x') <> 'number'
         or pg_catalog.jsonb_typeof(point_value -> 'y') <> 'number'
         or (point_value ->> 'x')::numeric < 0
         or (point_value ->> 'x')::numeric > 1
         or (point_value ->> 'y')::numeric < 0
         or (point_value ->> 'y')::numeric > 1 then
        return false;
      end if;
    end loop;
  end loop;

  return true;
exception
  when others then
    return false;
end;
$$;

ALTER FUNCTION private.is_valid_pdf_annotation_geometry(candidate jsonb) OWNER TO postgres;

CREATE FUNCTION private.is_valid_pdf_annotation_style(annotation_kind text, candidate jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE
    SET search_path TO ''
    AS $$
begin
  if candidate is null or jsonb_typeof(candidate) <> 'object'
    or (select count(*) from jsonb_object_keys(candidate)) <> 3
    or jsonb_typeof(candidate->'color') <> 'string'
    or jsonb_typeof(candidate->'width') <> 'number'
    or jsonb_typeof(candidate->'opacity') <> 'number' then return false; end if;
  return coalesce(case annotation_kind
    when 'pen' then candidate->>'color' in ('#0f172a','#dc2626','#2563eb','#878b95','#ee9393','#92b1f5')
      and (candidate->>'width')::numeric in (0.0025,0.004,0.006)
      and (candidate->>'opacity')::numeric = 1
    when 'highlight' then candidate->>'color' in ('#fde047','#86efac','#93c5fd','#fef0a3','#c3f7d6','#c9e2fe')
      and (candidate->>'width')::numeric in (0.018,0.03)
      and (candidate->>'opacity')::numeric = 0.35
    else false end, false);
exception when others then return false;
end
$$;

ALTER FUNCTION private.is_valid_pdf_annotation_style(annotation_kind text, candidate jsonb) OWNER TO postgres;

CREATE FUNCTION private.is_voice_audience_member(target_audience_scope text, target_kind text, target_id uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_voice_group_id uuid;
  rehearsal_ensemble_id uuid;
begin
  if target_id is null
    or not private.organization_is_active()
    or (select private.current_auth_user_id()) is null
  then
    return false;
  end if;

  if target_kind = 'rehearsal' then
    select rehearsal.ensemble_id
    into rehearsal_ensemble_id
    from public.rehearsals as rehearsal
    where rehearsal.id = target_id;

    if rehearsal_ensemble_id is null
      or not private.ensemble_is_active(
        rehearsal_ensemble_id
      )
    then
      return false;
    end if;

    if private.has_org_capability(
      'content_management'
    ) then
      return true;
    end if;

    select ensemble_membership.voice_group_id
    into requester_voice_group_id
    from public.ensemble_memberships as ensemble_membership
    join public.organization_memberships as membership
      on membership.id = ensemble_membership.organization_membership_id
    where ensemble_membership.ensemble_id = rehearsal_ensemble_id
      and membership.user_id = (select private.current_auth_user_id())
      and private.membership_allows_access(
        membership.status,
        membership.role,
        membership.guest_access_expires_at,
        membership.onboarding_method,
        membership.account_setup_status
      )
      and membership.role in ('member', 'guest');

    if not found then
      return false;
    end if;

    if target_audience_scope = 'all' then
      return true;
    end if;

    return target_audience_scope = 'selected'
      and requester_voice_group_id is not null
      and exists (
        select 1
        from public.rehearsal_voice_groups as audience
        where audience.ensemble_id = rehearsal_ensemble_id
          and audience.rehearsal_id = target_id
          and audience.voice_group_id = requester_voice_group_id
      );
  end if;

  if target_kind = 'practice_assignment' then
    return exists (
      select 1
      from public.practice_assignments as assignment
      where assignment.id = target_id
        and private.can_read_practice_assignment(
          assignment.ensemble_id,
          assignment.id
        )
    );
  end if;

  if target_kind = 'practice_section' then
    return private.can_read_shared_practice_section(
      target_id
    );
  end if;

  return false;
end;
$$;

ALTER FUNCTION private.is_voice_audience_member(target_audience_scope text, target_kind text, target_id uuid) OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.lock_account_invitations() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  requester_user_id uuid := private.current_auth_user_id();
begin
  if requester_user_id is null then
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'choirspace:member-invitation-scope-change',
      0::bigint
    )
  );

  perform private.lock_member_invitations();
end;
$$;

ALTER FUNCTION private.lock_account_invitations() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.lock_member_invitation_for_invitation(target_invitation_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  requester_user_id uuid := private.current_auth_user_id();

begin
  if requester_user_id is null or target_invitation_id is null then
    return;
  end if;

  perform private.lock_member_invitations();
end;
$$;

ALTER FUNCTION private.lock_member_invitation_for_invitation(target_invitation_id uuid) OWNER TO phase3_control_plane_owner;

COMMENT ON FUNCTION private.lock_member_invitation_for_invitation(target_invitation_id uuid) IS 'Locks the authenticated recipient invitation organization before recipient acceptance can acquire invitation or membership rows.';

CREATE FUNCTION private.lock_member_invitations() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if private.current_auth_user_id() is not null then
    perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('choirspace:member-invitation-scope-change', 0));
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('choirspace:member-invitations', 0));
  end if;
end;
$$;

ALTER FUNCTION private.lock_member_invitations() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.mark_password_setup_completed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  completed boolean;
begin
  if tg_op = 'INSERT' then
    if coalesce(new.encrypted_password, '') = '' then
      new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb)
        || '{"password_setup_completed":false}'::jsonb;
    end if;
  elsif old.encrypted_password is distinct from new.encrypted_password then
    completed := coalesce(new.encrypted_password, '') <> ''
      and not (
        old.invited_at is not null
        and old.email_confirmed_at is null
        and coalesce(old.encrypted_password, '') = ''
      );
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb)
      || pg_catalog.jsonb_build_object('password_setup_completed', completed);
  elsif old.raw_app_meta_data ? 'password_setup_completed' then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb)
      || pg_catalog.jsonb_build_object(
        'password_setup_completed', old.raw_app_meta_data->'password_setup_completed'
      );
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.mark_password_setup_completed() OWNER TO postgres;

CREATE FUNCTION private.membership_allows_access(target_status text, target_role text, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_account_setup_status text) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select coalesce(
    target_status = 'active'
    and private.membership_guest_access_is_current(
      target_role,
      target_guest_access_expires_at
    )
    and private.membership_setup_allows_access(
      target_onboarding_method,
      target_account_setup_status
    ),
    false
  );
$$;

ALTER FUNCTION private.membership_allows_access(target_status text, target_role text, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_account_setup_status text) OWNER TO phase3_authorization_owner;

COMMENT ON FUNCTION private.membership_allows_access(target_status text, target_role text, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_account_setup_status text) IS 'Requires an active, eligible choir member with completed setup where required and a valid guest window.';

CREATE FUNCTION private.membership_guest_access_is_current(target_role text, target_guest_access_expires_at timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select coalesce(
    target_role in ('owner', 'admin', 'member', 'guest')
    and (
      target_role <> 'guest'
      or target_guest_access_expires_at is null
      or target_guest_access_expires_at > pg_catalog.now()
    ),
    false
  );
$$;

ALTER FUNCTION private.membership_guest_access_is_current(target_role text, target_guest_access_expires_at timestamp with time zone) OWNER TO phase3_authorization_owner;

COMMENT ON FUNCTION private.membership_guest_access_is_current(target_role text, target_guest_access_expires_at timestamp with time zone) IS 'Fail-closed guest access window predicate. Non-guests and guests without an expiry remain current; a guest at or past expiry is denied synchronously.';

CREATE FUNCTION private.membership_represents_admin_authority(target_user_id uuid, target_email_normalized text, target_role text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_role = 'admin'
    or exists (
      select 1
      from public.choir_invitations as invitation
      where invitation.intended_role = 'admin'
        and invitation.accepted_at is null
        and invitation.cancelled_at is null
        and (
          invitation.auth_user_id = target_user_id
          or (
            target_email_normalized is not null
            and invitation.email_normalized = target_email_normalized
          )
        )
    );
$$;

ALTER FUNCTION private.membership_represents_admin_authority(target_user_id uuid, target_email_normalized text, target_role text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.membership_setup_allows_access(target_onboarding_method text, target_account_setup_status text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select target_onboarding_method is not null
    and target_account_setup_status is not null
    and (
      target_onboarding_method <> 'admin_created'
      or target_account_setup_status = 'ready'
    );
$$;

ALTER FUNCTION private.membership_setup_allows_access(target_onboarding_method text, target_account_setup_status text) OWNER TO phase3_authorization_owner;

COMMENT ON FUNCTION private.membership_setup_allows_access(target_onboarding_method text, target_account_setup_status text) IS 'Directly created accounts require setup before access. Accepted invitations retain their existing access.';

CREATE FUNCTION private.musicxml_diagnostics_within_budget(items text[]) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare item text;
begin
  if items is null or pg_catalog.cardinality(items) > 16
    or coalesce(pg_catalog.array_ndims(items), 1) <> 1 then return false; end if;
  foreach item in array items loop
    if item is null or pg_catalog.octet_length(item) > 256 then return false; end if;
  end loop;
  return true;
end;
$$;

ALTER FUNCTION private.musicxml_diagnostics_within_budget(items text[]) OWNER TO postgres;

CREATE FUNCTION private.musicxml_parts_within_budget(parts jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare part jsonb;
begin
  if parts is null or pg_catalog.jsonb_typeof(parts) <> 'array' then return false; end if;
  if pg_catalog.jsonb_array_length(parts) > 32 or pg_catalog.octet_length(parts::text) > 65536 then return false; end if;
  for part in select value from pg_catalog.jsonb_array_elements(parts) loop
    if pg_catalog.jsonb_typeof(part) is distinct from 'object'
      or pg_catalog.jsonb_typeof(part -> 'sourcePartId') is distinct from 'string'
      or pg_catalog.char_length(pg_catalog.btrim(part ->> 'sourcePartId')) not between 1 and 240
      or pg_catalog.jsonb_typeof(part -> 'displayName') is distinct from 'string'
      or pg_catalog.char_length(part ->> 'displayName') > 240
      or pg_catalog.char_length(part ->> 'instrumentName') > 240
      or pg_catalog.octet_length(part::text) > 2048
    then return false; end if;
  end loop;
  return true;
end;
$$;

ALTER FUNCTION private.musicxml_parts_within_budget(parts jsonb) OWNER TO postgres;

CREATE FUNCTION private.normalize_ensemble_metadata() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.name := pg_catalog.btrim(new.name);
  new.short_name := nullif(
    pg_catalog.btrim(new.short_name),
    ''
  );
  return new;
end;
$$;

ALTER FUNCTION private.normalize_ensemble_metadata() OWNER TO postgres;

CREATE FUNCTION private.organization_is_active() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select exists (
    select 1 from public.choir organization
    where organization.id = '00000000-0000-0000-0000-000000000001'::uuid and organization.status = 'active'

  );
$$;

ALTER FUNCTION private.organization_is_active() OWNER TO phase3_authorization_owner;

CREATE FUNCTION private.prevent_managed_storage_object_move() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.current_auth_user_id() is not null
     and (old.bucket_id, old.name) is distinct from (new.bucket_id, new.name)
     and (
       old.bucket_id in ('choir-files', 'concert-recordings')
       or new.bucket_id in ('choir-files', 'concert-recordings')
     ) then
    raise exception using errcode = '42501', message = 'Managed Storage object moves require a new reservation';
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.prevent_managed_storage_object_move() OWNER TO phase3_storage_owner;

CREATE FUNCTION private.protected_historical_auth_dependencies() RETURNS TABLE(relation text, dependent_column text, delete_action text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select (schema_row.nspname || '.' || target.relname)::text,
         column_row.attname::text,
         constraint_row.confdeltype::text
  from pg_catalog.pg_constraint as constraint_row
  join pg_catalog.pg_class as target
    on target.oid = constraint_row.conrelid
  join pg_catalog.pg_namespace as schema_row
    on schema_row.oid = target.relnamespace
  join pg_catalog.pg_attribute as column_row
    on column_row.attrelid = target.oid
   and column_row.attnum = constraint_row.conkey[1]
  join pg_catalog.pg_class as referenced
    on referenced.oid = constraint_row.confrelid
  join pg_catalog.pg_namespace as referenced_schema
    on referenced_schema.oid = referenced.relnamespace
  where constraint_row.contype = 'f'
    and referenced_schema.nspname = 'auth'
    and referenced.relname = 'users'
    and constraint_row.confdeltype = 'c'
    and (schema_row.nspname || '.' || target.relname) = any (array[
      'public.rehearsal_attendance',
      'public.organization_audit_events',
      'public.measure_time_maps'
    ])
  order by 1, 2;
$$;

ALTER FUNCTION private.protected_historical_auth_dependencies() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.reconcile_orphaned_auth_identities() RETURNS TABLE(scanned_count bigint, deletable_candidate_count bigint, enqueued_count bigint, already_queued_count bigint, blocked_count bigint, blocked_reason_counts jsonb, health_state text, health_warning_recorded boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  cutoff constant timestamptz :=
    pg_catalog.now() - private.auth_identity_deletion_grace_period();
  candidate uuid;
  blocker text;
  reasons jsonb := '{}'::jsonb;
  health record;
  observed_state text := 'healthy';
  warned boolean := false;
begin
  scanned_count := 0;
  deletable_candidate_count := 0;
  enqueued_count := 0;
  already_queued_count := 0;
  blocked_count := 0;

  for candidate in
    select discovered.candidate_user_id
    from private.auth_identity_reconciliation_candidates(cutoff) as discovered
  loop
    scanned_count := scanned_count + 1;

    -- An identity that already holds a queue row is finished business here,
    -- whatever state that row is in -- pending, backing off, claimed by a live
    -- worker, terminally failed, or exhausted. Reconciliation reports it and
    -- moves on. It is not a retry controller, and the explicit platform-admin
    -- reset is the only supported recovery for an exhausted job.
    if exists (
      select 1
      from private.auth_identity_evaluation_queue as queue
      where queue.user_id = candidate
    ) then
      already_queued_count := already_queued_count + 1;
      continue;
    end if;

    -- The one authority. Discovery is a hint; this is the decision, and it is
    -- Batch B's function rather than a second copy of its rules.
    blocker := private.auth_identity_deletion_blocker(candidate);

    if blocker is not null then
      blocked_count := blocked_count + 1;
      reasons := pg_catalog.jsonb_set(
        reasons,
        array[blocker],
        pg_catalog.to_jsonb(
          coalesce((reasons ->> blocker)::bigint, 0::bigint) + 1
        ),
        true
      );
      continue;
    end if;

    deletable_candidate_count := deletable_candidate_count + 1;

    if private.enqueue_auth_identity_evaluation_if_absent(candidate) then
      enqueued_count := enqueued_count + 1;
    else
      -- Only reachable if a row appeared between the existence check and the
      -- insert. Counted as already queued, which is what it is.
      already_queued_count := already_queued_count + 1;
    end if;
  end loop;

  -- -------------------------------------------------------------------------
  -- Health observation. Observation only: nothing below repairs anything.
  -- -------------------------------------------------------------------------
  select * into health from private.auth_identity_deletion_queue_health();

  if health.exhausted_failure_count > 0
     or health.exhausted_pending_count > 0 then
    -- Attempts spent. Nothing in the system will move these without a human.
    observed_state := 'exhausted_jobs_present';
  elsif health.failed_count > 0 then
    observed_state := 'failed_jobs_present';
  elsif health.stale_claim_count > 0 then
    -- A worker took a claim and never came back. The claim path releases these
    -- lazily at the head of the next batch, so this is a warning rather than a
    -- terminal state -- but with no worker running, nothing releases them and
    -- nothing else reports them.
    observed_state := 'stale_claims_present';
  end if;

  if observed_state <> 'healthy' then
    perform private.append_auth_identity_deletion_health_event(
      pg_catalog.jsonb_build_object(
        'health_state', observed_state,
        'stale_claim_count', health.stale_claim_count,
        'failed_count', health.failed_count,
        'exhausted_pending_count', health.exhausted_pending_count
      )
    );
    warned := true;
  end if;

  blocked_reason_counts := reasons;
  health_state := observed_state;
  health_warning_recorded := warned;
  return next;
end;
$$;

ALTER FUNCTION private.reconcile_orphaned_auth_identities() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.reconcile_orphaned_auth_identities() IS 'Discovers Auth identities whose lifecycle handoff was missed and enqueues the ones private.auth_identity_deletion_blocker permits. Deletes nothing, implements no second predicate, creates no second queue, resets no job, and returns aggregate counters and closed-vocabulary codes only.';

CREATE FUNCTION private.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  normalized_reason text := nullif(
    pg_catalog.btrim(coalesce(target_reason_code, '')),
    ''
  );
  attempts integer;
  attempt_cap constant integer := private.auth_identity_deletion_max_attempts();
begin
  if target_user_id is null then
    return false;
  end if;

  if target_outcome not in ('deleted', 'skipped', 'failed') then
    raise exception 'Unsupported Auth identity deletion outcome'
      using errcode = '22023';
  end if;

  -- The same closed vocabulary the queue column enforces, checked here so a bad
  -- code is rejected as an argument rather than as a constraint violation --
  -- and so a raw provider message can never reach durable storage.
  if normalized_reason is not null
     and normalized_reason !~ '^[a-z][a-z0-9_]{0,59}$' then
    raise exception 'Auth identity deletion reason code is invalid'
      using errcode = '22023';
  end if;

  if target_outcome = 'deleted' then
    if exists (
      select 1 from private.auth_identity_directory_fact(target_user_id)
    ) then
      -- The identity is still there. Whatever the worker believes, this is not
      -- a completed deletion, and recording it as one would lose the job.
      return false;
    end if;

    delete from private.auth_identity_evaluation_queue as queue
    where queue.user_id = target_user_id;

    if not exists (
      select 1
      from private.identity_audit_events as event
      where event.action = 'platform.auth_identity_deleted'
        and event.target_id = target_user_id
    ) then
      perform private.append_auth_identity_audit_event(
        'platform.auth_identity_deleted',
        target_user_id,
        pg_catalog.jsonb_build_object(
          'reason_code', coalesce(normalized_reason, 'deleted')
        )
      );
    end if;

    return true;
  end if;

  select queue.attempt_count into attempts
  from private.auth_identity_evaluation_queue as queue
  where queue.user_id = target_user_id
    and queue.status = 'claiming'
    and queue.claim_token = target_claim_token
  for update;

  if not found then
    return false;
  end if;

  if target_outcome = 'skipped' then
    update private.auth_identity_evaluation_queue as queue
    set status = 'skipped',
        claimed_at = null,
        claim_token = null,
        updated_at = pg_catalog.now(),
        last_result_code = coalesce(normalized_reason, 'skipped_not_orphan')
    where queue.user_id = target_user_id;

    perform private.append_auth_identity_audit_event(
      'platform.auth_identity_deletion_skipped',
      target_user_id,
      pg_catalog.jsonb_build_object(
        'stage', 'execution',
        'reason_code', coalesce(normalized_reason, 'skipped_not_orphan')
      )
    );

    return true;
  end if;

  -- Failure. The identity still exists and nothing was lost, so the safe state
  -- is to try again -- bounded by the attempt cap, and pushed out by a linear
  -- backoff so a provider outage is not hammered. Past the cap the row becomes
  -- terminally 'failed': an observability signal for a human, never a silent
  -- retry loop and never a silent success.
  if attempts < attempt_cap then
    update private.auth_identity_evaluation_queue as queue
    set status = 'pending',
        claimed_at = null,
        claim_token = null,
        updated_at = pg_catalog.now(),
        eligible_after = pg_catalog.now()
          + (attempts * interval '5 minutes'),
        last_result_code = coalesce(normalized_reason, 'provider_error')
    where queue.user_id = target_user_id;
  else
    update private.auth_identity_evaluation_queue as queue
    set status = 'failed',
        claimed_at = null,
        claim_token = null,
        updated_at = pg_catalog.now(),
        last_result_code = coalesce(normalized_reason, 'provider_error')
    where queue.user_id = target_user_id;
  end if;

  perform private.append_auth_identity_audit_event(
    'platform.auth_identity_deletion_failed',
    target_user_id,
    pg_catalog.jsonb_build_object(
      'attempt', attempts,
      'exhausted', attempts >= attempt_cap,
      'reason_code', coalesce(normalized_reason, 'provider_error')
    )
  );

  return true;
end;
$_$;

ALTER FUNCTION private.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text) IS 'Records the outcome of one claimed global Auth deletion. A reported deletion is verified against the Auth directory rather than trusted; a skip or failure requires a live matching claim token.';

CREATE FUNCTION private.record_meaningful_activity(target_activity_type text, target_resource_type text, target_resource_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_id uuid := private.current_auth_user_id();
  activity_area text;
  activity_label text;
  should_record_resource boolean := target_resource_id is not null;
begin
  if requester_id is null then
    raise exception 'Not authenticated';
  end if;
  if not private.has_org_role(
      array['owner', 'admin', 'member']
    )
  then
    raise exception 'Account is not active';
  end if;
  if target_activity_type not in (
    'practice_piece_opened', 'practice_notes_viewed', 'assignment_opened',
    'assignment_completed', 'sheet_music_opened', 'interactive_score_opened',
    'reference_recording_played', 'calendar_viewed',
    'rehearsal_detail_viewed', 'concert_detail_viewed'
  ) then
    raise exception 'Invalid activity type';
  end if;
  if (target_activity_type = 'calendar_viewed') <>
     (target_resource_type is null and target_resource_id is null)
  then
    raise exception 'Calendar activity cannot have a resource';
  end if;
  if target_activity_type <> 'calendar_viewed'
     and (target_resource_type is null or target_resource_id is null)
  then
    raise exception 'This activity needs a resource';
  end if;
  if (target_activity_type = 'practice_piece_opened' and target_resource_type <> 'piece')
    or (target_activity_type = 'practice_notes_viewed'
        and target_resource_type not in ('rehearsal_notes', 'practice_notes'))
    or (target_activity_type in ('assignment_opened', 'assignment_completed')
        and target_resource_type <> 'practice_assignment')
    or (target_activity_type = 'sheet_music_opened' and target_resource_type <> 'sheet_music')
    or (target_activity_type = 'interactive_score_opened' and target_resource_type <> 'interactive_score')
    or (target_activity_type = 'reference_recording_played' and target_resource_type <> 'audio_reference')
    or (target_activity_type = 'rehearsal_detail_viewed' and target_resource_type <> 'rehearsal')
    or (target_activity_type = 'concert_detail_viewed' and target_resource_type <> 'concert')
  then
    raise exception 'Invalid resource type for activity';
  end if;
  if should_record_resource
    and private.activity_resource_exists(target_resource_type, target_resource_id) is not true
  then
    raise exception 'Activity resource was not found';
  end if;

  case target_activity_type
    when 'practice_piece_opened' then
      activity_area := 'practice';
      activity_label := 'practice material';
      if not exists (
        select 1 from public.pieces as piece
        where piece.id = target_resource_id
          and piece.is_visible = true
      ) then raise exception 'Piece is not visible'; end if;
    when 'practice_notes_viewed' then
      activity_area := 'practice';
      activity_label := 'rehearsal notes';
      if target_resource_type = 'rehearsal_notes' then
        if not exists (
          select 1 from public.rehearsals as rehearsal
          where rehearsal.id = target_resource_id
            and rehearsal.member_hidden_at is null
            and private.is_voice_audience_member(
              rehearsal.audience_scope,
              'rehearsal',
              rehearsal.id
            )
        ) then raise exception 'Rehearsal is not visible'; end if;
      elsif not exists (
        select 1 from public.pieces as piece
        where piece.id = target_resource_id
          and piece.is_visible = true
          and piece.practice_note is not null
      ) then raise exception 'Practice notes are not visible'; end if;
    when 'assignment_opened', 'assignment_completed' then
      activity_area := 'practice';
      activity_label := 'assignment';
      if not exists (
        select 1 from public.practice_assignments as assignment
        where assignment.id = target_resource_id
          and assignment.is_active = true
          and private.is_voice_audience_member(
            assignment.audience_scope,
            'practice_assignment',
            assignment.id
          )
          and (
            assignment.piece_id is null
            or exists (
              select 1 from public.pieces as piece
              where piece.id = assignment.piece_id
                and piece.is_visible = true
            )
          )
      ) then raise exception 'Assignment is not available'; end if;
    when 'sheet_music_opened' then
      activity_area := 'learning';
      activity_label := 'sheet music';
      if not exists (
        select 1
        from public.piece_files as file
        join public.pieces as piece
          on (piece.id) = (file.piece_id)
        where file.id = target_resource_id
          and file.file_type in ('pdf', 'musicxml')
          and file.is_sheet_music = true
          and piece.is_visible = true
          and private.can_read_piece_file(
            piece.id,
            file.id
          )
      ) then raise exception 'Sheet music is not visible'; end if;
    when 'interactive_score_opened' then
      activity_area := 'learning';
      activity_label := 'interactive score';
      if not exists (
        select 1 from public.pieces as piece
        where piece.id = target_resource_id
          and piece.is_visible = true
      ) then raise exception 'Piece is not visible'; end if;
    when 'reference_recording_played' then
      activity_area := 'learning';
      activity_label := 'reference recording';
      if not exists (
        select 1
        from public.piece_reference_recordings as recording
        join public.pieces as piece
          on (piece.id) = (recording.piece_id)
        where recording.id = target_resource_id
          and recording.is_published = true
          and recording.recording_type = 'audio'
          and piece.is_visible = true
      ) then raise exception 'Reference recording is not available'; end if;
    when 'calendar_viewed' then
      activity_area := 'planning';
      activity_label := 'calendar';
    when 'rehearsal_detail_viewed' then
      activity_area := 'planning';
      activity_label := 'rehearsal detail';
      if not exists (
        select 1 from public.rehearsals as rehearsal
        where rehearsal.id = target_resource_id
          and rehearsal.member_hidden_at is null
          and private.is_voice_audience_member(
            rehearsal.audience_scope,
            'rehearsal',
            rehearsal.id
          )
      ) then raise exception 'Rehearsal is not visible'; end if;
    when 'concert_detail_viewed' then
      activity_area := 'planning';
      activity_label := 'concert detail';
      if not exists (
        select 1 from public.projects as project
        where project.id = target_resource_id
          and project.is_published = true
      ) then raise exception 'Concert is not visible'; end if;
  end case;

  insert into public.user_activity_summary (
    user_id, last_meaningful_at, last_activity_type,
    last_activity_label, last_practice_at, last_learning_resource_at,
    last_planning_at, updated_at
  ) values (
    requester_id, pg_catalog.now(), target_activity_type,
    activity_label,
    case when activity_area = 'practice' then pg_catalog.now() else null end,
    case when activity_area = 'learning' then pg_catalog.now() else null end,
    case when activity_area = 'planning' then pg_catalog.now() else null end,
    pg_catalog.now()
  )
  on conflict (user_id) do update set
    last_meaningful_at = excluded.last_meaningful_at,
    last_activity_type = excluded.last_activity_type,
    last_activity_label = excluded.last_activity_label,
    last_practice_at = coalesce(excluded.last_practice_at, public.user_activity_summary.last_practice_at),
    last_learning_resource_at = coalesce(excluded.last_learning_resource_at, public.user_activity_summary.last_learning_resource_at),
    last_planning_at = coalesce(excluded.last_planning_at, public.user_activity_summary.last_planning_at),
    updated_at = pg_catalog.now()
  where public.user_activity_summary.last_meaningful_at is null
    or public.user_activity_summary.last_meaningful_at < pg_catalog.now() - interval '1 minute'
    or public.user_activity_summary.last_activity_type is distinct from excluded.last_activity_type;

  if should_record_resource then
    insert into public.user_resource_activity (
      user_id, resource_type, resource_id, activity_type,
      first_seen_at, last_seen_at, seen_count, created_at, updated_at
    ) values (
      requester_id, target_resource_type,
      target_resource_id, target_activity_type, pg_catalog.now(),
      pg_catalog.now(), 1, pg_catalog.now(), pg_catalog.now()
    )
    on conflict (user_id, resource_type, resource_id)
    do update set
      activity_type = excluded.activity_type,
      last_seen_at = case
        when public.user_resource_activity.last_seen_at < pg_catalog.now() - interval '15 minutes'
          then pg_catalog.now() else public.user_resource_activity.last_seen_at end,
      seen_count = case
        when public.user_resource_activity.last_seen_at < pg_catalog.now() - interval '15 minutes'
          then public.user_resource_activity.seen_count + 1
        else public.user_resource_activity.seen_count end,
      updated_at = pg_catalog.now()
    where public.user_resource_activity.last_seen_at < pg_catalog.now() - interval '15 minutes'
      or public.user_resource_activity.activity_type is distinct from excluded.activity_type;
  end if;

  if target_activity_type = 'practice_piece_opened' then
    insert into public.user_piece_activity (
      user_id, piece_id, first_opened_at, last_opened_at,
      opened_count, created_at, updated_at
    ) values (
      requester_id, target_resource_id,
      pg_catalog.now(), pg_catalog.now(), 1, pg_catalog.now(), pg_catalog.now()
    )
    on conflict (user_id, piece_id) do update set
      last_opened_at = excluded.last_opened_at,
      opened_count = public.user_piece_activity.opened_count + 1,
      updated_at = pg_catalog.now()
    where public.user_piece_activity.last_opened_at is null
      or public.user_piece_activity.last_opened_at < pg_catalog.now() - interval '15 minutes';
  end if;
end;
$$;

ALTER FUNCTION private.record_meaningful_activity(target_activity_type text, target_resource_type text, target_resource_id uuid) OWNER TO phase3_activity_owner;

CREATE FUNCTION private.record_self_account_deletion_request(target_user_id uuid, target_metadata jsonb DEFAULT '{}'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if target_user_id is null then
    raise exception 'A self account deletion request requires an identity'
      using errcode = '22004';
  end if;

  -- Idempotent, and deliberately keeps the first requested_at: a retry is the
  -- same request, and the age of the lock is an operational signal that must
  -- not be reset by one.
  insert into private.account_deletion_requests as request (user_id, status)
  values (target_user_id, 'pending')
  on conflict (user_id) do update
    set updated_at = pg_catalog.now()
    where request.user_id = target_user_id;

  perform private.append_auth_identity_audit_event(
    'platform.self_account_deletion_requested',
    target_user_id,
    coalesce(target_metadata, '{}'::jsonb),
    target_user_id
  );
end;
$$;

ALTER FUNCTION private.record_self_account_deletion_request(target_user_id uuid, target_metadata jsonb) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.record_self_account_deletion_request(target_user_id uuid, target_metadata jsonb) IS 'Records an account deletion request and a private identity audit event. Accepts counters only.';

CREATE FUNCTION private.redact_cancelled_invitation_pii(retention_window interval DEFAULT '30 days'::interval) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  redacted_count bigint := 0;
  organization_totals record;
begin
  if retention_window is null or retention_window < interval '0' then
    raise exception 'invitation_redaction_window_invalid' using errcode = '22023';
  end if;

  -- Makes concurrent or overlapping runs safe: the second run waits and then
  -- finds nothing left to do.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('private.redact_cancelled_invitation_pii', 0)
  );

  -- One non-identifying event so managers can see
  -- that redaction happened without the sweep logging anything about who.
  for organization_totals in
    with redacted as (
      update public.choir_invitations as invitation
      set email_normalized = 'redacted-' || invitation.id::text || '@redacted.invalid',
          display_name = null,
          delivery_error = null,
          pii_redacted_at = pg_catalog.now()
      where invitation.cancelled_at is not null
        and invitation.pii_redacted_at is null
        and invitation.cancelled_at < pg_catalog.now() - retention_window
      returning 1
    )
    select pg_catalog.count(*)::bigint as redacted_total
    from redacted
    having count(*) > 0
  loop
    redacted_count := redacted_count + organization_totals.redacted_total;

    perform private.append_organization_audit_event(
      null,
      null,
      'organization.invitation_pii_redacted',
      'choir_invitation',
      null,
      pg_catalog.jsonb_build_object(
        'redacted_count', organization_totals.redacted_total,
        'retention_window', retention_window::text
      )
    );
  end loop;

  -- Aggregate only: no organization, invitation, user, or address is logged.
  raise log 'Cancelled invitation redaction cleared % invitations', redacted_count;
  return redacted_count;
end;
$$;

ALTER FUNCTION private.redact_cancelled_invitation_pii(retention_window interval) OWNER TO phase3_control_plane_owner;

COMMENT ON FUNCTION private.redact_cancelled_invitation_pii(retention_window interval) IS 'Clears recipient PII from invitations cancelled longer ago than the supplied window, keeping organization, timestamps, delivery outcome, and cancellation state. Idempotent, never deletes a row or an Auth identity, and is not scheduled by this migration.';

CREATE FUNCTION private.redact_subject_organization_invitation_pii(target_user_id uuid, target_emails text[] DEFAULT ARRAY[]::text[]) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  candidate_emails text[] := array[]::text[];
  still_open bigint := 0;
  redacted_total bigint := 0;
begin

  select coalesce(
           pg_catalog.array_agg(distinct pg_catalog.lower(pg_catalog.btrim(candidate))),
           array[]::text[]
         )
  into candidate_emails
  from pg_catalog.unnest(coalesce(target_emails, array[]::text[])) as candidate
  where candidate is not null
    and pg_catalog.btrim(candidate) <> '';

  if target_user_id is null
     and coalesce(pg_catalog.array_length(candidate_emails, 1), 0) = 0 then
    raise exception 'invitation_redaction_requires_subject'
      using errcode = '22004';
  end if;

  -- Ordering guard. Every caller cancels this person's open invitations here
  -- first; if one ever stops doing so, this fails loudly instead of quietly
  -- producing an open invitation addressed to redacted-...@redacted.invalid.
  select pg_catalog.count(*)
  into still_open
  from public.choir_invitations as invitation
  where invitation.accepted_at is null
    and invitation.cancelled_at is null
    and invitation.pii_redacted_at is null
    and (
      (target_user_id is not null and invitation.auth_user_id = target_user_id)
      or invitation.email_normalized = any(candidate_emails)
    );

  if still_open > 0 then
    raise exception 'invitation_redaction_before_cancellation'
      using errcode = '55000';
  end if;

  with redacted as (
    update public.choir_invitations as invitation
    set email_normalized =
          'redacted-' || invitation.id::text || '@redacted.invalid',
        display_name = null,
        delivery_error = null,
        auth_user_id = null,
        pii_redacted_at = pg_catalog.now()
    where invitation.pii_redacted_at is null
      and (
        invitation.accepted_at is not null
        or invitation.cancelled_at is not null
      )
      and (
        (target_user_id is not null and invitation.auth_user_id = target_user_id)
        or invitation.email_normalized = any(candidate_emails)
      )
    returning 1 as redacted_row
  )
  select pg_catalog.count(*)::bigint into redacted_total from redacted;

  return redacted_total;
end;
$$;

ALTER FUNCTION private.redact_subject_organization_invitation_pii(target_user_id uuid, target_emails text[]) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.refresh_rehearsal_practice_section_audience(target_practice_section_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  target_section record;
  target_ensemble_piece_id uuid;
  target_audience_id uuid;
  target_scope text;
begin
  select
    section.source_ensemble_id,
    section.source_rehearsal_id,
    section.piece_id,
    section.id,
    section.is_active,
    section.sort_order
  into target_section
  from public.practice_sections as section
  where section.id = target_practice_section_id;

  if not found or target_section.source_rehearsal_id is null then
    return;
  end if;

  select association.id
  into target_ensemble_piece_id
  from public.ensemble_pieces as association
  where association.ensemble_id = target_section.source_ensemble_id
    and association.piece_id = target_section.piece_id
    and association.status = 'active';

  if target_ensemble_piece_id is null or not exists (
    select 1
    from public.rehearsal_practice_sections as link
    where link.ensemble_id = target_section.source_ensemble_id
      and link.practice_section_id = target_section.id
  ) then
    delete from public.ensemble_practice_section_audiences as audience
    where audience.ensemble_id = target_section.source_ensemble_id
      and audience.practice_section_id = target_section.id;
    return;
  end if;

  select case
    when pg_catalog.bool_or(link.target_voice_group_id is null) then 'all'
    else 'selected'
  end
  into target_scope
  from public.rehearsal_practice_sections as link
  where link.ensemble_id = target_section.source_ensemble_id
    and link.practice_section_id = target_section.id;

  insert into public.ensemble_practice_section_audiences (
    ensemble_id,
    ensemble_piece_id,
    piece_id,
    practice_section_id,
    audience_scope,
    is_active,
    sort_order
  ) values (
    target_section.source_ensemble_id,
    target_ensemble_piece_id,
    target_section.piece_id,
    target_section.id,
    target_scope,
    coalesce(target_section.is_active, true),
    coalesce(target_section.sort_order, 0)
  )
  on conflict (ensemble_piece_id, practice_section_id)
  do update set
    audience_scope = excluded.audience_scope,
    is_active = excluded.is_active,
    sort_order = excluded.sort_order
  returning id into target_audience_id;

  delete from public.ensemble_practice_section_voice_groups as link
  where link.ensemble_id = target_section.source_ensemble_id
    and link.audience_id = target_audience_id;

  if target_scope = 'selected' then
    insert into public.ensemble_practice_section_voice_groups (
      ensemble_id,
      audience_id,
      voice_group_id
    )
    select distinct
      target_section.source_ensemble_id,
      target_audience_id,
      link.target_voice_group_id
    from public.rehearsal_practice_sections as link
    where link.ensemble_id = target_section.source_ensemble_id
      and link.practice_section_id = target_section.id
      and link.target_voice_group_id is not null;
  end if;
end;
$$;

ALTER FUNCTION private.refresh_rehearsal_practice_section_audience(target_practice_section_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.reject_deletion_pending_auth_email_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_table_schema <> 'auth'
     or tg_table_name <> 'users'
     or tg_op <> 'UPDATE' then
    raise exception 'Unexpected Auth email guard source'
      using errcode = '55000';
  end if;

  if new.id is distinct from old.id then
    raise exception 'Auth identity changed during email update'
      using errcode = '55000';
  end if;

  if new.email is distinct from old.email
     and exists (
       select 1
       from private.account_deletion_requests as deletion_request
       where deletion_request.user_id = new.id
     ) then
    raise exception 'account_deletion_pending'
      using errcode = '55000';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.reject_deletion_pending_auth_email_change() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.reject_deletion_pending_auth_email_change() IS 'Trigger-only invariant: a committed account-deletion lock prevents its Auth identity from changing email and acquiring new email-only invitation scope.';

CREATE FUNCTION private.reject_deletion_pending_identity_relation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  target_user_id uuid;
  target_email_normalized text;
begin
  if tg_table_schema <> 'public' then
    raise exception 'Unexpected identity-relation trigger source'
      using errcode = '55000';
  end if;

  if tg_table_name = 'organization_memberships' then
    if tg_op <> 'INSERT' then
      raise exception 'Unexpected organization membership guard operation'
        using errcode = '55000';
    end if;

    target_user_id := new.user_id;
  elsif tg_table_name = 'choir_invitations' then
    if tg_op = 'INSERT' then
      target_user_id := new.auth_user_id;
      target_email_normalized := case
        when new.pii_redacted_at is null then new.email_normalized
        else null
      end;
    elsif tg_op = 'UPDATE' then
      target_user_id := case
        when new.auth_user_id is not null
          and (
            new.auth_user_id is distinct from old.auth_user_id
          )
        then new.auth_user_id
        else null
      end;
      target_email_normalized := case
        when new.pii_redacted_at is null
          and (
            old.pii_redacted_at is not null
            or new.email_normalized is distinct from old.email_normalized
          )
        then new.email_normalized
        else null
      end;
    else
      raise exception 'Unexpected invitation guard operation'
        using errcode = '55000';
    end if;
  else
    raise exception 'Unexpected identity-relation trigger source'
      using errcode = '55000';
  end if;

  if private.account_deletion_lock_exists_for_relation(
       target_user_id,
       target_email_normalized
     ) then
    raise exception 'onboarding_identity_unavailable'
      using errcode = '55000';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.reject_deletion_pending_identity_relation() OWNER TO phase3_control_plane_owner;

COMMENT ON FUNCTION private.reject_deletion_pending_identity_relation() IS 'Trigger-only invariant: committed account-deletion locks reject new or moved membership/invitation identity scope while allowing unchanged and privacy-reducing invitation updates.';

CREATE FUNCTION private.reject_membership_delete_with_live_attendance() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if exists (
    select 1
    from public.rehearsal_attendance as attendance
    where attendance.user_id = old.user_id
  ) then
    raise exception
      'Attendance must be anonymized before the membership is deleted'
      using errcode = '23503';
  end if;

  return null;
end;
$$;

ALTER FUNCTION private.reject_membership_delete_with_live_attendance() OWNER TO postgres;

COMMENT ON FUNCTION private.reject_membership_delete_with_live_attendance() IS 'Refuses to delete an organization membership while attendance in the same organization still carries that person''s Auth user id. Makes "membership gone but identifying attendance left behind" impossible rather than merely avoided.';

CREATE FUNCTION private.reject_organization_audit_mutation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin

  -- A nested trigger depth is necessary but not sufficient: unrelated triggers
  -- can also issue nested updates. Permit exactly one actor reference to make
  -- its FK-driven non-null -> null transition, and only after that parent row
  -- is no longer visible to this statement.
  if tg_op = 'UPDATE'
     and pg_trigger_depth() > 1
     and new.id = old.id
     and new.action = old.action
     and new.target_type = old.target_type
     and new.target_id is not distinct from old.target_id
     and new.occurred_at = old.occurred_at
     and new.metadata = old.metadata
     and (
       (
         old.actor_user_id is not null
         and new.actor_user_id is null
         and new.actor_membership_id is not distinct from old.actor_membership_id
         and not exists (
           select 1
           from auth.users as actor_user
           where actor_user.id = old.actor_user_id
         )
       )
       or
       (
         old.actor_membership_id is not null
         and new.actor_membership_id is null
         and new.actor_user_id is not distinct from old.actor_user_id
         and not exists (
           select 1
           from public.organization_memberships as actor_membership
           where actor_membership.id = old.actor_membership_id
         )
       )
     ) then
    return new;
  end if;

  raise exception 'Organization audit events are append-only';
end;
$$;

ALTER FUNCTION private.reject_organization_audit_mutation() OWNER TO postgres;

CREATE FUNCTION private.reject_rehearsal_attendance_identity_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  control_plane boolean := pg_catalog.pg_has_role(
    current_user,
    'phase3_control_plane_owner',
    'USAGE'
  );
  derived_membership_id uuid;
begin
  if tg_op = 'INSERT' then
    -- Anonymized attendance is only ever reached as a transition of a row that
    -- already exists, so a historical event can never be duplicated by
    -- inserting a second, anonymous copy of it.
    if new.anonymized_at is not null
      or new.voice_group_label_snapshot is not null
    then
      raise exception 'Anonymized rehearsal attendance cannot be inserted';
    end if;

    if new.user_id is null then
      new.membership_id := null;
    else
      select membership.id
      into derived_membership_id
      from public.organization_memberships as membership
      where membership.user_id = new.user_id;

      new.membership_id := derived_membership_id;
    end if;

    return new;
  end if;

  if new.rehearsal_id is distinct from old.rehearsal_id
  then
    raise exception 'Rehearsal attendance identity cannot be changed';
  end if;

  if new.anonymized_at is distinct from old.anonymized_at then
    if old.anonymized_at is not null then
      raise exception 'Rehearsal attendance anonymization cannot be reversed';
    end if;
    if not control_plane then
      raise exception 'Rehearsal attendance identity cannot be changed';
    end if;
  end if;

  if old.anonymized_at is not null then
    -- Historical evidence. Only the housekeeping timestamp may move.
    if new.user_id is not null
      or new.membership_id is not null
      or new.note is not null
      or new.attended is distinct from old.attended
      or new.voice_group_label_snapshot
         is distinct from old.voice_group_label_snapshot
    then
      raise exception 'Anonymized rehearsal attendance is historical and immutable';
    end if;
    return new;
  end if;

  if new.user_id is distinct from old.user_id then
    if new.user_id is not null then
      raise exception 'Rehearsal attendance identity cannot be changed';
    end if;

    -- Preserve the existing auth.users ON DELETE SET NULL referential action.
    -- Its internal FK trigger invokes this trigger at depth > 1; a direct row
    -- update (including a browser attempt to null/reassociate the user) is
    -- depth 1 and is still refused unless it is the control plane
    -- de-identifying this organization's own history.
    if not (control_plane or pg_catalog.pg_trigger_depth() > 1) then
      raise exception 'Rehearsal attendance identity cannot be changed';
    end if;
  end if;

  if new.voice_group_label_snapshot is not null
    and new.anonymized_at is null
  then
    raise exception 'A live rehearsal attendance row carries no voice snapshot';
  end if;

  if new.user_id is null then
    new.membership_id := null;
  else
    select membership.id
    into derived_membership_id
    from public.organization_memberships as membership
    where membership.user_id = new.user_id;

    new.membership_id := derived_membership_id;
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.reject_rehearsal_attendance_identity_change() OWNER TO postgres;

COMMENT ON FUNCTION private.reject_rehearsal_attendance_identity_change() IS 'Keeps rehearsal attendance identity immutable, derives the membership link from the row''s own identity, allows one-way de-identification only for the referential set-null action or the control plane, and makes an anonymized row permanently immutable.';

CREATE FUNCTION private.replace_organization_member_ensemble_assignments(target_membership_id uuid, target_role text, target_assignments jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  resolved record;
  selected_ensemble_ids uuid[] := array[]::uuid[];
  result jsonb;
begin
  perform 1
  from public.organization_memberships as membership
  where membership.id = target_membership_id
  for update;

  if not found then
    raise exception 'membership_not_found' using errcode = 'P0002';
  end if;

  for resolved in
    select *
    from private.resolve_onboarding_ensemble_assignments(
      target_role,
      target_assignments
    )
  loop
    selected_ensemble_ids := selected_ensemble_ids || resolved.ensemble_id;

    insert into public.ensemble_memberships (
      organization_membership_id,
      ensemble_id,
      voice_group_id
    ) values (
      target_membership_id,
      resolved.ensemble_id,
      resolved.voice_group_id
    )
    on conflict (
      ensemble_id,
      organization_membership_id
    ) do update
    set voice_group_id = excluded.voice_group_id;
  end loop;

  -- Archived associations are historical and remain retained. Only currently
  -- active participation is synchronized to the submitted management intent.
  delete from public.ensemble_memberships as ensemble_membership
  using public.ensembles as ensemble
  where ensemble_membership.organization_membership_id = target_membership_id
    and ensemble.id = ensemble_membership.ensemble_id
    and ensemble.status = 'active'
    and not (ensemble_membership.ensemble_id = any(selected_ensemble_ids));

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'ensemble_id', ensemble_membership.ensemble_id,
        'voice_group_id', ensemble_membership.voice_group_id
      ) order by ensemble.sort_order, ensemble.name, ensemble.id
    ),
    '[]'::jsonb
  )
  into result
  from public.ensemble_memberships as ensemble_membership
  join public.ensembles as ensemble
    on ensemble.id = ensemble_membership.ensemble_id
  where ensemble_membership.organization_membership_id = target_membership_id
    and ensemble.status = 'active';

  return result;
end;
$$;

ALTER FUNCTION private.replace_organization_member_ensemble_assignments(target_membership_id uuid, target_role text, target_assignments jsonb) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.require_password_for_onboarded_membership() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'active'
    and new.onboarding_method in ('admin_invite', 'admin_created')
    and new.account_setup_status = 'ready'
    and not private.account_has_chosen_password(new.user_id) then
    new.account_setup_status := 'setup_required';
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.require_password_for_onboarded_membership() OWNER TO postgres;

CREATE FUNCTION private.resolve_onboarding_ensemble_assignments(target_role text, target_assignments jsonb) RETURNS TABLE(ensemble_id uuid, voice_group_id uuid)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  payload jsonb := coalesce(target_assignments, '[]'::jsonb);
  active_ensemble_count integer;
  only_ensemble_id uuid;
begin
  if target_role not in ('member', 'guest', 'admin', 'owner') then
    raise exception 'Ensemble assignment role is invalid' using errcode = '22023';
  end if;

  if pg_catalog.jsonb_typeof(payload) <> 'array' then
    raise exception 'Ensemble assignments must be an array' using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(payload) as assignment(value)
    where pg_catalog.jsonb_typeof(assignment.value) <> 'object'
      or not (assignment.value ? 'ensemble_id')
      or pg_catalog.jsonb_typeof(assignment.value -> 'ensemble_id') <> 'string'
      or (
        assignment.value ? 'voice_group_id'
        and assignment.value -> 'voice_group_id' <> 'null'::jsonb
        and pg_catalog.jsonb_typeof(assignment.value -> 'voice_group_id') <> 'string'
      )
  ) then
    raise exception 'Ensemble assignment shape is invalid' using errcode = '22023';
  end if;

  if pg_catalog.jsonb_array_length(payload) = 0
     and target_role in ('member', 'guest') then
    select count(*), (array_agg(ensemble.id order by ensemble.id))[1]
    into active_ensemble_count, only_ensemble_id
    from public.ensembles as ensemble
    where ensemble.status = 'active';

    if active_ensemble_count = 1 then
      ensemble_id := only_ensemble_id;
      voice_group_id := null;
      return next;
      return;
    end if;

    if active_ensemble_count = 0 then
      raise exception 'participant_requires_active_ensemble'
        using errcode = '23514';
    end if;

    raise exception 'participant_requires_explicit_ensemble_assignment'
      using errcode = '23514';
  end if;

  if target_role in ('member', 'guest')
     and pg_catalog.jsonb_array_length(payload) = 0 then
    raise exception 'participant_requires_active_ensemble'
      using errcode = '23514';
  end if;

  if exists (
    select 1
    from (
      select (assignment.value ->> 'ensemble_id')::uuid as id,
             count(*) as duplicate_count
      from pg_catalog.jsonb_array_elements(payload) as assignment(value)
      group by (assignment.value ->> 'ensemble_id')::uuid
    ) as duplicate
    where duplicate.duplicate_count > 1
  ) then
    raise exception 'An Ensemble may be assigned only once' using errcode = '23505';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(payload) as assignment(value)
    left join public.ensembles as ensemble
      on ensemble.id = (assignment.value ->> 'ensemble_id')::uuid
     and ensemble.status = 'active'
    where ensemble.id is null
  ) then
    raise exception 'Ensemble assignment requires an active Ensemble'
      using errcode = '23514';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(payload) as assignment(value)
    left join public.voice_groups as voice_group
      on voice_group.ensemble_id = (assignment.value ->> 'ensemble_id')::uuid
     and voice_group.id = nullif(assignment.value ->> 'voice_group_id', '')::uuid
     and voice_group.is_active
    where nullif(assignment.value ->> 'voice_group_id', '') is not null
      and voice_group.id is null
  ) then
    raise exception 'Voice Group is not active in the selected Ensemble'
      using errcode = '23514';
  end if;

  return query
  select (assignment.value ->> 'ensemble_id')::uuid,
         nullif(assignment.value ->> 'voice_group_id', '')::uuid
  from pg_catalog.jsonb_array_elements(payload) as assignment(value)
  order by assignment.value ->> 'ensemble_id';
end;
$$;

ALTER FUNCTION private.resolve_onboarding_ensemble_assignments(target_role text, target_assignments jsonb) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if target_user_id is null or target_claim_token is null then
    return 'claim_lost';
  end if;

  if not exists (
    select 1
    from private.auth_identity_evaluation_queue as queue
    where queue.user_id = target_user_id
      and queue.status = 'claiming'
      and queue.claim_token = target_claim_token
  ) then
    return 'claim_lost';
  end if;

  return private.auth_identity_deletion_blocker(target_user_id);
end;
$$;

ALTER FUNCTION private.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) IS 'Last check before the Auth Admin call: confirms the caller still holds the claim and re-runs the global predicate. Returns null when the worker may proceed.';

CREATE FUNCTION private.seed_ensemble_piece_file_audiences() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_table_name = 'ensemble_pieces' then
    if new.status = 'active' then
      insert into public.ensemble_piece_file_audiences (
        ensemble_id,
        ensemble_piece_id,
        piece_id,
        piece_file_id,
        audience_scope
      )
      select
        new.ensemble_id,
        new.id,
        new.piece_id,
        file.id,
        'all'
      from public.piece_files as file
      where file.piece_id = new.piece_id
      on conflict (
        ensemble_piece_id,
        piece_file_id
      ) do nothing;
    end if;
  else
    insert into public.ensemble_piece_file_audiences (
      ensemble_id,
      ensemble_piece_id,
      piece_id,
      piece_file_id,
      audience_scope
    )
    select
      ensemble_piece.ensemble_id,
      ensemble_piece.id,
      ensemble_piece.piece_id,
      new.id,
      'all'
    from public.ensemble_pieces as ensemble_piece
    where ensemble_piece.piece_id = new.piece_id
      and ensemble_piece.status = 'active'
    on conflict (
      ensemble_piece_id,
      piece_file_id
    ) do nothing;
  end if;
  return new;
end;
$$;

ALTER FUNCTION private.seed_ensemble_piece_file_audiences() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.seed_ensemble_practice_section_audiences() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_table_name = 'ensemble_pieces' then
    if new.status = 'active' then
      insert into public.ensemble_practice_section_audiences (
        ensemble_id,
        ensemble_piece_id,
        piece_id,
        practice_section_id,
        audience_scope,
        is_active,
        sort_order
      )
      select
        new.ensemble_id,
        new.id,
        new.piece_id,
        section.id,
        'all',
        coalesce(section.is_active, true),
        coalesce(section.sort_order, 0)
      from public.practice_sections as section
      where section.piece_id = new.piece_id
        and section.source_rehearsal_id is null
        and section.is_standalone and section.created_for_assignment_id is null
      on conflict (
        ensemble_piece_id,
        practice_section_id
      ) do nothing;
    end if;
  elsif new.source_rehearsal_id is null and new.is_standalone and new.created_for_assignment_id is null then
    insert into public.ensemble_practice_section_audiences (
      ensemble_id,
      ensemble_piece_id,
      piece_id,
      practice_section_id,
      audience_scope,
      is_active,
      sort_order
    )
    select
      association.ensemble_id,
      association.id,
      association.piece_id,
      new.id,
      'all',
      coalesce(new.is_active, true),
      coalesce(new.sort_order, 0)
    from public.ensemble_pieces as association
    where association.piece_id = new.piece_id
      and association.status = 'active'
    on conflict (
      ensemble_piece_id,
      practice_section_id
    ) do nothing;
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.seed_ensemble_practice_section_audiences() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.self_account_deletion_email(target_user_id uuid) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  resolved text;
begin
  if target_user_id is null
     or target_user_id is distinct from private.current_auth_user_id() then
    return null;
  end if;

  select directory.email_normalized into resolved
  from private.auth_identity_directory_fact(target_user_id) as directory;

  return resolved;
end;
$$;

ALTER FUNCTION private.self_account_deletion_email(target_user_id uuid) OWNER TO postgres;

COMMENT ON FUNCTION private.self_account_deletion_email(target_user_id uuid) IS 'Returns the authenticated caller''s normalized address for invitation cleanup. Returns null for any other identity.';

CREATE FUNCTION private.serialize_auth_email_relationship_scope_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if tg_table_schema <> 'auth'
     or tg_table_name <> 'users'
     or tg_op <> 'UPDATE' then
    raise exception 'Unexpected Auth email serialization source'
      using errcode = '55000';
  end if;

  perform pg_catalog.pg_advisory_xact_lock_shared(
    pg_catalog.hashtextextended(
      'choirspace:member-invitation-scope-change',
      0::bigint
    )
  );
  return null;
end;
$$;

ALTER FUNCTION private.serialize_auth_email_relationship_scope_change() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION private.serialize_auth_email_relationship_scope_change() IS 'BEFORE STATEMENT Auth email gate. Email changes share the relationship-scope lock so global account deletion reads a stable invitation identity.';

CREATE FUNCTION private.serialize_member_invitation_scope_increase() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  perform pg_catalog.pg_advisory_xact_lock_shared(
    pg_catalog.hashtextextended(
      'choirspace:member-invitation-scope-change',
      0::bigint
    )
  );
  return null;
end;
$$;

ALTER FUNCTION private.serialize_member_invitation_scope_increase() OWNER TO phase3_control_plane_owner;

COMMENT ON FUNCTION private.serialize_member_invitation_scope_increase() IS 'BEFORE STATEMENT trigger gate. Relationship-scope increases share one transaction lock so global account deletion can take the exclusive form and scan a stable scope.';

CREATE FUNCTION private.storage_binding_identity_is_consistent(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select case private.classify_private_storage_object_name(
    target_bucket_id, target_object_name, target_resource_kind
  )
    when 'legacy' then true
    when 'managed' then
      (
        target_resource_id is null
        or private.storage_object_resource_id(
          target_bucket_id, target_object_name, target_resource_kind
        ) = target_resource_id
      )
    else false
  end;
$$;

ALTER FUNCTION private.storage_binding_identity_is_consistent(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.storage_binding_reference_count(target_bucket_id text, target_object_name text) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select pg_catalog.count(*)
  from (
    select storage_path as object_name
    from public.piece_files
    where target_bucket_id = 'choir-files'
      and storage_path = target_object_name
    union all
    select storage_path
    from public.piece_reference_recordings
    where target_bucket_id = 'choir-files'
      and storage_path = target_object_name
    union all
    select file_path
    from public.learning_resources
    where target_bucket_id = 'choir-files'
      and file_path = target_object_name
    union all
    select musicxml_file_path
    from public.learning_resources
    where target_bucket_id = 'choir-files'
      and musicxml_file_path = target_object_name
    union all
    select audio_file_path
    from public.learning_resources
    where target_bucket_id = 'choir-files'
      and audio_file_path = target_object_name
    union all
    select storage_path
    from public.recordings
    where target_bucket_id = 'concert-recordings'
      and storage_path = target_object_name
  ) as canonical_references;
$$;

ALTER FUNCTION private.storage_binding_reference_count(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.storage_binding_reference_exists(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select case target_resource_kind
    when 'piece_file' then exists (
      select 1 from public.piece_files
      where id = target_resource_id
        and storage_path = target_object_name
        and target_bucket_id = 'choir-files'
    )
    when 'piece_reference_recording' then exists (
      select 1 from public.piece_reference_recordings
      where id = target_resource_id
        and storage_path = target_object_name
        and target_bucket_id = 'choir-files'
    )
    when 'learning_resource_pdf' then exists (
      select 1 from public.learning_resources
      where id = target_resource_id
        and file_path = target_object_name
        and target_bucket_id = 'choir-files'
    )
    when 'learning_resource_musicxml' then exists (
      select 1 from public.learning_resources
      where id = target_resource_id
        and musicxml_file_path = target_object_name
        and target_bucket_id = 'choir-files'
    )
    when 'learning_resource_audio' then exists (
      select 1 from public.learning_resources
      where id = target_resource_id
        and audio_file_path = target_object_name
        and target_bucket_id = 'choir-files'
    )
    when 'concert_recording' then exists (
      select 1 from public.recordings
      where id = target_resource_id
        and storage_path = target_object_name
        and target_bucket_id = 'concert-recordings'
    )
    else false
  end;
$$;

ALTER FUNCTION private.storage_binding_reference_exists(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.storage_binding_resource_exists(target_resource_kind text, target_resource_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select case target_resource_kind
    when 'piece_file' then exists (
      select 1 from public.piece_files
      where id = target_resource_id
    )
    when 'piece_reference_recording' then exists (
      select 1 from public.piece_reference_recordings
      where id = target_resource_id
    )
    when 'learning_resource_pdf' then exists (
      select 1 from public.learning_resources
      where id = target_resource_id
    )
    when 'learning_resource_musicxml' then exists (
      select 1 from public.learning_resources
      where id = target_resource_id
    )
    when 'learning_resource_audio' then exists (
      select 1 from public.learning_resources
      where id = target_resource_id
    )
    when 'concert_recording' then exists (
      select 1 from public.recordings
      where id = target_resource_id
    )
    else false
  end;
$$;

ALTER FUNCTION private.storage_binding_resource_exists(target_resource_kind text, target_resource_id uuid) OWNER TO phase3_storage_owner;

CREATE TABLE private.storage_historical_migrations (
    id uuid DEFAULT extensions.gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    source_entry_id text NOT NULL,
    batch_id text NOT NULL,
    source_bucket_id text NOT NULL,
    source_object_name text NOT NULL,
    target_bucket_id text NOT NULL,
    target_object_name text NOT NULL,
    resource_kind text NOT NULL,
    resource_id uuid NOT NULL,
    parent_resource_id uuid,
    expected_size_bytes bigint NOT NULL,
    source_checksum_sha256 text NOT NULL,
    target_checksum_sha256 text NOT NULL,
    state text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    authority_switched_at timestamp with time zone,
    read_verified_at timestamp with time zone,
    rolled_back_at timestamp with time zone,
    CONSTRAINT storage_historical_migrations_bucket_check CHECK (((source_bucket_id = target_bucket_id) AND (((source_bucket_id = 'choir-files'::text) AND (resource_kind = ANY (ARRAY['piece_file'::text, 'piece_reference_recording'::text, 'learning_resource_pdf'::text, 'learning_resource_musicxml'::text, 'learning_resource_audio'::text]))) OR ((source_bucket_id = 'concert-recordings'::text) AND (resource_kind = 'concert_recording'::text))))),
    CONSTRAINT storage_historical_migrations_checksum_check CHECK (((source_checksum_sha256 ~ '^[0-9a-f]{64}$'::text) AND (target_checksum_sha256 ~ '^[0-9a-f]{64}$'::text) AND (source_checksum_sha256 = target_checksum_sha256))),
    CONSTRAINT storage_historical_migrations_identity_check CHECK (((source_entry_id ~ '^storage_[0-9a-f-]{36}$'::text) AND (source_object_name <> target_object_name) AND ((length(batch_id) >= 1) AND (length(batch_id) <= 100)) AND (expected_size_bytes >= 0))),
    CONSTRAINT storage_historical_migrations_state_check CHECK ((state = ANY (ARRAY['target_prepared'::text, 'authoritative'::text, 'verified'::text, 'rolled_back'::text]))),
    CONSTRAINT storage_historical_migrations_time_check CHECK ((((state = 'target_prepared'::text) AND (authority_switched_at IS NULL) AND (read_verified_at IS NULL) AND (rolled_back_at IS NULL)) OR ((state = 'authoritative'::text) AND (authority_switched_at IS NOT NULL) AND (read_verified_at IS NULL) AND (rolled_back_at IS NULL)) OR ((state = 'verified'::text) AND (authority_switched_at IS NOT NULL) AND (read_verified_at IS NOT NULL) AND (rolled_back_at IS NULL)) OR ((state = 'rolled_back'::text) AND (authority_switched_at IS NOT NULL) AND (rolled_back_at IS NOT NULL))))
);

ALTER TABLE private.storage_historical_migrations OWNER TO phase3_storage_owner;

COMMENT ON TABLE private.storage_historical_migrations IS 'Phase 5H exact historical source-to-target authority ledger. Paths remain private and reports are operator artifacts.';

CREATE FUNCTION private.storage_historical_migration_switch_reference(migration private.storage_historical_migrations, expected_object_name text, replacement_object_name text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  changed_count integer;
begin
  case migration.resource_kind
    when 'piece_file' then
      update public.piece_files
      set storage_path = replacement_object_name
      where id = migration.resource_id
        and piece_id = migration.parent_resource_id
        and storage_path = expected_object_name;
    when 'piece_reference_recording' then
      update public.piece_reference_recordings
      set storage_path = replacement_object_name
      where id = migration.resource_id
        and piece_id = migration.parent_resource_id
        and storage_path = expected_object_name;
    when 'learning_resource_pdf' then
      update public.learning_resources
      set file_path = replacement_object_name
      where id = migration.resource_id
        and file_path = expected_object_name;
    when 'learning_resource_musicxml' then
      update public.learning_resources
      set musicxml_file_path = replacement_object_name
      where id = migration.resource_id
        and musicxml_file_path = expected_object_name;
    when 'learning_resource_audio' then
      update public.learning_resources
      set audio_file_path = replacement_object_name
      where id = migration.resource_id
        and audio_file_path = expected_object_name;
    when 'concert_recording' then
      update public.recordings
      set storage_path = replacement_object_name
      where id = migration.resource_id
        and storage_path = expected_object_name
        and (
          migration.parent_resource_id is null
          or project_id = migration.parent_resource_id
          or piece_id = migration.parent_resource_id
        );
    else
      raise exception using errcode = '22023', message = 'Unsupported historical Storage resource kind';
  end case;
  get diagnostics changed_count = row_count;
  return changed_count;
end;
$$;

ALTER FUNCTION private.storage_historical_migration_switch_reference(migration private.storage_historical_migrations, expected_object_name text, replacement_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.storage_janitor_assert_parameters(target_batch_size integer, target_cleanup_delay interval, target_reservation_grace interval, target_unbound_minimum_age interval DEFAULT '30 days'::interval, target_reobservation_interval interval DEFAULT '24:00:00'::interval) RETURNS void
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
begin
  if target_batch_size < 1 or target_batch_size > 50 then
    raise exception using errcode = '22023', message = 'Storage janitor batch size must be between 1 and 50';
  end if;
  if target_cleanup_delay < interval '15 minutes'
     or target_cleanup_delay > interval '7 days' then
    raise exception using errcode = '22023', message = 'Storage janitor cleanup delay is outside its safety bounds';
  end if;
  if target_reservation_grace < interval '24 hours'
     or target_reservation_grace > interval '30 days' then
    raise exception using errcode = '22023', message = 'Storage janitor reservation grace is outside its safety bounds';
  end if;
  if target_unbound_minimum_age < interval '30 days'
     or target_unbound_minimum_age > interval '365 days' then
    raise exception using errcode = '22023', message = 'Storage janitor unbound age is outside its safety bounds';
  end if;
  if target_reobservation_interval < interval '24 hours'
     or target_reobservation_interval > interval '30 days' then
    raise exception using errcode = '22023', message = 'Storage janitor re-observation interval is outside its safety bounds';
  end if;
end;
$$;

ALTER FUNCTION private.storage_janitor_assert_parameters(target_batch_size integer, target_cleanup_delay interval, target_reservation_grace interval, target_unbound_minimum_age interval, target_reobservation_interval interval) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.storage_janitor_current_references() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  snapshot jsonb;
begin
  -- This is a machine-only read: signed service claims replace a member actor.
  if coalesce(nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
       <> 'service_role' then
    raise exception using errcode = '42501', message = 'Storage janitor service role required';
  end if;

  with canonical_references as (
    select 'choir-files'::text as bucket_id, f.storage_path as object_name,
      'piece_file'::text as resource_kind, f.id as resource_id
    from public.piece_files as f
    union all
    select 'choir-files', r.storage_path, 'piece_reference_recording', r.id
    from public.piece_reference_recordings as r where r.storage_path is not null
    union all
    select 'choir-files', r.file_path, 'learning_resource_pdf', r.id
    from public.learning_resources as r where r.file_path is not null
    union all
    select 'choir-files', r.musicxml_file_path, 'learning_resource_musicxml', r.id
    from public.learning_resources as r where r.musicxml_file_path is not null
    union all
    select 'choir-files', r.audio_file_path, 'learning_resource_audio', r.id
    from public.learning_resources as r where r.audio_file_path is not null
    union all
    select 'concert-recordings', r.storage_path, 'concert_recording', r.id
    from public.recordings as r where r.storage_path is not null
    union all
    select 'organization-branding', s.logo_path, 'organization_branding_logo', s.id
    from public.organization_settings as s where s.logo_path like 'organization/%'
  ), bounded_references as materialized (
    select * from canonical_references limit 10001
  ), checked_references as (
    select pg_catalog.encode(extensions.digest(
        pg_catalog.convert_to(r.bucket_id, 'UTF8') || pg_catalog.decode('00', 'hex')
        || pg_catalog.convert_to(r.object_name, 'UTF8'), 'sha256'), 'hex') as identity_sha256,
      case when r.bucket_id = 'organization-branding' then
        r.object_name like 'organization/00000000-0000-0000-0000-000000000001/%'
        and private.storage_object_size_bytes(r.bucket_id,r.object_name) is not null
      else coalesce(b.resource_kind = r.resource_kind and b.resource_id = r.resource_id
        and b.state = 'finalized', false) end as binding_matches,
      case when r.bucket_id = 'organization-branding' then private.storage_object_size_bytes(r.bucket_id,r.object_name)
        else b.object_size_bytes end as object_size_bytes
    from bounded_references as r
    left join private.storage_object_bindings as b
      on b.bucket_id = r.bucket_id and b.object_name = r.object_name
  )
  select pg_catalog.jsonb_build_object(
    'format', 'storage-janitor-current-references-v1',
    'reserved_size_bytes', (select coalesce(sum(reserved_size_bytes),0)
      from private.storage_object_bindings where state in ('reserved','ready','claimed')),
    'finalized_size_bytes', (select coalesce(sum(object_size_bytes),0)
      from private.storage_object_bindings where state = 'finalized')
      + (select coalesce(sum(private.storage_object_size_bytes('organization-branding',logo_path)),0)
        from public.organization_settings where logo_path like 'organization/%'),
    'reference_count', pg_catalog.count(*),
    'references', coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r)
      order by r.identity_sha256), '[]'::jsonb)
  ) into snapshot from checked_references as r;

  if (snapshot ->> 'reference_count')::bigint > 10000 then
    raise exception using errcode = '54000', message = 'Storage janitor reference bound exceeded';
  end if;
  return snapshot;
end;
$$;

ALTER FUNCTION private.storage_janitor_current_references() OWNER TO phase3_storage_owner;

CREATE FUNCTION private.storage_object_parent_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) RETURNS uuid
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select case
    when private.classify_private_storage_object_name(
      target_bucket_id, target_object_name, target_resource_kind
    ) = 'managed'
      and target_resource_kind in ('piece_file', 'piece_reference_recording')
    then pg_catalog.split_part(target_object_name, '/', 3)::uuid
    else null::uuid
  end;
$$;

ALTER FUNCTION private.storage_object_parent_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.storage_object_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) RETURNS uuid
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
select case
    when private.classify_private_storage_object_name(
      target_bucket_id, target_object_name, target_resource_kind
    ) <> 'managed' then null::uuid
    when target_resource_kind in ('piece_file', 'piece_reference_recording')
      then pg_catalog.split_part(target_object_name, '/', 5)::uuid
    else pg_catalog.split_part(target_object_name, '/', 3)::uuid
  end;
$$;

ALTER FUNCTION private.storage_object_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.storage_object_size_bytes(target_bucket_id text, target_object_name text) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
select case
    when object.metadata ->> 'size' ~ '^[0-9]+$'
      and (object.metadata ->> 'size')::numeric <= 9223372036854775807
    then (object.metadata ->> 'size')::bigint
    else null::bigint
  end
  from storage.objects as object
  where object.bucket_id = target_bucket_id
    and object.name = target_object_name;
$_$;

ALTER FUNCTION private.storage_object_size_bytes(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION private.sync_membership_to_profile() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  previous_sync_state text := current_setting(
    'app.phase1a_membership_sync',
    true
  );
begin
  if coalesce(previous_sync_state, '') <> '' then
    return coalesce(new, old);
  end if;

  perform set_config(
    'app.phase1a_membership_sync',
    'membership_to_profile',
    true
  );

  if tg_op = 'DELETE' then
    delete from public.profiles
    where membership_id = old.id
      and id = old.user_id;

    if not found then
      raise exception 'Legacy profile compatibility row is missing';
    end if;
    perform set_config(
      'app.phase1a_membership_sync',
      coalesce(previous_sync_state, ''),
      true
    );
    return old;
  end if;

  if tg_op = 'INSERT' then
    insert into public.profiles (
      membership_id, id, email_normalized,
      display_name, role, status,
      guest_can_view_sheet_music, guest_access_expires_at, approved_at,
      approved_by, deactivated_at, deactivated_by, deactivation_reason,
      rejected_at, rejected_by, reject_reason, onboarding_method,
      account_setup_status, created_at, updated_at
    ) values (
      new.id, new.user_id,
      new.email_normalized, new.display_name,
      case when new.role = 'owner' then 'admin' else new.role end,
      new.status,
      new.guest_can_view_sheet_music, new.guest_access_expires_at,
      new.approved_at, new.approved_by, new.deactivated_at,
      new.deactivated_by, new.deactivation_reason, new.rejected_at,
      new.rejected_by, new.reject_reason, new.onboarding_method,
      new.account_setup_status, new.created_at, new.updated_at
    );
    perform set_config(
      'app.phase1a_membership_sync',
      coalesce(previous_sync_state, ''),
      true
    );
    return new;
  end if;

  update public.profiles
  set email_normalized = new.email_normalized,
      display_name = new.display_name,
      role = case when new.role = 'owner' then 'admin' else new.role end,
      status = new.status,
      guest_can_view_sheet_music = new.guest_can_view_sheet_music,
      guest_access_expires_at = new.guest_access_expires_at,
      approved_at = new.approved_at,
      approved_by = new.approved_by,
      deactivated_at = new.deactivated_at,
      deactivated_by = new.deactivated_by,
      deactivation_reason = new.deactivation_reason,
      rejected_at = new.rejected_at,
      rejected_by = new.rejected_by,
      reject_reason = new.reject_reason,
      onboarding_method = new.onboarding_method,
      account_setup_status = new.account_setup_status
  where membership_id = new.id
    and id = new.user_id;

  if not found then
    raise exception 'Legacy profile compatibility row is missing';
  end if;

  perform set_config(
    'app.phase1a_membership_sync',
    coalesce(previous_sync_state, ''),
    true
  );
  return new;
exception
  when others then
    perform set_config(
      'app.phase1a_membership_sync',
      coalesce(previous_sync_state, ''),
      true
    );
    raise;
end;
$$;

ALTER FUNCTION private.sync_membership_to_profile() OWNER TO phase1a_compatibility_owner;

COMMENT ON FUNCTION private.sync_membership_to_profile() IS 'One-way presentation compatibility projection from canonical organization_memberships to profiles; it grants no authority.';

CREATE FUNCTION private.sync_organization_to_settings() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  update public.organization_settings
  set organization_name = new.name,
      is_active = (new.status = 'active')
  where id = new.id;

  if not found then
    raise exception 'Organization compatibility row is missing';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.sync_organization_to_settings() OWNER TO phase1a_compatibility_owner;

COMMENT ON FUNCTION private.sync_organization_to_settings() IS 'Copies the choir name and active flag to the single presentation record.';

CREATE FUNCTION private.sync_practice_section_audience_metadata() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.ensemble_practice_section_audiences as audience
  set is_active = coalesce(new.is_active, true),
      sort_order = coalesce(new.sort_order, 0)
  where audience.practice_section_id = new.id;
  return new;
end;
$$;

ALTER FUNCTION private.sync_practice_section_audience_metadata() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.sync_rehearsal_practice_section_audience() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform private.refresh_rehearsal_practice_section_audience(
      old.practice_section_id
    );
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform private.refresh_rehearsal_practice_section_audience(
      new.practice_section_id
    );
  end if;
  return null;
end;
$$;

ALTER FUNCTION private.sync_rehearsal_practice_section_audience() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.transition_removed_storage_object_binding() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  old_json jsonb := pg_catalog.to_jsonb(old);
  new_json jsonb := case when tg_op = 'DELETE' then null else pg_catalog.to_jsonb(new) end;
  target_bucket_id text := tg_argv[0];
  target_column_name text := tg_argv[1];
  target_resource_kind text := tg_argv[2];
  old_object_name text := old_json ->> target_column_name;
  new_object_name text := new_json ->> target_column_name;
begin
  if not private.is_expected_storage_binding_trigger(
    tg_table_schema,
    tg_table_name,
    target_column_name,
    target_bucket_id,
    target_resource_kind
  ) then
    raise exception using
      errcode = '42501',
      message = 'Unexpected managed Storage removal trigger attachment';
  end if;

  if old_object_name is null
     or old_object_name is not distinct from new_object_name then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if private.storage_binding_reference_count(
       target_bucket_id,
       old_object_name
     ) = 0 then
    update private.storage_object_bindings as binding
    set state = case
          when exists (
            select 1 from storage.objects
            where bucket_id = target_bucket_id and name = old_object_name
          ) then 'cleanup'
          else 'retired'
        end,
        cleanup_token = extensions.gen_random_uuid(),
        cleanup_generation = binding.cleanup_generation + 1,
        cleanup_requested_at = pg_catalog.clock_timestamp(),
        cleanup_authorized_by = null,
        cleanup_authorized_generation = null,
        cleanup_authorized_at = null,
        cleanup_authorization_expires_at = null,
        updated_at = pg_catalog.clock_timestamp()
    where binding.bucket_id = target_bucket_id
      and binding.object_name = old_object_name
      and binding.state in ('claimed', 'finalized');
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

ALTER FUNCTION private.transition_removed_storage_object_binding() OWNER TO phase3_storage_owner;

CREATE FUNCTION private.validate_ensemble_piece_file_audience() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  target_audience_id uuid;
  target_scope text;
  target_count integer;
begin
  if tg_table_name = 'ensemble_piece_file_audiences' then
    target_audience_id := case
      when tg_op = 'DELETE' then old.id
      else new.id
    end;
  else
    target_audience_id := case
      when tg_op = 'DELETE' then old.audience_id
      else new.audience_id
    end;
  end if;

  select audience.audience_scope
  into target_scope
  from public.ensemble_piece_file_audiences as audience
  where audience.id = target_audience_id;

  if not found then
    return null;
  end if;

  select count(*)::integer
  into target_count
  from public.ensemble_piece_file_voice_groups as link
  where link.audience_id = target_audience_id;

  if (target_scope = 'all' and target_count <> 0)
     or (target_scope = 'selected' and target_count = 0) then
    raise exception
      'Ensemble Piece-file audience scope does not match its Voice Groups'
      using errcode = '23514';
  end if;

  return null;
end;
$$;

ALTER FUNCTION private.validate_ensemble_piece_file_audience() OWNER TO postgres;

CREATE FUNCTION private.validate_ensemble_practice_section_audience() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  target_audience_id uuid;
  target_scope text;
  target_count integer;
begin
  if tg_table_name = 'ensemble_practice_section_audiences' then
    target_audience_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    target_audience_id := case
      when tg_op = 'DELETE' then old.audience_id
      else new.audience_id
    end;
  end if;

  select audience.audience_scope
  into target_scope
  from public.ensemble_practice_section_audiences as audience
  where audience.id = target_audience_id;

  if not found then
    return null;
  end if;

  select count(*)::integer
  into target_count
  from public.ensemble_practice_section_voice_groups as link
  where link.audience_id = target_audience_id;

  if (target_scope = 'all' and target_count <> 0)
     or (target_scope = 'selected' and target_count = 0) then
    raise exception
      'Ensemble difficult-passage audience scope does not match its Voice Groups'
      using errcode = '23514';
  end if;

  return null;
end;
$$;

ALTER FUNCTION private.validate_ensemble_practice_section_audience() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION private.validate_practice_assignment_audience() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  target_assignment_id uuid;
  assignment_ensemble_id uuid;
  assignment_scope text;
  selected_count integer;
begin
  if tg_table_name = 'practice_assignments' then
    target_assignment_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    target_assignment_id := case
      when tg_op = 'DELETE' then old.practice_assignment_id
      else new.practice_assignment_id
    end;
  end if;

  select assignment.ensemble_id, assignment.audience_scope
  into assignment_ensemble_id, assignment_scope
  from public.practice_assignments as assignment
  where assignment.id = target_assignment_id;

  if not found or assignment_ensemble_id is null then
    return null;
  end if;

  select count(*)
  into selected_count
  from public.practice_assignment_voice_groups as audience
  where audience.practice_assignment_id = target_assignment_id;

  if assignment_scope = 'selected' and selected_count = 0 then
    raise exception 'Selected Practice Assignment audiences require at least one Voice Group'
      using errcode = '23514';
  end if;

  if assignment_scope = 'all' and selected_count <> 0 then
    raise exception 'All-member Practice Assignments cannot retain selected Voice Groups'
      using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.practice_assignment_voice_groups as audience
    join public.voice_groups as voice_group
      on voice_group.id = audience.voice_group_id
    where audience.practice_assignment_id = target_assignment_id
      and (
        audience.ensemble_id is distinct from assignment_ensemble_id
        or voice_group.ensemble_id is distinct from assignment_ensemble_id
      )
  ) then
    raise exception 'Practice Assignment audiences must belong to the exact Assignment Ensemble'
      using errcode = '23514';
  end if;

  return null;
end;
$$;

ALTER FUNCTION private.validate_practice_assignment_audience() OWNER TO postgres;

CREATE FUNCTION private.validate_practice_assignment_relationships() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.ensemble_id is null then
    return new;
  end if;

  if not private.ensemble_is_active(new.ensemble_id) then
    raise exception 'Practice Assignments require an active exact Ensemble'
      using errcode = '23514';
  end if;

  if new.piece_id is not null and not exists (
    select 1
    from public.ensemble_pieces as association
    where association.ensemble_id = new.ensemble_id
      and association.piece_id = new.piece_id
      and association.status = 'active'
  ) then
    raise exception 'Practice Assignment Piece requires active exact-Ensemble repertoire'
      using errcode = '23514';
  end if;

  if new.rehearsal_id is not null and not exists (
    select 1
    from public.rehearsals as rehearsal
    where rehearsal.ensemble_id = new.ensemble_id
      and rehearsal.id = new.rehearsal_id
  ) then
    raise exception 'Practice Assignment Rehearsal must belong to the exact Ensemble'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.validate_practice_assignment_relationships() OWNER TO postgres;

CREATE FUNCTION private.validate_rehearsal_audience() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  target_rehearsal_id uuid;
  rehearsal_ensemble_id uuid;
  rehearsal_type text;
  rehearsal_scope text;
  selected_count integer;
begin
  if tg_table_name = 'rehearsals' then
    target_rehearsal_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    target_rehearsal_id := case when tg_op = 'DELETE' then old.rehearsal_id else new.rehearsal_id end;
  end if;

  select rehearsal.ensemble_id, rehearsal.type, rehearsal.audience_scope
  into rehearsal_ensemble_id, rehearsal_type, rehearsal_scope
  from public.rehearsals as rehearsal
  where rehearsal.id = target_rehearsal_id;

  if not found then
    return null;
  end if;

  select count(*)
  into selected_count
  from public.rehearsal_voice_groups as audience
  where audience.rehearsal_id = target_rehearsal_id;

  if rehearsal_type = 'sectional' and rehearsal_scope <> 'selected' then
    raise exception 'Sectional rehearsals require selected voice groups'
      using errcode = '23514';
  end if;

  if rehearsal_scope = 'selected' and selected_count = 0 then
    raise exception 'Selected rehearsal audiences require at least one voice group'
      using errcode = '23514';
  end if;

  if rehearsal_scope = 'all' and selected_count <> 0 then
    raise exception 'All-member rehearsals cannot retain selected voice groups'
      using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.rehearsal_voice_groups as audience
    join public.voice_groups as voice_group
      on voice_group.id = audience.voice_group_id
    where audience.rehearsal_id = target_rehearsal_id
      and (
        audience.ensemble_id is distinct from rehearsal_ensemble_id
        or voice_group.ensemble_id is distinct from rehearsal_ensemble_id
      )
  ) then
    raise exception 'Rehearsal audiences must belong to the exact Rehearsal Ensemble'
      using errcode = '23514';
  end if;

  return null;
end;
$$;

ALTER FUNCTION private.validate_rehearsal_audience() OWNER TO postgres;

CREATE FUNCTION private.validate_rehearsal_piece_usage() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  target_ensemble_id uuid;
begin
  select rehearsal.ensemble_id
  into target_ensemble_id
  from public.rehearsals as rehearsal
  where rehearsal.id = new.rehearsal_id;

  -- NULL is the untouched pre-6.5I Production migration state. New runtime
  -- rehearsal writes require a non-NULL exact Ensemble through Phase 6.5E.
  if target_ensemble_id is null then
    return new;
  end if;

  if not exists (
    select 1
    from public.ensemble_pieces as ensemble_piece
    where ensemble_piece.ensemble_id = target_ensemble_id
      and ensemble_piece.piece_id = new.piece_id
      and ensemble_piece.status = 'active'
  ) then
    raise exception 'Rehearsal Piece requires active exact-Ensemble repertoire'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

ALTER FUNCTION private.validate_rehearsal_piece_usage() OWNER TO postgres;

CREATE FUNCTION public.accept_member_invitation(target_invitation_id uuid) RETURNS TABLE(invitation_id uuid, onboarding_method text, requires_password_setup boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_id uuid := private.current_auth_user_id();
  selected_invitation public.choir_invitations%rowtype;
  selected_membership public.organization_memberships%rowtype;
  assignments jsonb;
  needs_password boolean;
begin
  perform private.lock_member_invitation_for_invitation(target_invitation_id);
  if requester_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  select invitation.* into selected_invitation
  from public.choir_invitations as invitation
  where invitation.id = target_invitation_id
    and invitation.auth_user_id = requester_id
  for update;

  if not found then
    raise exception 'Invitation was not found' using errcode = 'P0002';
  end if;

  needs_password := not public.current_user_has_password();

  if selected_invitation.accepted_at is not null then
    -- This branch is an idempotent read. Deliberately do not lock the
    -- membership after the accepted invitation: self-exit paths serialize on
    -- membership before redacting invitation history.
    select membership.* into selected_membership
    from public.organization_memberships as membership
    where membership.user_id = requester_id
      and membership.status = 'active';

    if not found or selected_membership.status <> 'active' then
      raise exception 'Accepted invitation has no active membership'
        using errcode = 'P0002';
    end if;

    return query
    select
      selected_invitation.id,
      selected_invitation.onboarding_method,
      needs_password
        or selected_membership.account_setup_status in (
          'setup_required',
          'delivery_failed'
        );
    return;
  end if;

  if selected_invitation.onboarding_method <> 'admin_invite'
     or selected_invitation.cancelled_at is not null
     or selected_invitation.delivery_status <> 'sent'
     or (
       selected_invitation.expires_at is not null
       and selected_invitation.expires_at <= pg_catalog.now()
     ) then
    raise exception 'Invitation is not eligible for acceptance'
      using errcode = '22023';
  end if;

  perform private.assert_organization_accepts_onboarding();

  select membership.* into selected_membership
  from public.organization_memberships as membership
  where membership.user_id = requester_id
  for update;

  if not found or selected_membership.status <> 'pending' then
    raise exception 'Only a pending invitation membership can be accepted'
      using errcode = '22023';
  end if;

  needs_password := needs_password or nullif(pg_catalog.btrim(coalesce(
    selected_invitation.display_name,
    selected_membership.display_name
  )), '') is null;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'ensemble_id', intended.ensemble_id,
        'voice_group_id', intended.voice_group_id
      ) order by intended.ensemble_id
    ),
    '[]'::jsonb
  ) into assignments
  from public.choir_invitation_ensemble_assignments as intended
  where intended.invitation_id = selected_invitation.id;

  update public.organization_memberships as membership
  set display_name = coalesce(
        nullif(pg_catalog.btrim(selected_invitation.display_name), ''),
        membership.display_name
      ),
      role = selected_invitation.intended_role,
      status = 'active',
      guest_can_view_sheet_music = case
        when selected_invitation.intended_role = 'guest'
          then selected_invitation.guest_can_view_sheet_music
        else false
      end,
      guest_access_expires_at = case
        when selected_invitation.intended_role = 'guest'
          then selected_invitation.guest_access_expires_at
        else null
      end,
      onboarding_method = 'admin_invite',
      account_setup_status = case
        when needs_password then 'setup_required'
        else 'ready'
      end,
      approved_at = coalesce(membership.approved_at, pg_catalog.now()),
      approved_by = coalesce(
        membership.approved_by,
        selected_invitation.invited_by
      ),
      deactivated_at = null,
      deactivated_by = null,
      deactivation_reason = null,
      rejected_at = null,
      rejected_by = null,
      reject_reason = null
  where membership.id = selected_membership.id;

  perform private.replace_organization_member_ensemble_assignments(
    selected_membership.id,
    selected_invitation.intended_role,
    assignments
  );

  update public.choir_invitations as invitation
  set accepted_at = pg_catalog.now(),
      delivery_error = null
  where invitation.id = selected_invitation.id;

  perform private.append_organization_audit_event(
    requester_id,
    selected_membership.id,
    'organization.invitation_accepted',
    'choir_invitation',
    selected_invitation.id,
    pg_catalog.jsonb_build_object(
      'membership_id', selected_membership.id,
      'ensemble_assignments', assignments
    )
  );

  return query
  select
    selected_invitation.id,
    selected_invitation.onboarding_method,
    needs_password;
end;
$$;

ALTER FUNCTION public.accept_member_invitation(target_invitation_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.add_member_initial_ensemble(target_membership_id uuid, target_ensemble_id uuid, target_voice_group_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  member public.organization_memberships%rowtype;
  assignments jsonb;
begin
  perform private.control_plane_actor('membership_administration');
  select * into strict member from public.organization_memberships
  where id = target_membership_id for update;
  if member.status <> 'active' or member.role = 'owner' then
    raise exception 'Only active non-owner memberships can be assigned' using errcode = '42501';
  end if;
  if exists (select 1 from public.ensemble_memberships where organization_membership_id = member.id and ensemble_id = target_ensemble_id) then return; end if;
  select coalesce(jsonb_agg(jsonb_build_object('ensemble_id', ensemble_id, 'voice_group_id', voice_group_id)), '[]'::jsonb)
  into assignments from public.ensemble_memberships where organization_membership_id = member.id;
  perform public.update_member_ensemble_participation(member.id, member.role,
    assignments || jsonb_build_array(jsonb_build_object('ensemble_id', target_ensemble_id, 'voice_group_id', target_voice_group_id)),
    member.guest_can_view_sheet_music, member.guest_access_expires_at);
end;
$$;

ALTER FUNCTION public.add_member_initial_ensemble(target_membership_id uuid, target_ensemble_id uuid, target_voice_group_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.apply_ensemble_onboarding_membership_state(target_invitation_id uuid, target_auth_user_id uuid, target_transition text, target_display_name text DEFAULT NULL::text, target_account_setup_status text DEFAULT NULL::text) RETURNS TABLE(membership_id uuid, membership_status text, membership_account_setup_status text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  invitation public.choir_invitations%rowtype;
  target public.organization_memberships%rowtype;
  updated public.organization_memberships%rowtype;
  assignments jsonb;
  normalized_display_name text := nullif(pg_catalog.btrim(coalesce(target_display_name, '')), '');
begin
  select * into actor
  from private.control_plane_actor('membership_administration');

  if target_transition not in ('invited', 'activated', 'delivery_failed') then
    raise exception 'Onboarding membership transition is invalid' using errcode = '22023';
  end if;

  select candidate.* into invitation
  from public.choir_invitations as candidate
  where candidate.id = target_invitation_id
    and candidate.auth_user_id = target_auth_user_id
    and candidate.cancelled_at is null
  for update;
  if not found then
    raise exception 'No open admin invitation matches this onboarding target'
      using errcode = 'P0002';
  end if;

  select membership.* into target
  from public.organization_memberships as membership
  where membership.user_id = target_auth_user_id
  for update;
  if not found then
    raise exception 'membership_not_found' using errcode = 'P0002';
  end if;
  if target.role = 'owner' then
    raise exception 'Owner memberships are not onboarding targets' using errcode = '42501';
  end if;

  if target_transition = 'delivery_failed' then
    update public.organization_memberships as membership
    set account_setup_status = 'delivery_failed'
    where membership.id = target.id
    returning membership.* into updated;
  elsif target_transition = 'invited' then
    if invitation.onboarding_method <> 'admin_invite'
       or target.status not in ('pending', 'rejected') then
      raise exception 'membership_not_in_invitable_state' using errcode = '22023';
    end if;
    update public.organization_memberships as membership
    set display_name = normalized_display_name,

        onboarding_method = 'admin_invite',
        account_setup_status = 'invited',
        status = 'pending',
        rejected_at = null, rejected_by = null, reject_reason = null,
        deactivated_at = null, deactivated_by = null, deactivation_reason = null
    where membership.id = target.id
    returning membership.* into updated;
  else
    if invitation.onboarding_method <> 'admin_created'
       or target_account_setup_status not in ('ready', 'setup_required')
       or target.status in ('blocked', 'rejected') then
      raise exception 'membership_not_in_activatable_state' using errcode = '22023';
    end if;

    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'ensemble_id', intended.ensemble_id,
          'voice_group_id', intended.voice_group_id
        ) order by intended.ensemble_id
      ),
      '[]'::jsonb
    ) into assignments
    from public.choir_invitation_ensemble_assignments as intended
    where intended.invitation_id = invitation.id;

    update public.organization_memberships as membership
    set display_name = normalized_display_name,

        role = invitation.intended_role,
        status = 'active',
        onboarding_method = 'admin_created',
        account_setup_status = target_account_setup_status,
        guest_can_view_sheet_music = case when invitation.intended_role = 'guest'
          then invitation.guest_can_view_sheet_music else false end,
        guest_access_expires_at = case when invitation.intended_role = 'guest'
          then invitation.guest_access_expires_at else null end,
        approved_at = pg_catalog.now(), approved_by = actor.user_id,
        deactivated_at = null, deactivated_by = null, deactivation_reason = null,
        rejected_at = null, rejected_by = null, reject_reason = null
    where membership.id = target.id
    returning membership.* into updated;

    perform private.replace_organization_member_ensemble_assignments(updated.id, updated.role, assignments
    );

  end if;

  perform private.append_organization_audit_event(actor.user_id, actor.membership_id,
    'organization.membership_onboarding_' || target_transition,
    'organization_membership', updated.id,
    pg_catalog.jsonb_build_object(
      'role', updated.role,
      'account_setup_status', updated.account_setup_status
    )
  );

  membership_id := updated.id;
  membership_status := updated.status;
  membership_account_setup_status := updated.account_setup_status;
  return next;
end;
$$;

ALTER FUNCTION public.apply_ensemble_onboarding_membership_state(target_invitation_id uuid, target_auth_user_id uuid, target_transition text, target_display_name text, target_account_setup_status text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.approve_member_with_ensemble_assignments(target_membership_id uuid, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean DEFAULT false, target_guest_access_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone, target_display_name text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target public.organization_memberships%rowtype;
begin
  select * into actor
  from private.control_plane_actor(
    'membership_administration'
  );
  if target_role not in ('member', 'guest', 'admin') then
    raise exception 'Invalid member role' using errcode = '22023';
  end if;

  select membership.* into target
  from public.organization_memberships as membership
  where membership.id = target_membership_id
  for update;
  if not found then
    raise exception 'membership_not_found' using errcode = 'P0002';
  end if;
  if target.status <> 'pending'
     or target.role = 'owner'
     or target.onboarding_method <> 'self_signup' then
    raise exception 'Only a pending self-signup membership can be approved'
      using errcode = '22023';
  end if;

  update public.organization_memberships as membership
  set display_name = coalesce(
        nullif(pg_catalog.btrim(target_display_name), ''),
        membership.display_name
      ),
      role = target_role,
      status = 'active',
      guest_can_view_sheet_music = case when target_role = 'guest'
        then coalesce(target_guest_can_view_sheet_music, false) else false end,
      guest_access_expires_at = case when target_role = 'guest'
        then target_guest_access_expires_at else null end,
      approved_at = pg_catalog.now(),
      approved_by = actor.user_id,
      account_setup_status = 'ready',
      deactivated_at = null,
      deactivated_by = null,
      deactivation_reason = null,
      rejected_at = null,
      rejected_by = null,
      reject_reason = null
  where membership.id = target.id;

  perform private.replace_organization_member_ensemble_assignments(
    target.id,
    target_role,
    target_ensemble_assignments
  );

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'organization.membership_approved',
    'organization_membership',
    target.id,
    pg_catalog.jsonb_build_object('role', target_role)
  );
end;
$$;

ALTER FUNCTION public.approve_member_with_ensemble_assignments(target_membership_id uuid, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone, target_display_name text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.archive_ensemble(target_ensemble_id uuid) RETURNS TABLE(ensemble_id uuid, ensemble_status text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  actor_membership_id uuid;
  active_count bigint;
begin
  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'ensemble_management_not_authorized' using errcode = '42501';
  end if;

  perform 1 from public.choir as organization
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
    and organization.status = 'active'

  for update;
  if not found then
    raise exception 'ensemble_organization_inactive' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.ensembles as ensemble
    where ensemble.id = target_ensemble_id
      and ensemble.status = 'active'
  ) then
    raise exception 'ensemble_active_not_found' using errcode = 'P0002';
  end if;

  select pg_catalog.count(*) into active_count
  from public.ensembles as ensemble
  where ensemble.status = 'active';
  if active_count <= 1 then
    raise exception 'ensemble_last_active_archive_denied' using errcode = '23514';
  end if;

  select membership.id into actor_membership_id
  from public.organization_memberships as membership
  where membership.user_id = actor_user_id
    and membership.status = 'active'
    and membership.role in ('owner', 'admin');

  update public.ensembles as ensemble
  set status = 'archived'
  where ensemble.id = target_ensemble_id;

  perform private.append_organization_audit_event(
    actor_user_id,
    actor_membership_id,
    'ensemble.archived',
    'ensemble',
    target_ensemble_id,
    pg_catalog.jsonb_build_object('retained_domain_data', true)
  );

  return query select target_ensemble_id, 'archived'::text;
end;
$$;

ALTER FUNCTION public.archive_ensemble(target_ensemble_id uuid) OWNER TO phase6_5h1_ensemble_management_owner;

CREATE FUNCTION public.archive_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  association_id uuid;
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Piece removal requires an active Ensemble'
      using errcode = '23514';
  end if;

  update public.ensemble_pieces as association
  set status = 'archived'
  where association.ensemble_id = target_ensemble_id
    and association.piece_id = target_piece_id
    and association.status = 'active'
  returning association.id into association_id;

  if association_id is null then
    raise exception 'Active Ensemble Piece association was not found'
      using errcode = 'P0002';
  end if;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.piece_archived',
    'ensemble_piece',
    association_id,
    pg_catalog.jsonb_build_object(
      'ensemble_id', target_ensemble_id,
      'piece_id', target_piece_id
    )
  );
end;
$$;

ALTER FUNCTION public.archive_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.assign_organization_membership_to_ensemble(target_ensemble_id uuid, target_organization_membership_id uuid, target_voice_group_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target_membership public.organization_memberships%rowtype;
  created_id uuid;
begin
  select * into actor
  from private.control_plane_actor(
    'membership_administration'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Ensemble membership requires an active Ensemble'
      using errcode = '23514';
  end if;

  select membership.* into target_membership
  from public.organization_memberships as membership
  where membership.id = target_organization_membership_id
    and membership.status = 'active'
  for update;

  if not found then
    raise exception 'Active Organization membership was not found'
      using errcode = 'P0002';
  end if;

  if target_voice_group_id is not null and not exists (
    select 1
    from public.voice_groups as voice_group
    where voice_group.ensemble_id = target_ensemble_id
      and voice_group.id = target_voice_group_id
      and voice_group.is_active
  ) then
    raise exception 'Voice Group is not active in this Ensemble'
      using errcode = '23514';
  end if;

  insert into public.ensemble_memberships (
    organization_membership_id,
    ensemble_id,
    voice_group_id
  ) values (
    target_organization_membership_id,
    target_ensemble_id,
    target_voice_group_id
  )
  returning id into created_id;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.membership_assigned',
    'ensemble_membership',
    created_id,
    pg_catalog.jsonb_build_object(
      'ensemble_id', target_ensemble_id,
      'organization_membership_id', target_organization_membership_id,
      'voice_group_id', target_voice_group_id
    )
  );

  return created_id;
end;
$$;

ALTER FUNCTION public.assign_organization_membership_to_ensemble(target_ensemble_id uuid, target_organization_membership_id uuid, target_voice_group_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.associate_piece_with_ensemble(target_ensemble_id uuid, target_piece_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  association_id uuid;
  next_sort_order integer;
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Piece association requires an active Ensemble'
      using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.pieces as piece
    where piece.id = target_piece_id
  ) then
    raise exception 'Piece was not found in this Organization'
      using errcode = 'P0002';
  end if;

  select coalesce(max(association.sort_order), 0) + 10
  into next_sort_order
  from public.ensemble_pieces as association
  where association.ensemble_id = target_ensemble_id
    and association.status = 'active';

  insert into public.ensemble_pieces (
    ensemble_id,
    piece_id,
    status,
    sort_order
  ) values (
    target_ensemble_id,
    target_piece_id,
    'active',
    next_sort_order
  )
  on conflict (ensemble_id, piece_id)
  do update set
    status = 'active',
    sort_order = case
      when public.ensemble_pieces.status = 'active'
        then public.ensemble_pieces.sort_order
      else excluded.sort_order
    end
  returning id into association_id;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.piece_associated',
    'ensemble_piece',
    association_id,
    pg_catalog.jsonb_build_object(
      'ensemble_id', target_ensemble_id,
      'piece_id', target_piece_id
    )
  );

  return association_id;
end;
$$;

ALTER FUNCTION public.associate_piece_with_ensemble(target_ensemble_id uuid, target_piece_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.authorize_private_storage_read(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select (
    private.has_org_capability(
      'content_read'
    )
    or private.is_active_guest()
  )
  and exists (
    select 1
    from private.storage_object_bindings as binding
    join public.choir as organization
      on true
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.resource_kind = target_resource_kind
      and binding.resource_id = target_resource_id
      and binding.state = 'finalized'
      and organization.status = 'active'

      and private.storage_binding_reference_exists(
        target_bucket_id,
        target_object_name,
        target_resource_kind,
        target_resource_id
      )
  );
$$;

ALTER FUNCTION public.authorize_private_storage_read(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.begin_storage_object_cleanup(target_bucket_id text, target_object_name text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_id uuid := private.current_auth_user_id();
  authorization_timestamp timestamptz := pg_catalog.clock_timestamp();
  cleanup_identity jsonb;
begin
  if actor_id is null
     or not private.has_org_capability(
       'content_management'
     ) then
    raise exception using errcode = '42501', message = 'Storage cleanup authorization denied';
  end if;

  update private.storage_object_bindings as binding
  set cleanup_authorized_by = actor_id,
      cleanup_authorized_generation = binding.cleanup_generation,
      cleanup_authorized_at = authorization_timestamp,
      cleanup_authorization_expires_at = authorization_timestamp + interval '15 minutes',
      updated_at = pg_catalog.clock_timestamp()
  where binding.bucket_id = target_bucket_id
    and binding.object_name = target_object_name
    and binding.state = 'cleanup'
    and private.storage_binding_reference_count(
      binding.bucket_id,
      binding.object_name
    ) = 0
  returning pg_catalog.jsonb_build_object(
    'cleanupToken', binding.cleanup_token,
    'cleanupGeneration', binding.cleanup_generation
  ) into cleanup_identity;

  if cleanup_identity is null then
    select pg_catalog.jsonb_build_object(
      'cleanupToken', binding.cleanup_token,
      'cleanupGeneration', binding.cleanup_generation
    )
    into cleanup_identity
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.state in ('released', 'retired')
      and private.storage_binding_reference_count(
        binding.bucket_id,
        binding.object_name
      ) = 0;
  end if;

  if cleanup_identity is null then
    raise exception using errcode = '42501', message = 'Storage binding is not eligible for cleanup';
  end if;
  return cleanup_identity;
end;
$$;

ALTER FUNCTION public.begin_storage_object_cleanup(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.begin_storage_object_upload_cleanup(target_bucket_id text, target_object_name text, target_reservation_token uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_id uuid := private.current_auth_user_id();
  binding private.storage_object_bindings%rowtype;
  authorization_timestamp timestamptz := pg_catalog.clock_timestamp();
begin
  if actor_id is null or not private.has_org_capability('content_management'
  ) then
    raise exception 'Storage cleanup denied' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('00000000-0000-0000-0000-000000000001'::uuid::text, 0)
  );
  select candidate.* into binding
  from private.storage_object_bindings as candidate
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name
    and candidate.reservation_token = target_reservation_token
    and candidate.reserved_by = actor_id
  for update;
  if not found then
    raise exception 'invalid_upload_reservation' using errcode = '42501';
  end if;
  if binding.state in ('released', 'expired', 'retired') then
    return true;
  end if;
  if binding.state not in ('reserved', 'ready', 'claimed', 'cleanup')
     or (binding.resource_id is not null and
       private.storage_binding_reference_exists(
         binding.bucket_id, binding.object_name,
         binding.resource_kind, binding.resource_id
       )) then
    raise exception 'upload_reservation_no_longer_active'
      using errcode = '42501';
  end if;

  update private.storage_object_bindings as candidate
  set state = 'cleanup',
      cleanup_token = coalesce(candidate.cleanup_token,
        extensions.gen_random_uuid()),
      cleanup_generation = case when candidate.state = 'cleanup'
        then candidate.cleanup_generation
        else candidate.cleanup_generation + 1 end,
      cleanup_requested_at = coalesce(candidate.cleanup_requested_at,
        authorization_timestamp),
      cleanup_authorized_by = actor_id,
      cleanup_authorized_generation = case when candidate.state = 'cleanup'
        then candidate.cleanup_generation
        else candidate.cleanup_generation + 1 end,
      cleanup_authorized_at = authorization_timestamp,
      cleanup_authorization_expires_at =
        authorization_timestamp + interval '15 minutes',
      updated_at = pg_catalog.clock_timestamp()
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name;
  return true;
end;
$$;

ALTER FUNCTION public.begin_storage_object_upload_cleanup(target_bucket_id text, target_object_name text, target_reservation_token uuid) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.cancel_member_invitation(target_invitation_id uuid, target_failed_record boolean DEFAULT false) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  invitation public.choir_invitations%rowtype;
  membership public.organization_memberships%rowtype;
  withdrew_membership boolean := false;
  removed_membership boolean := false;
begin
  select * into actor
  from private.control_plane_actor(
    'membership_administration'
  );

  select selected_invitation.* into invitation
  from public.choir_invitations as selected_invitation
  where selected_invitation.id = target_invitation_id
    and selected_invitation.accepted_at is null
    and selected_invitation.cancelled_at is null
  for update;

  if not found then
    raise exception 'Invitation was not found' using errcode = 'P0002';
  end if;

  perform 1
  from public.organization_memberships as actor_membership
  where actor_membership.id = actor.membership_id
    and actor_membership.user_id = actor.user_id
    and actor_membership.status = 'active'
    and actor_membership.role in ('owner', 'admin')
  for update;

  if not found then
    raise exception 'The invitation actor is no longer authorized'
      using errcode = '42501';
  end if;

  if not coalesce(target_failed_record, false)
     and invitation.onboarding_method <> 'admin_invite' then
    raise exception 'Only an administrator invitation can be cancelled'
      using errcode = '23514';
  end if;

  if invitation.auth_user_id is not null then
    select target_membership.* into membership
    from public.organization_memberships as target_membership
    where target_membership.user_id = invitation.auth_user_id
    for update;

    if found
       and membership.email_normalized is distinct from invitation.email_normalized then
      raise exception 'Invitation membership identity does not match'
        using errcode = '23514';
    end if;

    if found
       and membership.status = 'pending'
       and membership.role <> 'owner'
       and membership.onboarding_method in ('admin_invite', 'admin_created') then
      perform private.append_organization_audit_event(
        actor.user_id,
        actor.membership_id,
        'organization.membership_removed',
        'organization_membership',
        membership.id,
        pg_catalog.jsonb_build_object(
          'previous_status', membership.status,
          'previous_role', membership.role,
          'previous_account_setup_status', membership.account_setup_status,
          'onboarding_method', membership.onboarding_method,
          'voice_group_assigned', (
            select exists (
              select 1
              from public.ensemble_memberships as association
              where association.organization_membership_id = membership.id
                and association.voice_group_id is not null
            )
          ),
          'invitations_cancelled', 1,
          'membership_row_deleted', true,
          'removed_by_invitation_withdrawal', true
        )
      );

      perform private.anonymize_organization_member_attendance(
        membership.id,
        membership.user_id
      );

      perform private.delete_organization_member_activity(
        membership.user_id
      );

      delete from public.organization_memberships as target_membership
      where target_membership.id = membership.id;

      removed_membership := true;
    elsif found and membership.status = 'pending' then
      perform public.update_member_status(
        membership.id,
        'withdraw',
        null
      );
      withdrew_membership := true;
    end if;
  end if;

  update public.choir_invitations
  set cancelled_at = pg_catalog.now()
  where id = target_invitation_id
    and accepted_at is null
    and cancelled_at is null;

  if not found then
    raise exception 'Invitation state changed during cancellation'
      using errcode = '40001';
  end if;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'organization.invitation_cancelled',
    'choir_invitation',
    invitation.id,
    pg_catalog.jsonb_build_object(
      'failed_record', coalesce(target_failed_record, false),
      'membership_withdrawn', withdrew_membership
    )
  );

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'organization.invitation_withdrawn',
    'choir_invitation',
    invitation.id,
    pg_catalog.jsonb_build_object(
      'failed_record', coalesce(target_failed_record, false),
      'membership_withdrawn', withdrew_membership,
      'membership_row_deleted', removed_membership,
      'auth_identity_evaluation_enqueued', invitation.auth_user_id is not null
    )
  );

  perform private.enqueue_auth_identity_evaluation(invitation.auth_user_id);
end;
$$;

ALTER FUNCTION public.cancel_member_invitation(target_invitation_id uuid, target_failed_record boolean) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.claim_auth_identity_deletion_batch(batch_limit integer DEFAULT 10) RETURNS TABLE(claimed_user_id uuid, claimed_claim_token uuid, claimed_attempt_count integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return query
  select
    claimed.claimed_user_id,
    claimed.claimed_claim_token,
    claimed.claimed_attempt_count
  from private.claim_auth_identity_deletion_batch(batch_limit) as claimed;
end;
$$;

ALTER FUNCTION public.claim_auth_identity_deletion_batch(batch_limit integer) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION public.claim_auth_identity_deletion_batch(batch_limit integer) IS 'Service-only claim of a bounded batch of pending identity deletion jobs.';

CREATE FUNCTION public.complete_account_setup_state(target_membership_id uuid, target_display_name text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_user_id uuid := private.current_auth_user_id();
  selected_membership public.organization_memberships%rowtype;
  normalized_display_name text := nullif(pg_catalog.btrim(target_display_name), '');
begin
  if requester_user_id is null
     or target_membership_id is null then
    raise exception 'The account setup state is not available'
      using errcode = '42501';
  end if;

  if normalized_display_name is not null
     and char_length(normalized_display_name) > 120 then
    raise exception 'The display name is too long'
      using errcode = '22001';
  end if;

  select membership.*
  into selected_membership
  from public.organization_memberships as membership
  join public.choir as organization
    on true
  where membership.id = target_membership_id
    and membership.user_id = requester_user_id
    and membership.status = 'active'
    and private.membership_guest_access_is_current(
      membership.role,
      membership.guest_access_expires_at
    )
    and membership.account_setup_status in (
      'setup_required', 'delivery_failed', 'ready'
    )
    and organization.status = 'active'

  for update of membership;

  if not found then
    raise exception 'The account setup state is not available'
      using errcode = '42501';
  end if;

  if not public.current_user_has_password() then
    raise exception 'A password is required' using errcode = '23514';
  end if;

  if coalesce(normalized_display_name, selected_membership.display_name) is null then
    raise exception 'A display name is required'
      using errcode = '23514';
  end if;

  update public.organization_memberships as membership
  set account_setup_status = 'ready',
      display_name = coalesce(normalized_display_name, membership.display_name)
  where membership.id = target_membership_id
    and membership.user_id = requester_user_id
    and membership.account_setup_status in (
      'setup_required', 'delivery_failed', 'ready'
    );

  return found;
end;
$$;

ALTER FUNCTION public.complete_account_setup_state(target_membership_id uuid, target_display_name text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.complete_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  perform private.complete_practice_assignment(
    target_ensemble_id,
    target_assignment_id
  );
end;
$$;

ALTER FUNCTION public.complete_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) OWNER TO postgres;

CREATE FUNCTION public.complete_recovered_account_setup_state() RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_user_id uuid := private.current_auth_user_id();
  updated_count bigint;
begin
  if requester_user_id is null then
    raise exception 'The recovered account setup state is not available'
      using errcode = '42501';
  end if;

  if not public.current_user_has_password() then
    raise exception 'A password is required' using errcode = '23514';
  end if;

  with updated_memberships as (
    update public.organization_memberships as membership
    set account_setup_status = 'ready'
    from public.choir as organization
    where membership.user_id = requester_user_id
      and membership.status = 'active'
      and private.membership_guest_access_is_current(
        membership.role,
        membership.guest_access_expires_at
      )
      and membership.account_setup_status in (
        'setup_required', 'delivery_failed'
      )
      and organization.status = 'active'

      and nullif(pg_catalog.btrim(membership.display_name), '') is not null
    returning membership.id
  )
  select count(*)::bigint
  into updated_count
  from updated_memberships;

  return updated_count;
end;
$$;

ALTER FUNCTION public.complete_recovered_account_setup_state() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.create_ensemble(target_ensemble_id uuid, target_name text, target_short_name text DEFAULT NULL::text) RETURNS TABLE(ensemble_id uuid, ensemble_name text, ensemble_short_name text, ensemble_status text, ensemble_sort_order integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  actor_membership_id uuid;
  normalized_name text := pg_catalog.btrim(target_name);
  normalized_short_name text := nullif(pg_catalog.btrim(target_short_name), '');
  next_sort_order integer;
begin
  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'ensemble_management_not_authorized' using errcode = '42501';
  end if;

  if target_ensemble_id is null
     or pg_catalog.get_byte(pg_catalog.uuid_send(target_ensemble_id), 6) >> 4 <> 4 then
    raise exception 'ensemble_id_invalid' using errcode = '22023';
  end if;

  if normalized_name is null
     or pg_catalog.char_length(normalized_name) not between 1 and 120
     or normalized_name ~ '[[:cntrl:]]' then
    raise exception 'ensemble_name_invalid' using errcode = '22023';
  end if;

  if normalized_short_name is not null
     and (
       pg_catalog.char_length(normalized_short_name) > 60
       or normalized_short_name ~ '[[:cntrl:]]'
     ) then
    raise exception 'ensemble_short_name_invalid' using errcode = '22023';
  end if;

  -- Serialize create/archive/reactivate for this Organization. This makes the
  -- last-active guard deterministic even under concurrent lifecycle requests.
  perform 1
  from public.choir as organization
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
    and organization.status = 'active'

  for update;
  if not found then
    raise exception 'ensemble_organization_inactive' using errcode = '42501';
  end if;

  select membership.id
  into actor_membership_id
  from public.organization_memberships as membership
  where membership.user_id = actor_user_id
    and membership.status = 'active'
    and membership.role in ('owner', 'admin');
  if actor_membership_id is null then
    raise exception 'ensemble_management_not_authorized' using errcode = '42501';
  end if;

  select coalesce(pg_catalog.max(ensemble.sort_order), 0) + 10
  into next_sort_order
  from public.ensembles as ensemble
  where ensemble.status = 'active';

  insert into public.ensembles (
    id, name, short_name, status, sort_order
  ) values (
    target_ensemble_id,
    normalized_name,
    normalized_short_name,
    'active',
    next_sort_order
  );

  perform private.append_organization_audit_event(
    actor_user_id,
    actor_membership_id,
    'ensemble.created',
    'ensemble',
    target_ensemble_id,
    pg_catalog.jsonb_build_object(
      'name', normalized_name,
      'short_name', normalized_short_name,
      'status', 'active'
    )
  );

  return query
  select ensemble.id, ensemble.name,
    ensemble.short_name, ensemble.status, ensemble.sort_order
  from public.ensembles as ensemble
  where ensemble.id = target_ensemble_id;
exception
  when unique_violation then
    raise exception 'ensemble_create_conflict' using errcode = '40001';
end;
$$;

ALTER FUNCTION public.create_ensemble(target_ensemble_id uuid, target_name text, target_short_name text) OWNER TO phase6_5h1_ensemble_management_owner;

CREATE TABLE public.choir_invitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email_normalized text NOT NULL,
    display_name text,
    intended_role text NOT NULL,
    intended_status text DEFAULT 'active'::text NOT NULL,
    guest_can_view_sheet_music boolean DEFAULT false NOT NULL,
    guest_access_expires_at timestamp with time zone,
    onboarding_method text NOT NULL,
    delivery_kind text,
    delivery_status text DEFAULT 'preparing'::text NOT NULL,
    delivery_error text,
    requires_password_setup boolean DEFAULT true NOT NULL,
    auth_user_id uuid,
    invited_by uuid,
    invited_at timestamp with time zone DEFAULT now() NOT NULL,
    last_sent_at timestamp with time zone,
    expires_at timestamp with time zone,
    accepted_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    retry_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    pii_redacted_at timestamp with time zone,
    CONSTRAINT choir_invitations_delivery_kind_check CHECK (((delivery_kind IS NULL) OR (delivery_kind = ANY (ARRAY['invite'::text, 'magiclink'::text, 'recovery'::text])))),
    CONSTRAINT choir_invitations_delivery_status_check CHECK ((delivery_status = ANY (ARRAY['preparing'::text, 'sent'::text, 'failed'::text]))),
    CONSTRAINT choir_invitations_email_check CHECK (((email_normalized = lower(btrim(email_normalized))) AND (email_normalized ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'::text))),
    CONSTRAINT choir_invitations_method_check CHECK ((onboarding_method = ANY (ARRAY['admin_invite'::text, 'admin_created'::text]))),
    CONSTRAINT choir_invitations_retry_count_check CHECK ((retry_count >= 0)),
    CONSTRAINT choir_invitations_role_check CHECK ((intended_role = ANY (ARRAY['member'::text, 'guest'::text, 'admin'::text]))),
    CONSTRAINT choir_invitations_status_check CHECK ((intended_status = 'active'::text))
);

ALTER TABLE public.choir_invitations OWNER TO postgres;

COMMENT ON COLUMN public.choir_invitations.invited_by IS 'Auth identity that sent this invitation. Set null when that identity is deleted; the invitation itself, its organization, timestamps, and delivery outcome are retained.';

COMMENT ON COLUMN public.choir_invitations.pii_redacted_at IS 'When recipient PII on this cancelled invitation was redacted. Null means the raw address is still stored.';

CREATE FUNCTION public.create_ensemble_aware_organization_invitation(target_invitation_id uuid, target_email_normalized text, target_display_name text, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_expires_at timestamp with time zone) RETURNS SETOF public.choir_invitations
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  actor record;
  invitation public.choir_invitations%rowtype;
  assignment record;
  normalized_email text := pg_catalog.lower(pg_catalog.btrim(target_email_normalized));
begin
  if target_invitation_id is null then
    raise exception 'Invitation identifier is invalid' using errcode = '22023';
  end if;

  select * into actor
  from private.control_plane_actor(
    'membership_administration'
  );

  perform 1
  from public.organization_memberships as membership
  where membership.id = actor.membership_id
    and membership.user_id = actor.user_id
    and membership.status = 'active'
    and membership.role in ('owner', 'admin')
  for update;
  if not found then
    raise exception 'The invitation actor is no longer authorized'
      using errcode = '42501';
  end if;

  if target_email_normalized is null
     or target_email_normalized <> normalized_email
     or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Invitation email is invalid' using errcode = '22023';
  end if;
  if target_display_name is null
     or pg_catalog.btrim(target_display_name) = ''
     or pg_catalog.char_length(pg_catalog.btrim(target_display_name)) > 120 then
    raise exception 'Invitation display name is invalid' using errcode = '22023';
  end if;
  if target_role not in ('member', 'guest', 'admin') then
    raise exception 'Invitation role is invalid' using errcode = '22023';
  end if;
  if target_onboarding_method not in ('admin_invite', 'admin_created') then
    raise exception 'Invitation onboarding method is invalid' using errcode = '22023';
  end if;
  if target_expires_at is null or target_expires_at <= pg_catalog.now() then
    raise exception 'Invitation expiry is invalid' using errcode = '22023';
  end if;
  if target_role <> 'guest'
     and (coalesce(target_guest_can_view_sheet_music, false)
       or target_guest_access_expires_at is not null) then
    raise exception 'Guest access is invalid for this role' using errcode = '22023';
  end if;
  if target_role = 'guest'
     and target_guest_access_expires_at is not null
     and target_guest_access_expires_at <= pg_catalog.now() then
    raise exception 'Guest access expiry is invalid' using errcode = '22023';
  end if;

  -- Resolve before inserting so invalid payloads leave no intent.
  perform 1
  from private.resolve_onboarding_ensemble_assignments(
    target_role,
    target_ensemble_assignments
  );

  if exists (
    select 1
    from public.organization_memberships as membership
    where membership.email_normalized = normalized_email
      and membership.status <> 'rejected'
  ) then
    raise exception 'duplicate key: an organization membership already exists for this email'
      using errcode = '23505';
  end if;

  if (
    select count(*)
    from public.choir_invitations as recent_invitation
    where recent_invitation.invited_by = actor.user_id
      and recent_invitation.created_at >= pg_catalog.now() - interval '15 minutes'
  ) >= 10 then
    raise exception 'Invitation rate limit exceeded' using errcode = 'P0001';
  end if;

  insert into public.choir_invitations (
    id, email_normalized, display_name, intended_role,
    guest_can_view_sheet_music, guest_access_expires_at,
    onboarding_method, requires_password_setup, invited_by, expires_at
  ) values (
    target_invitation_id, normalized_email,
    pg_catalog.btrim(target_display_name), target_role,
    case when target_role = 'guest'
      then coalesce(target_guest_can_view_sheet_music, false) else false end,
    case when target_role = 'guest'
      then target_guest_access_expires_at else null end,
    target_onboarding_method, true, actor.user_id, target_expires_at
  ) returning * into invitation;

  for assignment in
    select *
    from private.resolve_onboarding_ensemble_assignments(
      target_role,
      target_ensemble_assignments
    )
  loop
    insert into public.choir_invitation_ensemble_assignments (
      invitation_id, ensemble_id, voice_group_id
    ) values (
      invitation.id,
      assignment.ensemble_id, assignment.voice_group_id
    );
  end loop;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'organization.invitation_created',
    'choir_invitation',
    invitation.id,
    pg_catalog.jsonb_build_object(
      'onboarding_method', invitation.onboarding_method,
      'ensemble_assignment_count', (
        select count(*)
        from public.choir_invitation_ensemble_assignments as intended
        where intended.invitation_id = invitation.id
      )
    )
  );

  return next invitation;
end;
$_$;

ALTER FUNCTION public.create_ensemble_aware_organization_invitation(target_invitation_id uuid, target_email_normalized text, target_display_name text, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_expires_at timestamp with time zone) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.create_ensemble_voice_group(target_ensemble_id uuid, target_name text, target_short_name text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  normalized_name text := pg_catalog.btrim(coalesce(target_name, ''));
  normalized_short_name text := nullif(
    pg_catalog.btrim(coalesce(target_short_name, '')),
    ''
  );
  next_sort_order integer;
  created_id uuid;
begin
  select * into actor
  from private.control_plane_actor(
    'voice_groups_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Voice groups require an active Ensemble in the organization'
      using errcode = '23514';
  end if;

  if pg_catalog.char_length(normalized_name) not between 1 and 80
     or pg_catalog.lower(normalized_name) = 'all'
     or normalized_name ~ '[[:cntrl:]]'
     or (
       normalized_short_name is not null
       and (
         pg_catalog.char_length(normalized_short_name) not between 1 and 20
         or normalized_short_name ~ '[[:cntrl:]]'
       )
     ) then
    raise exception 'Voice group metadata is invalid' using errcode = '23514';
  end if;

  select coalesce(max(voice_group.sort_order), -1) + 1
  into next_sort_order
  from public.voice_groups as voice_group
  where voice_group.ensemble_id = target_ensemble_id;

  insert into public.voice_groups (
    ensemble_id,
    name,
    short_name,
    sort_order,
    is_active
  ) values (
    target_ensemble_id,
    normalized_name,
    normalized_short_name,
    next_sort_order,
    true
  )
  returning id into created_id;

  return created_id;
end;
$$;

ALTER FUNCTION public.create_ensemble_voice_group(target_ensemble_id uuid, target_name text, target_short_name text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.create_piece_with_ensembles(target_title text, target_slug text, target_composer text, target_arranger text, target_category text, target_status text, target_practice_note text, target_is_visible boolean, target_project_ids uuid[], target_ensemble_ids uuid[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target_piece_id uuid;
  target_ensemble_id uuid;
  normalized_project_ids uuid[] := coalesce(
    target_project_ids,
    array[]::uuid[]
  );
  normalized_ensemble_ids uuid[] := coalesce(
    target_ensemble_ids,
    array[]::uuid[]
  );
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if nullif(pg_catalog.btrim(target_title), '') is null
     or nullif(pg_catalog.btrim(target_slug), '') is null then
    raise exception 'Piece title and slug are required'
      using errcode = '23514';
  end if;

  if pg_catalog.cardinality(normalized_project_ids) <> (
       select count(distinct input.id)
       from pg_catalog.unnest(normalized_project_ids) as input(id)
     )
     or exists (
       select input.id
       from pg_catalog.unnest(normalized_project_ids) as input(id)
       left join public.projects as project
         on project.id = input.id
       where project.id is null
     ) then
    raise exception 'Piece Projects must be unique and in the same Organization'
      using errcode = '23514';
  end if;

  if pg_catalog.cardinality(normalized_ensemble_ids) <> (
       select count(distinct input.id)
       from pg_catalog.unnest(normalized_ensemble_ids) as input(id)
     )
     or exists (
       select input.id
       from pg_catalog.unnest(normalized_ensemble_ids) as input(id)
       left join public.ensembles as ensemble
         on ensemble.id = input.id
        and ensemble.status = 'active'
       where ensemble.id is null
     ) then
    raise exception 'Piece Ensembles must be unique, active, and in the same Organization'
      using errcode = '23514';
  end if;

  insert into public.pieces (
    title,
    slug,
    composer,
    arranger,
    category,
    status,
    practice_note,
    is_visible
  ) values (
    pg_catalog.btrim(target_title),
    pg_catalog.btrim(target_slug),
    nullif(pg_catalog.btrim(target_composer), ''),
    nullif(pg_catalog.btrim(target_arranger), ''),
    target_category,
    target_status,
    nullif(pg_catalog.btrim(target_practice_note), ''),
    target_is_visible
  )
  returning id into target_piece_id;

  insert into public.project_pieces (
    project_id,
    piece_id,
    sort_order
  )
  select
    input.id,
    target_piece_id,
    input.ordinality::integer * 10
  from pg_catalog.unnest(normalized_project_ids)
    with ordinality as input(id, ordinality);

  foreach target_ensemble_id in array normalized_ensemble_ids loop
    perform public.associate_piece_with_ensemble(
      target_ensemble_id,
      target_piece_id
    );
  end loop;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'piece.created_with_ensembles',
    'piece',
    target_piece_id,
    pg_catalog.jsonb_build_object(
      'ensemble_ids', to_jsonb(normalized_ensemble_ids),
      'project_ids', to_jsonb(normalized_project_ids)
    )
  );

  return target_piece_id;
end;
$$;

ALTER FUNCTION public.create_piece_with_ensembles(target_title text, target_slug text, target_composer text, target_arranger text, target_category text, target_status text, target_practice_note text, target_is_visible boolean, target_project_ids uuid[], target_ensemble_ids uuid[]) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.create_rehearsal_batch_with_audience(target_ensemble_id uuid, target_starts_at timestamp with time zone[], target_ends_at timestamp with time zone[], target_type text, target_location text, target_planned_notes text, target_audience_scope text, target_voice_group_ids uuid[]) RETURNS uuid[]
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  saved_ids uuid[] := array[]::uuid[];
begin
  if not private.can_manage_active_rehearsal_ensemble(
    target_ensemble_id
  ) then
    raise exception 'Active exact-Ensemble content management is required'
      using errcode = '42501';
  end if;

  if target_starts_at is null
    or pg_catalog.cardinality(target_starts_at) = 0
    or target_ends_at is null
    or pg_catalog.cardinality(target_starts_at) <> pg_catalog.cardinality(target_ends_at)
  then
    raise exception 'Batch rehearsal dates are invalid' using errcode = '23514';
  end if;

  for item_index in
    pg_catalog.array_lower(target_starts_at, 1)..pg_catalog.array_upper(target_starts_at, 1)
  loop
    saved_ids := pg_catalog.array_append(
      saved_ids,
      public.save_rehearsal_with_audience(
        target_ensemble_id,
        null,
        target_starts_at[item_index],
        target_ends_at[item_index],
        target_type,
        target_location,
        target_planned_notes,
        false,
        target_audience_scope,
        target_voice_group_ids
      )
    );
  end loop;

  return saved_ids;
end;
$$;

ALTER FUNCTION public.create_rehearsal_batch_with_audience(target_ensemble_id uuid, target_starts_at timestamp with time zone[], target_ends_at timestamp with time zone[], target_type text, target_location text, target_planned_notes text, target_audience_scope text, target_voice_group_ids uuid[]) OWNER TO phase3_authorization_owner;

CREATE FUNCTION public.current_account_deletion_state() RETURNS TABLE(deletion_pending boolean, status text, requested_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  request record;
begin
  if actor_user_id is null then
    return query select false, null::text, null::timestamptz;
    return;
  end if;

  select pending.status, pending.requested_at into request
  from private.account_deletion_requests as pending
  where pending.user_id = actor_user_id;

  if not found then
    return query select false, null::text, null::timestamptz;
    return;
  end if;

  return query select true, request.status, request.requested_at;
end;
$$;

ALTER FUNCTION public.current_account_deletion_state() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION public.current_account_deletion_state() IS 'Whether the calling account has a pending self-service deletion request. Takes no argument, so it can only ever answer for the caller, and returns nothing about the global deletion pipeline.';

CREATE FUNCTION public.current_user_has_password() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select private.account_has_chosen_password((select auth.uid()));
$$;

ALTER FUNCTION public.current_user_has_password() OWNER TO postgres;

CREATE FUNCTION public.delete_calendar_retention_items() RETURNS TABLE(deleted_rehearsals bigint, deleted_calendar_events bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  policy public.calendar_retention_policy%rowtype;
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  select retention_policy.*
  into policy
  from public.calendar_retention_policy as retention_policy

  for update;

  if not found or policy.admin_delete_before is null then
    raise exception 'The calendar retention policy is not available'
      using errcode = 'P0002';
  end if;

  delete from public.rehearsals as rehearsal
  where rehearsal.member_hidden_at is not null
    and (
      rehearsal.ends_at < (policy.admin_delete_before::timestamp at time zone 'UTC')
      or (
        rehearsal.ends_at is null
        and rehearsal.starts_at < (policy.admin_delete_before::timestamp at time zone 'UTC')
      )
    );
  get diagnostics deleted_rehearsals = row_count;

  delete from public.calendar_events as event
  where event.member_hidden_at is not null
    and (
      event.ends_at < (policy.admin_delete_before::timestamp at time zone 'UTC')
      or (
        event.ends_at is null
        and event.starts_at < (policy.admin_delete_before::timestamp at time zone 'UTC')
      )
    );
  get diagnostics deleted_calendar_events = row_count;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'calendar_retention.items_deleted',
    'calendar_retention_policy',
    null,
    pg_catalog.jsonb_build_object(
      'admin_delete_before', policy.admin_delete_before,
      'deleted_rehearsals', deleted_rehearsals,
      'deleted_calendar_events', deleted_calendar_events
    )
  );

  return next;
end;
$$;

ALTER FUNCTION public.delete_calendar_retention_items() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.delete_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  reference_counts jsonb;
begin
  select * into actor
  from private.control_plane_actor(
    'voice_groups_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'voice_group_ensemble_inactive' using errcode = '23514';
  end if;

  if not exists (
    select 1
    from public.voice_groups as voice_group
    where voice_group.ensemble_id = target_ensemble_id
      and voice_group.id = target_voice_group_id
  ) then
    raise exception 'voice_group_not_found' using errcode = 'P0002';
  end if;

  select pg_catalog.jsonb_build_object(
    'ensemble_memberships', (
      select count(*) from public.ensemble_memberships as reference
      where reference.ensemble_id = target_ensemble_id
        and reference.voice_group_id = target_voice_group_id
    ),
    'rehearsal_audiences', (
      select count(*) from public.rehearsal_voice_groups as reference
      where reference.ensemble_id = target_ensemble_id
        and reference.voice_group_id = target_voice_group_id
    ),
    'piece_file_audiences', (
      select count(*) from public.ensemble_piece_file_voice_groups as reference
      where reference.ensemble_id = target_ensemble_id
        and reference.voice_group_id = target_voice_group_id
    ),
    'practice_assignment_audiences', (
      select count(*) from public.practice_assignment_voice_groups as reference
      where reference.ensemble_id = target_ensemble_id
        and reference.voice_group_id = target_voice_group_id
    ),
    'invitation_assignments', (
      select count(*) from public.choir_invitation_ensemble_assignments as reference
      where reference.ensemble_id = target_ensemble_id
        and reference.voice_group_id = target_voice_group_id
    )
  ) into reference_counts;

  if exists (
    select 1
    from pg_catalog.jsonb_each_text(reference_counts) as reference(kind, count)
    where reference.count::bigint > 0
  ) then
    raise exception 'voice_group_referenced'
      using errcode = '23503', detail = reference_counts::text;
  end if;

  delete from public.voice_groups as voice_group
  where voice_group.ensemble_id = target_ensemble_id
    and voice_group.id = target_voice_group_id;

  if not found then
    raise exception 'voice_group_not_found' using errcode = 'P0002';
  end if;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.voice_group_deleted',
    'voice_group',
    target_voice_group_id,
    pg_catalog.jsonb_build_object('ensemble_id', target_ensemble_id)
  );
end;
$$;

ALTER FUNCTION public.delete_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.enqueue_orphaned_auth_identity(target_user_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return private.enqueue_orphaned_auth_identity(target_user_id);
end;
$$;

ALTER FUNCTION public.enqueue_orphaned_auth_identity(target_user_id uuid) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION public.enqueue_orphaned_auth_identity(target_user_id uuid) IS 'Service-only submission of an orphaned Auth identity for evaluation after failed onboarding.';

CREATE FUNCTION public.ensure_ensemble_onboarding_membership(target_invitation_id uuid, target_auth_user_id uuid, target_email_normalized text, target_display_name text, target_onboarding_method text, target_allow_existing boolean DEFAULT false) RETURNS TABLE(membership_id uuid, membership_status text, membership_account_setup_status text, already_existed boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  existing public.organization_memberships%rowtype;
  created public.organization_memberships%rowtype;
  normalized_email text := pg_catalog.lower(pg_catalog.btrim(target_email_normalized));
  normalized_display_name text := nullif(pg_catalog.btrim(coalesce(target_display_name, '')), '');
begin
  select * into actor
  from private.control_plane_actor('membership_administration');

  perform candidate.id
  from public.choir_invitations as candidate
  where candidate.id = target_invitation_id
    and candidate.email_normalized = normalized_email
    -- Only the server's validated Auth lookup may bind this global identity.
    -- An administrator can call this RPC directly with arbitrary UUIDs.
    and candidate.auth_user_id = target_auth_user_id
    and candidate.onboarding_method = target_onboarding_method
    and candidate.cancelled_at is null
  for update;
  if not found then
    raise exception 'No open admin invitation matches this onboarding target'
      using errcode = 'P0002';
  end if;
  if target_auth_user_id is null then
    raise exception 'Onboarding auth identity is invalid' using errcode = '22023';
  end if;
  if normalized_display_name is not null
     and pg_catalog.char_length(normalized_display_name) > 120 then
    raise exception 'Onboarding display name is invalid' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.organization_memberships as conflicting
    where conflicting.email_normalized = normalized_email
      and conflicting.user_id <> target_auth_user_id
  ) then
    raise exception 'membership_exists_for_other_identity' using errcode = '23505';
  end if;

  select membership.* into existing
  from public.organization_memberships as membership
  where membership.user_id = target_auth_user_id
  for update;
  if found then
    if existing.email_normalized is distinct from normalized_email then
      raise exception 'membership_identity_mismatch' using errcode = '22023';
    end if;
    if not coalesce(target_allow_existing, false) then
      raise exception 'membership_exists_by_auth' using errcode = '23505';
    end if;
    membership_id := existing.id;
    membership_status := existing.status;
    membership_account_setup_status := existing.account_setup_status;
    already_existed := true;
    return next;
    return;
  end if;

  insert into public.organization_memberships (
    id, user_id, email_normalized, display_name,
    role, status, onboarding_method, account_setup_status,
    guest_can_view_sheet_music, guest_access_expires_at
  ) values (
    pg_catalog.gen_random_uuid(), target_auth_user_id,
    normalized_email, normalized_display_name, 'member', 'pending',
    target_onboarding_method, 'invited', false, null
  )
  on conflict (user_id) do nothing
  returning * into created;

  if created.id is null then
    select membership.* into created
    from public.organization_memberships as membership
    where membership.user_id = target_auth_user_id;
    already_existed := true;
  else
    already_existed := false;
    perform private.append_organization_audit_event(actor.user_id, actor.membership_id,
      'organization.membership_onboarding_created',
      'organization_membership', created.id,
      pg_catalog.jsonb_build_object(
        'onboarding_method', target_onboarding_method,
        'role', created.role,
        'status', created.status
      )
    );
  end if;

  membership_id := created.id;
  membership_status := created.status;
  membership_account_setup_status := created.account_setup_status;
  return next;
end;
$$;

ALTER FUNCTION public.ensure_ensemble_onboarding_membership(target_invitation_id uuid, target_auth_user_id uuid, target_email_normalized text, target_display_name text, target_onboarding_method text, target_allow_existing boolean) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.expire_storage_object_upload(target_bucket_id text, target_object_name text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  expired_count integer;
begin
  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception using errcode = '42501', message = 'Storage expiry cleanup denied';
  end if;

  update private.storage_object_bindings as binding
  set state = case
        when exists (
          select 1 from storage.objects
          where bucket_id = target_bucket_id and name = target_object_name
        ) then 'cleanup'
        when binding.resource_id is null then 'expired'
        else 'retired'
      end,
      resource_id = binding.resource_id,
      cleanup_token = case
        when exists (
          select 1 from storage.objects
          where bucket_id = target_bucket_id and name = target_object_name
        ) then coalesce(binding.cleanup_token, extensions.gen_random_uuid())
        else null
      end,
      cleanup_generation = case
        when exists (
          select 1 from storage.objects
          where bucket_id = target_bucket_id and name = target_object_name
        ) then case
          when binding.state = 'cleanup' then binding.cleanup_generation
          else binding.cleanup_generation + 1
        end
        else 0
      end,
      cleanup_requested_at = case
        when exists (
          select 1 from storage.objects
          where bucket_id = target_bucket_id and name = target_object_name
        ) then coalesce(binding.cleanup_requested_at, pg_catalog.clock_timestamp())
        else null
      end,
      cleanup_authorized_by = null,
      cleanup_authorized_generation = null,
      cleanup_authorized_at = null,
      cleanup_authorization_expires_at = null,
      updated_at = pg_catalog.clock_timestamp()
  where binding.bucket_id = target_bucket_id
    and binding.object_name = target_object_name
    and binding.state in ('reserved', 'ready', 'claimed', 'cleanup')
    and binding.expires_at <= pg_catalog.clock_timestamp()
    and (
      binding.resource_id is null
      or not private.storage_binding_reference_exists(
        binding.bucket_id,
        binding.object_name,
        binding.resource_kind,
        binding.resource_id
      )
    );
  get diagnostics expired_count = row_count;

  if expired_count <> 1 then
    raise exception using errcode = '42501', message = 'Storage reservation is not eligible for expiry';
  end if;
  return true;
end;
$$;

ALTER FUNCTION public.expire_storage_object_upload(target_bucket_id text, target_object_name text) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.finalize_storage_object_upload(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid, target_reservation_token uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_id uuid := private.current_auth_user_id();
  binding private.storage_object_bindings%rowtype;
  uploaded_size_bytes bigint;
  target_state text;
begin
  if actor_id is null or not private.has_org_capability('content_management'
  ) then
    raise exception 'Storage finalization denied' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('00000000-0000-0000-0000-000000000001'::uuid::text, 0)
  );
  select candidate.* into binding
  from private.storage_object_bindings as candidate
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name
    and candidate.resource_kind = target_resource_kind
    and (candidate.resource_id is null
      or candidate.resource_id = target_resource_id)
    and candidate.reservation_token = target_reservation_token
    and candidate.reserved_by = actor_id
    and candidate.state in ('reserved', 'ready', 'claimed', 'finalized')
  for update;
  if not found then
    raise exception 'invalid_upload_reservation' using errcode = '42501';
  end if;

  uploaded_size_bytes := private.storage_object_size_bytes(
    target_bucket_id, target_object_name
  );
  if uploaded_size_bytes is null then
    raise exception 'Storage upload size is unavailable' using errcode = '23514';
  end if;
  if binding.reserved_size_bytes is not null
     and uploaded_size_bytes > binding.reserved_size_bytes then
    raise exception 'upload_actual_size_exceeds_reservation'
      using errcode = '53400';
  end if;
  if not private.storage_binding_reference_exists(
    target_bucket_id, target_object_name,
    target_resource_kind, target_resource_id
  ) and not private.storage_binding_resource_exists(target_resource_kind, target_resource_id
  ) then
    raise exception 'Storage upload is incomplete' using errcode = '23514';
  end if;

  target_state := case when private.storage_binding_reference_exists(
    target_bucket_id, target_object_name,
    target_resource_kind, target_resource_id
  ) then 'finalized' else 'ready' end;

  update private.storage_object_bindings as candidate
  set resource_id = target_resource_id,
      object_size_bytes = uploaded_size_bytes,
      state = target_state,
      finalized_at = case when target_state = 'finalized'
        then coalesce(candidate.finalized_at, pg_catalog.clock_timestamp())
        else null end,
      updated_at = pg_catalog.clock_timestamp()
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name;
  return true;
end;
$$;

ALTER FUNCTION public.finalize_storage_object_upload(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid, target_reservation_token uuid) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.get_admin_engagement_overview() RETURNS TABLE(active_member_count integer, active_this_week integer, active_this_month integer)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if not private.has_org_role(
      array['owner', 'admin']
    )
  then
    raise exception 'Only organization owners and admins can view engagement summaries'
      using errcode = '42501';
  end if;

  return query
  select
    count(membership.id)::integer,
    (count(summary.user_id) filter (
      where summary.last_meaningful_at >= (
        pg_catalog.date_trunc('week', pg_catalog.now() at time zone 'Europe/Berlin')
        at time zone 'Europe/Berlin'
      )
      and summary.last_meaningful_at < (
        (pg_catalog.date_trunc('week', pg_catalog.now() at time zone 'Europe/Berlin') + interval '1 week')
        at time zone 'Europe/Berlin'
      )
    ))::integer,
    (count(summary.user_id) filter (
      where summary.last_meaningful_at >= (
        pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'Europe/Berlin')
        at time zone 'Europe/Berlin'
      )
      and summary.last_meaningful_at < (
        (pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'Europe/Berlin') + interval '1 month')
        at time zone 'Europe/Berlin'
      )
    ))::integer
  from public.organization_memberships as membership
  left join public.user_activity_summary as summary
    on (summary.user_id) =
       (membership.user_id)
  where membership.status = 'active'
    and membership.role in ('owner', 'admin', 'member');
end;
$$;

ALTER FUNCTION public.get_admin_engagement_overview() OWNER TO postgres;

CREATE FUNCTION public.get_auth_identity_deletion_dry_run_summary() RETURNS TABLE(queue_rows bigint, pending_rows bigint, due_rows bigint, within_attempt_budget_rows bigint, eligible_rows bigint, blocked_rows bigint, dependency_release_gate_green boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
with parameters as (
    select
      pg_catalog.now() as snapshot_at,
      private.auth_identity_deletion_max_attempts() as attempt_cap,
      private.auth_identity_deletion_blocker(
        '00000000-0000-0000-0000-000000000000'::uuid
      ) = 'identity_missing' as dependency_release_gate_green
  ),
  queue_snapshot as materialized (
    select
      queue.user_id,
      queue.status = 'pending' as is_pending,
      queue.status = 'pending'
        and queue.eligible_after <= parameters.snapshot_at as is_due,
      queue.status = 'pending'
        and queue.eligible_after <= parameters.snapshot_at
        and queue.attempt_count < parameters.attempt_cap
        as is_within_attempt_budget
    from private.auth_identity_evaluation_queue as queue
    cross join parameters
  ),
  classified_snapshot as materialized (
    select
      queue_snapshot.is_pending,
      queue_snapshot.is_due,
      queue_snapshot.is_within_attempt_budget,
      case
        when queue_snapshot.is_within_attempt_budget
          then private.auth_identity_deletion_blocker(queue_snapshot.user_id)
        else null
      end as blocker
    from queue_snapshot
  ),
  aggregate_snapshot as (
    select
      pg_catalog.count(*) as queue_rows,
      pg_catalog.count(*) filter (where snapshot.is_pending) as pending_rows,
      pg_catalog.count(*) filter (where snapshot.is_due) as due_rows,
      pg_catalog.count(*) filter (where snapshot.is_within_attempt_budget)
        as within_attempt_budget_rows,
      pg_catalog.count(*) filter (
        where snapshot.is_within_attempt_budget and snapshot.blocker is null
      ) as eligible_rows,
      pg_catalog.count(*) filter (
        where snapshot.is_within_attempt_budget and snapshot.blocker is not null
      ) as blocked_rows
    from classified_snapshot as snapshot
  )
  select
    aggregate_snapshot.queue_rows,
    aggregate_snapshot.pending_rows,
    aggregate_snapshot.due_rows,
    aggregate_snapshot.within_attempt_budget_rows,
    aggregate_snapshot.eligible_rows,
    aggregate_snapshot.blocked_rows,
    parameters.dependency_release_gate_green
  from aggregate_snapshot
  cross join parameters;
$$;

ALTER FUNCTION public.get_auth_identity_deletion_dry_run_summary() OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION public.get_auth_identity_deletion_dry_run_summary() IS 'Read-only service-role preflight snapshot for the external global Auth deletion worker. queue_rows is every queue state; pending_rows is status pending; due_rows is pending at or past eligible_after regardless of exhausted attempts; within_attempt_budget_rows is the exact due/pending/attempt candidate set; eligible_rows and blocked_rows partition that candidate set by private.auth_identity_deletion_blocker; dependency_release_gate_green probes the same blocker with a guaranteed-absent UUID so unknown structural dependencies fail even for an empty queue. Returns aggregates only, claims nothing, and is not a reservation; claim still revalidates eligibility.';

CREATE FUNCTION public.get_authorized_piece_file_sizes(target_piece_file_ids uuid[]) RETURNS TABLE(piece_file_id uuid, size_bytes bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select file.id, binding.object_size_bytes
  from public.piece_files as file
  join private.storage_object_bindings as binding
    on binding.bucket_id = 'choir-files'
   and binding.object_name = file.storage_path
   and binding.resource_kind = 'piece_file'
   and binding.resource_id = file.id
   and binding.state = 'finalized'
  where pg_catalog.cardinality(coalesce(target_piece_file_ids, '{}'::uuid[])) <= 500
    and file.id = any(coalesce(target_piece_file_ids, '{}'::uuid[]))
    and binding.object_size_bytes > 0
    and private.can_read_piece_file(file.piece_id, file.id);
$$;

ALTER FUNCTION public.get_authorized_piece_file_sizes(target_piece_file_ids uuid[]) OWNER TO postgres;

CREATE FUNCTION public.get_calendar_subscription_token(target_membership_id uuid) RETURNS TABLE(token_ciphertext text, created_at timestamp with time zone, last_rotated_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select subscription.token_ciphertext,
         subscription.created_at,
         subscription.last_rotated_at
  from public.calendar_subscription_tokens as subscription
  join public.organization_memberships as membership
    on membership.id = subscription.organization_membership_id

  join public.organization_settings as settings
    on settings.id = '00000000-0000-0000-0000-000000000001'::uuid
   and settings.is_active = true
  where subscription.organization_membership_id = target_membership_id
    and subscription.revoked_at is null
    and membership.user_id = private.current_auth_user_id()
    and membership.status = 'active'
    and private.membership_setup_allows_access(
      membership.onboarding_method,
      membership.account_setup_status
    )
    and membership.role in ('owner', 'admin', 'member');
$$;

ALTER FUNCTION public.get_calendar_subscription_token(target_membership_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) RETURNS TABLE(id uuid, display_name text, voice_group_id uuid, voice_group_name text)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
select visible_member.id,
         visible_member.display_name,
         visible_member.voice_group_id,
         visible_member.voice_group_name
  from private.get_visible_ensemble_voice_group_members(
    target_ensemble_id,
    target_voice_group_id
  ) as visible_member;
$$;

ALTER FUNCTION public.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) OWNER TO postgres;

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return new;
end;
$$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;

CREATE FUNCTION public.import_bulk_playback_set(target_piece_id uuid, target_ensemble_id uuid, target_mode text, target_name text, target_idempotency_key uuid, target_tracks jsonb, target_existing_measure_map_id uuid DEFAULT NULL::uuid, target_measure_map jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  existing_set public.playback_sets%rowtype;
  imported_set_id uuid;
  imported_map_id uuid;
  first_audio_file_id uuid;
  track_item record;
  track_count integer;
  voice_count integer;
  accompaniment_count integer;
  base_sort_order integer;
  expected_entry_count integer;
  inserted_entry_count integer;
  duration_spread numeric;
  duration_tolerance numeric;
  minimum_duration numeric;
  map_timeline_end numeric;
  synchronization_status text := 'unverified';
  payload_fingerprint text;
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if target_mode not in ('traditional', 'mixer_ready') then
    raise exception 'Invalid playback import mode' using errcode = '22023';
  end if;
  if nullif(pg_catalog.btrim(target_name), '') is null
     or pg_catalog.char_length(pg_catalog.btrim(target_name)) > 160 then
    raise exception 'Playback set name is invalid' using errcode = '23514';
  end if;
  if target_idempotency_key is null then
    raise exception 'Playback import idempotency key is required'
      using errcode = '23502';
  end if;
  if pg_catalog.jsonb_typeof(target_tracks) <> 'array' then
    raise exception 'Playback tracks must be an array' using errcode = '22023';
  end if;
  track_count := pg_catalog.jsonb_array_length(target_tracks);
  if track_count < 1 or track_count > 32 then
    raise exception 'A playback import requires between 1 and 32 tracks'
      using errcode = '23514';
  end if;

  -- Serialize identical keys so concurrent retries resolve to the same
  -- canonical set instead of racing the unique constraint.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      '00000000-0000-0000-0000-000000000001'::uuid::text || ':' || target_piece_id::text || ':'
        || target_idempotency_key::text,
      0
    )
  );
  payload_fingerprint := pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'ensemble_id', target_ensemble_id,
          'mode', target_mode,
          'name', pg_catalog.btrim(target_name),
          'tracks', (
            select pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'role', item.value -> 'role',
                'voice_group_id', item.value -> 'voice_group_id',
                'duration_seconds', item.value -> 'duration_seconds',
                'original_filename', item.value -> 'original_filename',
                'title', item.value -> 'title'
              ) order by item.ordinality
            )
            from pg_catalog.jsonb_array_elements(target_tracks) with ordinality
              as item(value, ordinality)
          ),
          'existing_measure_map_id', target_existing_measure_map_id,
          'measure_map', target_measure_map
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
  if not exists (
    select 1
    from public.ensemble_pieces as association
    join public.ensembles as ensemble
      on ensemble.id = association.ensemble_id
     and ensemble.status = 'active'
    where association.ensemble_id = target_ensemble_id
      and association.piece_id = target_piece_id
      and association.status = 'active'
  ) then
    raise exception 'Active Ensemble Piece association was not found'
      using errcode = 'P0002';
  end if;

  select * into existing_set
  from public.playback_sets as playback_set
  where playback_set.piece_id = target_piece_id
    and playback_set.idempotency_key = target_idempotency_key;

  if existing_set.id is not null then
    if existing_set.ensemble_id <> target_ensemble_id
       or existing_set.mode <> target_mode
       or existing_set.import_fingerprint <> payload_fingerprint
       or (select count(*) from public.playback_tracks as track
           where track.playback_set_id = existing_set.id)
          <> pg_catalog.jsonb_array_length(target_tracks) then
      raise exception 'Playback import idempotency key conflicts with another payload'
        using errcode = '23505';
    end if;

    return pg_catalog.jsonb_build_object(
      'playbackSetId', existing_set.id,
      'measureMapId', existing_set.measure_map_id,
      'created', false
    );
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(target_tracks) as item(value)
    cross join lateral pg_catalog.jsonb_object_keys(item.value) as key(name)
    where key.name not in (
      'piece_file_id', 'role', 'voice_group_id', 'duration_seconds',
      'original_filename', 'title', 'storage_path'
    )
  ) then
    raise exception 'Playback track payload contains unsupported fields'
      using errcode = '22023';
  end if;

  select
    count(*) filter (where item.role = 'voice'),
    count(*) filter (where item.role = 'accompaniment'),
    max(item.duration_seconds) - min(item.duration_seconds),
    greatest(0.25::numeric, max(item.duration_seconds) * 0.001),
    min(item.duration_seconds)
  into voice_count, accompaniment_count, duration_spread, duration_tolerance,
    minimum_duration
  from pg_catalog.jsonb_to_recordset(target_tracks) as item(
    role text,
    duration_seconds numeric
  );

  if voice_count < 1
     or voice_count + accompaniment_count <> track_count
     or accompaniment_count > 1
     or (target_mode = 'traditional' and accompaniment_count <> 0) then
    raise exception 'Playback track roles are invalid' using errcode = '23514';
  end if;
  if target_mode = 'mixer_ready' then
    if duration_spread is null or duration_spread > duration_tolerance then
      raise exception 'Mixer-ready track durations do not share a plausible timeline'
        using errcode = '23514';
    end if;
    synchronization_status := 'duration_validated';
  end if;
  if target_existing_measure_map_id is not null and target_measure_map is not null then
    raise exception 'Choose an existing Measure Map or upload one, not both'
      using errcode = '23514';
  end if;
  if target_existing_measure_map_id is not null and not exists (
    select 1 from public.measure_time_maps as map
    where map.piece_id = target_piece_id
      and map.id = target_existing_measure_map_id
      and map.is_active
  ) then
    raise exception 'The selected Measure Map is not active for this Piece'
      using errcode = '23514';
  end if;
  if target_existing_measure_map_id is not null then
    select max(entry.end_seconds) into map_timeline_end
    from public.measure_time_map_entries as entry
    where entry.map_id = target_existing_measure_map_id;
  elsif target_measure_map is not null
        and pg_catalog.jsonb_typeof(target_measure_map) = 'object'
        and pg_catalog.jsonb_typeof(target_measure_map -> 'entries') = 'array' then
    select max(entry.end_seconds) into map_timeline_end
    from pg_catalog.jsonb_to_recordset(target_measure_map -> 'entries')
      as entry(end_seconds numeric);
  end if;
  if map_timeline_end is not null
     and map_timeline_end > minimum_duration + greatest(0.25::numeric, minimum_duration * 0.001) then
    raise exception 'Measure Map timeline exceeds an imported audio duration'
      using errcode = '23514';
  end if;

  for track_item in
    select item.*, row_number() over ()::integer as position
    from pg_catalog.jsonb_to_recordset(target_tracks) as item(
      piece_file_id uuid,
      role text,
      voice_group_id uuid,
      duration_seconds numeric,
      original_filename text,
      title text,
      storage_path text
    )
  loop
    if track_item.piece_file_id is null
       or track_item.duration_seconds is null
       or track_item.duration_seconds <= 0
       or nullif(pg_catalog.btrim(track_item.original_filename), '') is null
       or pg_catalog.char_length(pg_catalog.btrim(track_item.original_filename)) > 255
       or nullif(pg_catalog.btrim(track_item.title), '') is null
       or pg_catalog.char_length(pg_catalog.btrim(track_item.title)) > 255
       or (track_item.role = 'voice' and track_item.voice_group_id is null)
       or (track_item.role = 'accompaniment' and track_item.voice_group_id is not null)
       or not private.is_valid_new_storage_object_name(
         'choir-files', track_item.storage_path, 'piece_file'
       )
       or private.storage_object_parent_resource_id(
         'choir-files', track_item.storage_path, 'piece_file'
       ) <> target_piece_id
       or private.storage_object_resource_id(
         'choir-files', track_item.storage_path, 'piece_file'
       ) <> track_item.piece_file_id then
      raise exception 'Playback track metadata is invalid' using errcode = '23514';
    end if;
    if track_item.role = 'voice' and not exists (
      select 1 from public.voice_groups as voice_group
      where voice_group.ensemble_id = target_ensemble_id
        and voice_group.id = track_item.voice_group_id
        and voice_group.is_active
    ) then
      raise exception 'Voice track requires an active same-Ensemble Voice Group'
        using errcode = '23514';
    end if;
  end loop;

  insert into public.playback_sets (
    piece_id, ensemble_id, mode, name,
    synchronization_status, idempotency_key, import_fingerprint, created_by
  ) values (
    target_piece_id, target_ensemble_id, target_mode,
    pg_catalog.btrim(target_name), synchronization_status,
    target_idempotency_key, payload_fingerprint, actor.user_id
  ) returning id into imported_set_id;

  select coalesce(max(file.sort_order), -1) + 1 into base_sort_order
  from public.piece_files as file
  where file.piece_id = target_piece_id
    and file.file_type = 'audio';

  for track_item in
    select item.*, row_number() over ()::integer as position
    from pg_catalog.jsonb_to_recordset(target_tracks) as item(
      piece_file_id uuid,
      role text,
      voice_group_id uuid,
      duration_seconds numeric,
      original_filename text,
      title text,
      storage_path text
    )
  loop
    insert into public.piece_files (
      id, piece_id, file_type, title, storage_path, sort_order
    ) values (
      track_item.piece_file_id, target_piece_id,
      'audio', pg_catalog.btrim(track_item.title), track_item.storage_path,
      base_sort_order + track_item.position - 1
    );

    -- The seed trigger defaults new files to every active Ensemble. Keep
    -- this import in its selected Ensemble, including isolated mixer tracks.
    delete from public.ensemble_piece_file_audiences as audience
    where audience.piece_file_id = track_item.piece_file_id;

    if target_mode = 'traditional' then
      perform public.set_ensemble_piece_file_audience(
        target_ensemble_id,
        target_piece_id,
        track_item.piece_file_id,
        'selected',
        array[track_item.voice_group_id]
      );
    else
      -- Every member of this Ensemble needs every voice for the mixer.
      perform public.set_ensemble_piece_file_audience(
        target_ensemble_id,
        target_piece_id,
        track_item.piece_file_id,
        'all',
        array[]::uuid[]
      );
    end if;

    insert into public.playback_tracks (
      piece_id, ensemble_id, playback_set_id, piece_file_id,
      role, voice_group_id, duration_seconds, original_filename, position
    ) values (
      target_piece_id, target_ensemble_id,
      imported_set_id, track_item.piece_file_id, track_item.role,
      track_item.voice_group_id, track_item.duration_seconds,
      pg_catalog.btrim(track_item.original_filename), track_item.position - 1
    );

    first_audio_file_id := coalesce(first_audio_file_id, track_item.piece_file_id);
  end loop;

  imported_map_id := target_existing_measure_map_id;
  if target_measure_map is not null then
    if pg_catalog.jsonb_typeof(target_measure_map) <> 'object'
       or pg_catalog.jsonb_typeof(target_measure_map -> 'entries') <> 'array' then
      raise exception 'Measure Map payload is invalid' using errcode = '22023';
    end if;
    expected_entry_count := pg_catalog.jsonb_array_length(target_measure_map -> 'entries');
    if expected_entry_count < 1 or expected_entry_count > 10000 then
      raise exception 'A Measure Map must contain between 1 and 10000 entries'
        using errcode = '23514';
    end if;

    insert into public.measure_time_maps (
      piece_id, audio_file_id, source,
      playback_order_string, entry_count, has_review_items,
      loop_end_trim_ms, reference_bpm, imported_by, imported_at, is_active
    ) values (
      target_piece_id, first_audio_file_id,
      'bulk_import',
      nullif(pg_catalog.btrim(target_measure_map ->> 'playback_order_string'), ''),
      expected_entry_count,
      exists (
        select 1
        from pg_catalog.jsonb_to_recordset(target_measure_map -> 'entries')
          as entry(needs_review boolean)
        where entry.needs_review
      ),
      coalesce((target_measure_map ->> 'loop_end_trim_ms')::integer, 100),
      nullif(target_measure_map ->> 'reference_bpm', '')::numeric,
      actor.user_id, now(), true
    ) returning id into imported_map_id;

    insert into public.measure_time_map_entries (
      map_id, play_index, internal_measure, external_measure,
      occurrence, start_seconds, end_seconds, duration_seconds, needs_review
    )
    select
      imported_map_id, entry.play_index,
      entry.internal_measure, nullif(pg_catalog.btrim(entry.external_measure), ''),
      entry.occurrence, entry.start_seconds, entry.end_seconds,
      entry.duration_seconds, coalesce(entry.needs_review, false)
    from pg_catalog.jsonb_to_recordset(target_measure_map -> 'entries') as entry(
      play_index integer,
      internal_measure integer,
      external_measure text,
      occurrence integer,
      start_seconds numeric,
      end_seconds numeric,
      duration_seconds numeric,
      needs_review boolean
    );
    get diagnostics inserted_entry_count = row_count;
    if inserted_entry_count <> expected_entry_count then
      raise exception 'The Measure Map could not be imported completely'
        using errcode = '23514';
    end if;
  end if;

  update public.playback_sets
  set measure_map_id = imported_map_id
  where id = imported_set_id;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'piece.bulk_playbacks_imported',
    'piece',
    target_piece_id,
    pg_catalog.jsonb_build_object(
      'ensemble_id', target_ensemble_id,
      'playback_set_id', imported_set_id,
      'mode', target_mode,
      'track_count', track_count,
      'measure_map_id', imported_map_id,
      'synchronization_status', synchronization_status
    )
  );

  return pg_catalog.jsonb_build_object(
    'playbackSetId', imported_set_id,
    'measureMapId', imported_map_id,
    'created', true
  );
end;
$$;

ALTER FUNCTION public.import_bulk_playback_set(target_piece_id uuid, target_ensemble_id uuid, target_mode text, target_name text, target_idempotency_key uuid, target_tracks jsonb, target_existing_measure_map_id uuid, target_measure_map jsonb) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.import_measure_time_maps(target_piece_id uuid, target_audio_file_ids uuid[], target_playback_order_string text, target_entries jsonb, target_loop_end_trim_ms integer DEFAULT 100, target_reference_bpm numeric DEFAULT NULL::numeric) RETURNS uuid[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  current_audio_file_id uuid;
  imported_map_id uuid;
  imported_map_ids uuid[] := array[]::uuid[];
  expected_audio_file_count integer;
  valid_audio_file_count integer;
  expected_entry_count integer;
  inserted_entry_count integer;
  safe_loop_end_trim_ms integer := coalesce(target_loop_end_trim_ms, 100);
begin

  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  if target_piece_id is null or not exists (
    select 1
    from public.pieces as piece
    where piece.id = target_piece_id
  ) then
    raise exception 'Piece not found' using errcode = 'P0002';
  end if;

  if safe_loop_end_trim_ms < 0 or safe_loop_end_trim_ms > 300 then
    raise exception 'Loop end trim must be between 0 and 300 ms'
      using errcode = '22023';
  end if;

  if target_reference_bpm is not null and (
    target_reference_bpm::text in ('NaN', 'Infinity', '-Infinity')
    or target_reference_bpm < 40
    or target_reference_bpm > 240
  ) then
    raise exception 'Reference BPM must be between 40 and 240'
      using errcode = '22023';
  end if;

  expected_audio_file_count := coalesce(
    pg_catalog.array_length(target_audio_file_ids, 1),
    0
  );
  if expected_audio_file_count = 0 or expected_audio_file_count > 20 then
    raise exception 'Choose between 1 and 20 audio files'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.unnest(target_audio_file_ids)
      as selected(candidate_audio_file_id)
    where selected.candidate_audio_file_id is null
  ) then
    raise exception 'Audio file selection contains an invalid value'
      using errcode = '22023';
  end if;

  if (
    select count(distinct selected.candidate_audio_file_id)
    from pg_catalog.unnest(target_audio_file_ids)
      as selected(candidate_audio_file_id)
  ) <> expected_audio_file_count then
    raise exception 'Audio files must not be selected more than once'
      using errcode = '22023';
  end if;

  select count(*)
  into valid_audio_file_count
  from public.piece_files as file
  where file.piece_id = target_piece_id
    and file.id = any(target_audio_file_ids)
    and file.file_type = 'audio';
  if valid_audio_file_count <> expected_audio_file_count then
    raise exception 'Each selected audio file must be audio belonging to this organization piece'
      using errcode = '22023';
  end if;

  if target_playback_order_string is not null
    and pg_catalog.char_length(target_playback_order_string) > 10000
  then
    raise exception 'Playback order is too long' using errcode = '22023';
  end if;

  if target_entries is null
    or pg_catalog.jsonb_typeof(target_entries) <> 'array'
  then
    raise exception 'Measure playback map entries must be an array'
      using errcode = '22023';
  end if;

  expected_entry_count := pg_catalog.jsonb_array_length(target_entries);
  if expected_entry_count = 0 or expected_entry_count > 10000 then
    raise exception 'A measure playback map must contain between 1 and 10000 entries'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(target_entries) as entry(
      play_index integer,
      internal_measure integer,
      external_measure text,
      occurrence integer,
      start_seconds numeric,
      end_seconds numeric,
      duration_seconds numeric,
      needs_review boolean
    )
    where entry.play_index is null
      or entry.play_index <= 0
      or entry.internal_measure is null
      or entry.internal_measure <= 0
      or entry.occurrence is null
      or entry.occurrence <= 0
      or pg_catalog.char_length(entry.external_measure) > 100
  ) then
    raise exception 'Each entry needs valid measure and occurrence values'
      using errcode = '22023';
  end if;

  if (
    select count(distinct entry.play_index) <> expected_entry_count
      or min(entry.play_index) <> 1
      or max(entry.play_index) <> expected_entry_count
    from pg_catalog.jsonb_to_recordset(target_entries)
      as entry(play_index integer)
  ) then
    raise exception 'play_index values must be unique and contiguous from 1'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(target_entries) as entry(
      start_seconds numeric,
      end_seconds numeric,
      duration_seconds numeric
    )
    where entry.start_seconds::text in ('NaN', 'Infinity', '-Infinity')
      or entry.end_seconds::text in ('NaN', 'Infinity', '-Infinity')
      or entry.duration_seconds::text in ('NaN', 'Infinity', '-Infinity')
      or entry.start_seconds < 0
      or entry.end_seconds < 0
      or entry.duration_seconds < 0
      or entry.start_seconds > 86400
      or entry.end_seconds > 86400
      or entry.duration_seconds > 86400
      or (
        entry.start_seconds is not null
        and entry.end_seconds is not null
        and entry.end_seconds <= entry.start_seconds
      )
      or (
        entry.start_seconds is not null
        and entry.end_seconds is not null
        and entry.duration_seconds is not null
        and pg_catalog.abs(
          entry.duration_seconds - (entry.end_seconds - entry.start_seconds)
        ) > 0.05
      )
  ) then
    raise exception 'Entry timestamps must be finite, non-negative, ordered, and internally consistent'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from (
      select
        entry.start_seconds,
        max(entry.start_seconds) over (
          order by entry.play_index
          rows between unbounded preceding and 1 preceding
        ) as previous_max_start
      from pg_catalog.jsonb_to_recordset(target_entries) as entry(
        play_index integer,
        start_seconds numeric
      )
    ) as ordered_entries
    where ordered_entries.start_seconds is not null
      and ordered_entries.previous_max_start is not null
      and ordered_entries.start_seconds < ordered_entries.previous_max_start
  ) then
    raise exception 'Entry start timestamps must be monotonic by play_index'
      using errcode = '22023';
  end if;

  -- All authorization and input validation is complete before this import
  -- lock and the first write. Revalidate the complete parent graph; the
  -- composite foreign keys keep a concurrent parent change atomic with this
  -- transaction without widening the definer owner's table privileges.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'public.measure_time_maps:'
        || '00000000-0000-0000-0000-000000000001'::uuid::text
        || ':'
        || target_piece_id::text,
      0
    )
  );

  perform 1
  from public.pieces as piece
  where piece.id = target_piece_id;
  if not found then
    raise exception 'Piece not found' using errcode = 'P0002';
  end if;

  perform 1
  from public.piece_files as file
  where file.piece_id = target_piece_id
    and file.id = any(target_audio_file_ids)
    and file.file_type = 'audio'
  order by file.id;
  get diagnostics valid_audio_file_count = row_count;
  if valid_audio_file_count <> expected_audio_file_count then
    raise exception 'Each selected audio file must be audio belonging to this organization piece'
      using errcode = '22023';
  end if;

  update public.measure_time_maps as map
  set is_active = false
  where map.piece_id = target_piece_id
    and map.audio_file_id = any(target_audio_file_ids)
    and map.is_active = true;

  foreach current_audio_file_id in array target_audio_file_ids loop
    insert into public.measure_time_maps (
      piece_id,
      audio_file_id,
      playback_order_string,
      entry_count,
      has_review_items,
      imported_by,
      imported_at,
      is_active,
      loop_end_trim_ms,
      reference_bpm
    ) values (
      target_piece_id,
      current_audio_file_id,
      nullif(pg_catalog.btrim(target_playback_order_string), ''),
      expected_entry_count,
      exists (
        select 1
        from pg_catalog.jsonb_to_recordset(target_entries)
          as entry(needs_review boolean)
        where entry.needs_review = true
      ),
      (select private.current_auth_user_id()),
      pg_catalog.now(),
      true,
      safe_loop_end_trim_ms,
      target_reference_bpm
    )
    returning id into imported_map_id;

    insert into public.measure_time_map_entries (
      map_id,
      play_index,
      internal_measure,
      external_measure,
      occurrence,
      start_seconds,
      end_seconds,
      duration_seconds,
      needs_review
    )
    select
      imported_map_id,
      entry.play_index,
      entry.internal_measure,
      nullif(pg_catalog.btrim(entry.external_measure), ''),
      entry.occurrence,
      entry.start_seconds,
      entry.end_seconds,
      entry.duration_seconds,
      coalesce(entry.needs_review, false)
    from pg_catalog.jsonb_to_recordset(target_entries) as entry(
      play_index integer,
      internal_measure integer,
      external_measure text,
      occurrence integer,
      start_seconds numeric,
      end_seconds numeric,
      duration_seconds numeric,
      needs_review boolean
    );
    get diagnostics inserted_entry_count = row_count;
    if inserted_entry_count <> expected_entry_count then
      raise exception 'The measure playback map could not be imported completely';
    end if;

    imported_map_ids := pg_catalog.array_append(
      imported_map_ids,
      imported_map_id
    );
  end loop;

  return imported_map_ids;
end;
$$;

ALTER FUNCTION public.import_measure_time_maps(target_piece_id uuid, target_audio_file_ids uuid[], target_playback_order_string text, target_entries jsonb, target_loop_end_trim_ms integer, target_reference_bpm numeric) OWNER TO phase3_authorization_owner;

CREATE FUNCTION public.prepare_storage_historical_migration(target_run_id uuid, target_source_entry_id text, target_batch_id text, target_source_bucket_id text, target_source_object_name text, target_target_bucket_id text, target_target_object_name text, target_resource_kind text, target_resource_id uuid, target_parent_resource_id uuid, target_expected_size_bytes bigint, target_source_checksum_sha256 text, target_target_checksum_sha256 text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  migration private.storage_historical_migrations%rowtype;
  target_binding private.storage_object_bindings%rowtype;
begin
  if not exists (
    select 1
    from private.storage_historical_migration_gate as gate
    where gate.singleton and gate.enabled
  ) then
    raise exception using errcode = '42501', message = 'Historical Storage migration gate is disabled';
  end if;

  if target_run_id is null
     or target_source_entry_id !~ '^storage_[0-9a-f-]{36}$'
     or pg_catalog.length(target_batch_id) not between 1 and 100
     or target_source_checksum_sha256 !~ '^[0-9a-f]{64}$'
     or target_target_checksum_sha256 is distinct from target_source_checksum_sha256
     or target_expected_size_bytes < 0
     or target_source_bucket_id is distinct from target_target_bucket_id
     or private.classify_private_storage_object_name(
       target_target_bucket_id, target_target_object_name, target_resource_kind
     ) <> 'managed'
     or not private.storage_binding_identity_is_consistent(
       target_target_bucket_id,
       target_target_object_name,
       target_resource_kind,
       target_resource_id
     )
     or (
       target_resource_kind in ('piece_file', 'piece_reference_recording')
       and private.storage_object_parent_resource_id(
         target_target_bucket_id, target_target_object_name, target_resource_kind
       ) is distinct from target_parent_resource_id
     )
     or (
       target_resource_kind not in ('piece_file', 'piece_reference_recording', 'concert_recording')
       and target_parent_resource_id is not null
     ) then
    raise exception using errcode = '22023', message = 'Historical Storage migration identity is invalid';
  end if;

  if not exists (
    select 1
    from public.choir as organization
    where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
      and organization.status = 'active'
  ) then
    raise exception using errcode = '42501', message = 'Historical Storage migration organization is not active';
  end if;

  if not exists (
    select 1
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_source_bucket_id
      and binding.object_name = target_source_object_name
      and binding.resource_kind = target_resource_kind
      and binding.resource_id = target_resource_id
      and binding.state = 'finalized'
      and binding.is_legacy
      and binding.historical_migration_id is null
  ) or not private.storage_binding_reference_exists(
    target_source_bucket_id,
    target_source_object_name,
    target_resource_kind,
    target_resource_id
  ) then
    raise exception using errcode = '42501', message = 'Historical source is not the exact current authority';
  end if;

  if private.storage_object_size_bytes(
       target_source_bucket_id, target_source_object_name
     ) is distinct from target_expected_size_bytes
     or private.storage_object_size_bytes(
       target_target_bucket_id, target_target_object_name
     ) is distinct from target_expected_size_bytes then
    raise exception using errcode = '23514', message = 'Historical source or target byte length is not verified';
  end if;

  insert into private.storage_historical_migrations (
    run_id,
    source_entry_id,
    batch_id,
    source_bucket_id,
    source_object_name,
    target_bucket_id,
    target_object_name,
    resource_kind,
    resource_id,
    parent_resource_id,
    expected_size_bytes,
    source_checksum_sha256,
    target_checksum_sha256,
    state
  ) values (
    target_run_id,
    target_source_entry_id,
    target_batch_id,
    target_source_bucket_id,
    target_source_object_name,
    target_target_bucket_id,
    target_target_object_name,
    target_resource_kind,
    target_resource_id,
    target_parent_resource_id,
    target_expected_size_bytes,
    target_source_checksum_sha256,
    target_target_checksum_sha256,
    'target_prepared'
  )
  on conflict (source_entry_id) do nothing;

  select candidate.* into migration
  from private.storage_historical_migrations as candidate
  where candidate.source_entry_id = target_source_entry_id
  for update;

  if migration.run_id is distinct from target_run_id
     or migration.batch_id is distinct from target_batch_id
     or migration.source_bucket_id is distinct from target_source_bucket_id
     or migration.source_object_name is distinct from target_source_object_name
     or migration.target_bucket_id is distinct from target_target_bucket_id
     or migration.target_object_name is distinct from target_target_object_name
     or migration.resource_kind is distinct from target_resource_kind
     or migration.resource_id is distinct from target_resource_id
     or migration.parent_resource_id is distinct from target_parent_resource_id
     or migration.expected_size_bytes is distinct from target_expected_size_bytes
     or migration.source_checksum_sha256 is distinct from target_source_checksum_sha256
     or migration.target_checksum_sha256 is distinct from target_target_checksum_sha256 then
    raise exception using errcode = '23505', message = 'Historical Storage migration identity changed on resume';
  end if;

  if migration.state in ('authoritative', 'verified') then
    return pg_catalog.jsonb_build_object(
      'migration_id', migration.id,
      'state', migration.state,
      'result', 'already_authoritative'
    );
  end if;

  insert into private.storage_object_bindings (
    bucket_id,
    object_name,
    resource_kind,
    resource_id,
    state,
    object_size_bytes,
    is_legacy,
    historical_migration_id
  ) values (
    target_target_bucket_id,
    target_target_object_name,
    target_resource_kind,
    target_resource_id,
    'ready',
    target_expected_size_bytes,
    false,
    migration.id
  )
  on conflict (bucket_id, object_name) do nothing;

  select binding.* into target_binding
  from private.storage_object_bindings as binding
  where binding.bucket_id = target_target_bucket_id
    and binding.object_name = target_target_object_name
  for update;

  if target_binding.resource_kind is distinct from target_resource_kind
     or target_binding.resource_id is distinct from target_resource_id
     or target_binding.object_size_bytes is distinct from target_expected_size_bytes
     or target_binding.is_legacy
     or target_binding.historical_migration_id is distinct from migration.id
     or target_binding.state not in ('ready', 'retired') then
    raise exception using errcode = '23505', message = 'Historical target binding identity changed on resume';
  end if;

  if target_binding.state = 'retired' then
    update private.storage_object_bindings as binding
    set state = 'ready',
        finalized_at = null,
        cleanup_token = null,
        cleanup_generation = 0,
        cleanup_requested_at = null,
        cleanup_authorized_by = null,
        cleanup_authorized_generation = null,
        cleanup_authorized_at = null,
        cleanup_authorization_expires_at = null,
        updated_at = pg_catalog.clock_timestamp()
    where binding.bucket_id = migration.target_bucket_id
      and binding.object_name = migration.target_object_name;
  end if;

  update private.storage_historical_migrations as candidate
  set state = 'target_prepared',
      updated_at = pg_catalog.clock_timestamp(),
      authority_switched_at = null,
      read_verified_at = null,
      rolled_back_at = null
  where candidate.id = migration.id;

  return pg_catalog.jsonb_build_object(
    'migration_id', migration.id,
    'state', 'target_prepared',
    'result', case when migration.state = 'rolled_back' then 'reprepared' else 'prepared' end
  );
end;
$_$;

ALTER FUNCTION public.prepare_storage_historical_migration(target_run_id uuid, target_source_entry_id text, target_batch_id text, target_source_bucket_id text, target_source_object_name text, target_target_bucket_id text, target_target_object_name text, target_resource_kind text, target_resource_id uuid, target_parent_resource_id uuid, target_expected_size_bytes bigint, target_source_checksum_sha256 text, target_target_checksum_sha256 text) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.reactivate_ensemble(target_ensemble_id uuid) RETURNS TABLE(ensemble_id uuid, ensemble_status text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  actor_membership_id uuid;
begin
  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'ensemble_management_not_authorized' using errcode = '42501';
  end if;

  perform 1 from public.choir as organization
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
    and organization.status = 'active'

  for update;
  if not found then
    raise exception 'ensemble_organization_inactive' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.ensembles as ensemble
    where ensemble.id = target_ensemble_id
      and ensemble.status = 'archived'
  ) then
    raise exception 'ensemble_archived_not_found' using errcode = 'P0002';
  end if;

  select membership.id into actor_membership_id
  from public.organization_memberships as membership
  where membership.user_id = actor_user_id
    and membership.status = 'active'
    and membership.role in ('owner', 'admin');

  update public.ensembles as ensemble
  set status = 'active'
  where ensemble.id = target_ensemble_id;

  perform private.append_organization_audit_event(
    actor_user_id,
    actor_membership_id,
    'ensemble.reactivated',
    'ensemble',
    target_ensemble_id,
    '{}'::jsonb
  );

  return query select target_ensemble_id, 'active'::text;
end;
$$;

ALTER FUNCTION public.reactivate_ensemble(target_ensemble_id uuid) OWNER TO phase6_5h1_ensemble_management_owner;

CREATE FUNCTION public.reactivate_member_with_ensemble_assignments(target_membership_id uuid, target_ensemble_assignments jsonb DEFAULT NULL::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target public.organization_memberships%rowtype;
  assignments jsonb := target_ensemble_assignments;
begin
  select * into actor
  from private.control_plane_actor('membership_administration');
  select membership.* into target
  from public.organization_memberships as membership
  where membership.id = target_membership_id
  for update;
  if not found then
    raise exception 'membership_not_found' using errcode = 'P0002';
  end if;
  if target.status <> 'inactive' or target.role = 'owner'
     or target.user_id = actor.user_id then
    raise exception 'The membership cannot be reactivated' using errcode = '22023';
  end if;

  if assignments is null then
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'ensemble_id', ensemble_membership.ensemble_id,
          'voice_group_id', ensemble_membership.voice_group_id
        ) order by ensemble.sort_order, ensemble.id
      ),
      '[]'::jsonb
    ) into assignments
    from public.ensemble_memberships as ensemble_membership
    join public.ensembles as ensemble
      on ensemble.id = ensemble_membership.ensemble_id
     and ensemble.status = 'active'
    left join public.voice_groups as voice_group
      on voice_group.ensemble_id = ensemble_membership.ensemble_id
     and voice_group.id = ensemble_membership.voice_group_id
    where ensemble_membership.organization_membership_id = target.id
      and (
        ensemble_membership.voice_group_id is null
        or voice_group.is_active
      );
  end if;

  update public.organization_memberships as membership
  set status = 'active',
      approved_at = coalesce(membership.approved_at, pg_catalog.now()),
      approved_by = coalesce(membership.approved_by, actor.user_id),
      deactivated_at = null, deactivated_by = null, deactivation_reason = null
  where membership.id = target.id;

  perform private.replace_organization_member_ensemble_assignments(target.id, target.role, assignments
  );

  perform private.append_organization_audit_event(actor.user_id, actor.membership_id,
    'organization.membership_reactivated',
    'organization_membership', target.id,
    pg_catalog.jsonb_build_object('previous_status', target.status, 'status', 'active')
  );
end;
$$;

ALTER FUNCTION public.reactivate_member_with_ensemble_assignments(target_membership_id uuid, target_ensemble_assignments jsonb) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.read_calendar_subscription_feed(target_token_hash text) RETURNS TABLE(organization_name text, organization_locale text, organization_timezone text, event_kind text, event_id uuid, ensemble_name text, rehearsal_type text, title text, starts_at timestamp with time zone, ends_at timestamp with time zone, location text, description text, is_cancelled boolean, updated_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  subscription_record record;
  returned_count integer;
begin
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  select membership.id as membership_id,
         membership.role,
         settings.organization_name,
         settings.locale,
         settings.timezone
  into subscription_record
  from public.calendar_subscription_tokens as subscription
  join public.organization_memberships as membership
    on membership.id = subscription.organization_membership_id
  join public.choir as organization
    on true
  join public.organization_settings as settings
    on settings.id = organization.id
  where subscription.token_hash = target_token_hash
    and subscription.revoked_at is null
    and membership.status = 'active'
    and membership.role in ('owner', 'admin', 'member')
    and organization.status = 'active'

    and settings.is_active = true;

  if not found then
    return;
  end if;

  return query
  select feed.*
  from (
  select subscription_record.organization_name::text as organization_name,
         subscription_record.locale::text as organization_locale,
         subscription_record.timezone::text as organization_timezone,
         'rehearsal'::text as event_kind,
         rehearsal.id as event_id,
         ensemble.name as ensemble_name,
         rehearsal.type as rehearsal_type,
         null::text as title,
         rehearsal.starts_at as starts_at,
         rehearsal.ends_at as ends_at,
         rehearsal.location as location,
         null::text as description,
         rehearsal.is_cancelled as is_cancelled,
         rehearsal.updated_at as updated_at
  from public.rehearsals as rehearsal
  join public.ensembles as ensemble
    on ensemble.id = rehearsal.ensemble_id
   and ensemble.status = 'active'
  where rehearsal.member_hidden_at is null
    and rehearsal.starts_at >= now() - interval '90 days'
    and rehearsal.starts_at <= now() + interval '18 months'
    and (
      subscription_record.role in ('owner', 'admin')
      or exists (
        select 1
        from public.ensemble_memberships as ensemble_membership
        where ensemble_membership.organization_membership_id = subscription_record.membership_id
          and ensemble_membership.ensemble_id = rehearsal.ensemble_id
          and (
            rehearsal.audience_scope = 'all'
            or (
              rehearsal.audience_scope = 'selected'
              and ensemble_membership.voice_group_id is not null
              and exists (
                select 1
                from public.rehearsal_voice_groups as audience
                where audience.ensemble_id = rehearsal.ensemble_id
                  and audience.rehearsal_id = rehearsal.id
                  and audience.voice_group_id = ensemble_membership.voice_group_id
              )
            )
          )
      )
    )

  union all

  select subscription_record.organization_name::text,
         subscription_record.locale::text,
         subscription_record.timezone::text,
         'concert'::text,
         project.id,
         null::text,
         null::text,
         project.title,
         project.starts_at,
         null::timestamptz,
         project.location,
         project.description,
         false,
         coalesce(project.updated_at, project.created_at, project.starts_at)
  from public.projects as project
  where project.is_published = true
    and project.starts_at is not null
    and project.starts_at >= now() - interval '90 days'
    and project.starts_at <= now() + interval '18 months'

  union all

  select subscription_record.organization_name::text,
         subscription_record.locale::text,
         subscription_record.timezone::text,
         'calendar_event'::text,
         calendar_event.id,
         null::text,
         null::text,
         calendar_event.title,
         calendar_event.starts_at,
         calendar_event.ends_at,
         calendar_event.location,
         calendar_event.description,
         calendar_event.is_cancelled,
         coalesce(
           calendar_event.updated_at,
           calendar_event.created_at,
           calendar_event.starts_at
         )
  from public.calendar_events as calendar_event
  where calendar_event.visibility = 'members'
    and calendar_event.member_hidden_at is null
    and calendar_event.starts_at >= now() - interval '90 days'
    and calendar_event.starts_at <= now() + interval '18 months'
  ) as feed
  order by feed.starts_at, feed.event_kind, feed.event_id;

  get diagnostics returned_count = row_count;
  if returned_count = 0 then
    return query select
      subscription_record.organization_name::text,
      subscription_record.locale::text,
      subscription_record.timezone::text,
      null::text,
      null::uuid,
      null::text,
      null::text,
      null::text,
      null::timestamptz,
      null::timestamptz,
      null::text,
      null::text,
      null::boolean,
      null::timestamptz;
  end if;
end;
$_$;

ALTER FUNCTION public.read_calendar_subscription_feed(target_token_hash text) OWNER TO phase3_control_plane_owner;

COMMENT ON FUNCTION public.read_calendar_subscription_feed(target_token_hash text) IS 'Service-only bounded projection of current member-visible calendar data for one active bearer hash.';

CREATE FUNCTION public.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return private.record_auth_identity_deletion_result(
    target_user_id,
    target_claim_token,
    target_outcome,
    target_reason_code
  );
end;
$$;

ALTER FUNCTION public.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION public.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text) IS 'Service-only recording of the outcome of an identity deletion job.';

CREATE FUNCTION public.record_meaningful_activity(target_activity_type text, target_resource_type text DEFAULT NULL::text, target_resource_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  target_piece_id uuid;
begin
  case target_activity_type
    when 'practice_piece_opened', 'interactive_score_opened' then
      if not private.can_read_piece(
        target_resource_id
      ) then
        raise exception 'Piece is not available in an accessible Ensemble'
          using errcode = '42501';
      end if;
    when 'practice_notes_viewed' then
      if target_resource_type = 'practice_notes'
         and not private.can_read_piece(
           target_resource_id
         ) then
        raise exception 'Piece notes are not available in an accessible Ensemble'
          using errcode = '42501';
      end if;
    when 'assignment_opened', 'assignment_completed' then
      if not exists (
        select 1
        from public.practice_assignments as assignment
        where assignment.id = target_resource_id
          and private.can_read_practice_assignment(
            assignment.ensemble_id,
            assignment.id
          )
      ) then
        raise exception 'Practice Assignment is not available in the exact Ensemble'
          using errcode = '42501';
      end if;
    when 'sheet_music_opened' then
      select file.piece_id into target_piece_id
      from public.piece_files as file
      where file.id = target_resource_id;
      if target_piece_id is null
         or not private.can_read_piece_file(
           target_piece_id,
           target_resource_id
         ) then
        raise exception 'Piece file is not available in an accessible Ensemble'
          using errcode = '42501';
      end if;
    when 'reference_recording_played' then
      select recording.piece_id into target_piece_id
      from public.piece_reference_recordings as recording
      where recording.id = target_resource_id;
      if target_piece_id is null
         or not private.can_read_piece(
           target_piece_id
         ) then
        raise exception 'Reference recording is not available in an accessible Ensemble'
          using errcode = '42501';
      end if;
    when 'concert_detail_viewed' then
      if not private.can_read_project(
        target_resource_id
      ) then
        raise exception 'Concert is not available through an accessible Ensemble'
          using errcode = '42501';
      end if;
    else
      null;
  end case;

  perform private.record_meaningful_activity(
    target_activity_type,
    target_resource_type,
    target_resource_id
  );
end;
$$;

ALTER FUNCTION public.record_meaningful_activity(target_activity_type text, target_resource_type text, target_resource_id uuid) OWNER TO postgres;

CREATE FUNCTION public.release_storage_object_upload(target_bucket_id text, target_object_name text, target_reservation_token uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_id uuid := private.current_auth_user_id();
  binding private.storage_object_bindings%rowtype;
begin
  if actor_id is null or not private.has_org_capability('content_management'
  ) then
    raise exception 'Storage release denied' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('00000000-0000-0000-0000-000000000001'::uuid::text, 0)
  );
  select candidate.* into binding
  from private.storage_object_bindings as candidate
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name
    and candidate.reservation_token = target_reservation_token
    and candidate.reserved_by = actor_id
  for update;
  if not found then
    raise exception 'invalid_upload_reservation' using errcode = '42501';
  end if;
  if exists (
    select 1 from storage.objects
    where bucket_id = target_bucket_id and name = target_object_name
  ) or (binding.resource_id is not null and
    private.storage_binding_reference_exists(
      binding.bucket_id, binding.object_name,
      binding.resource_kind, binding.resource_id
    )) then
    raise exception 'Storage reservation cannot be released'
      using errcode = '42501';
  end if;
  if binding.state in ('released', 'expired', 'retired') then
    return true;
  end if;
  if binding.state <> 'cleanup' then
    raise exception 'upload_reservation_no_longer_active'
      using errcode = '42501';
  end if;

  update private.storage_object_bindings as candidate
  set state = case when candidate.resource_id is null
        then 'released' else 'retired' end,
      cleanup_authorized_by = null,
      cleanup_authorized_generation = null,
      cleanup_authorized_at = null,
      cleanup_authorization_expires_at = null,
      updated_at = pg_catalog.clock_timestamp()
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name;
  return true;
end;
$$;

ALTER FUNCTION public.release_storage_object_upload(target_bucket_id text, target_object_name text, target_reservation_token uuid) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.remove_organization_member(target_membership_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target_snapshot public.organization_memberships%rowtype;
  target public.organization_memberships%rowtype;
  candidate_invitation record;
  matching_invitation_count bigint := 0;
  matching_invitation_id uuid;
  attendance_anonymized bigint := 0;
  activity_deleted bigint := 0;
  invitation_pii_redacted bigint := 0;
begin
  select * into actor
  from private.control_plane_actor(
    'membership_administration'
  );

  select membership.* into target_snapshot
  from public.organization_memberships as membership
  where membership.id = target_membership_id;

  if not found then
    raise exception 'Membership was not found' using errcode = 'P0002';
  end if;

  if target_snapshot.role = 'owner' then
    raise exception 'Owner status changes require the ownership path'
      using errcode = '42501';
  end if;

  if target_snapshot.user_id = actor.user_id then
    raise exception 'Administrators cannot remove their own membership'
      using errcode = '42501';
  end if;

  for candidate_invitation in
    select invitation.id
    from public.choir_invitations as invitation
    where invitation.accepted_at is null
      and invitation.cancelled_at is null
      and (
        invitation.auth_user_id = target_snapshot.user_id
        or (
          target_snapshot.email_normalized is not null
          and invitation.email_normalized = target_snapshot.email_normalized
        )
      )
    order by invitation.id
    for update
  loop
    matching_invitation_count := matching_invitation_count + 1;
    matching_invitation_id := candidate_invitation.id;
  end loop;

  select membership.* into target
  from public.organization_memberships as membership
  where membership.id = target_membership_id
  for update;

  if not found then
    raise exception 'Membership was not found' using errcode = 'P0002';
  end if;

  if target.user_id is distinct from target_snapshot.user_id
     or target.email_normalized is distinct from target_snapshot.email_normalized then
    raise exception 'Membership identity changed during invitation decision'
      using errcode = '40001';
  end if;

  if target.role = 'owner' then
    raise exception 'Owner status changes require the ownership path'
      using errcode = '42501';
  end if;

  if target.user_id = actor.user_id then
    raise exception 'Administrators cannot remove their own membership'
      using errcode = '42501';
  end if;

  attendance_anonymized := private.anonymize_organization_member_attendance(
    target_membership_id,
    target.user_id
  );

  activity_deleted := private.delete_organization_member_activity(
    target.user_id
  );

  -- Preserve the existing validation/cleanup order even though the matching
  -- invitations were acquired before the membership row.
  if matching_invitation_count > 1 then
    raise exception 'invitation_lifecycle_conflict' using errcode = '23505';
  end if;

  if matching_invitation_count = 1 then
    update public.choir_invitations as invitation
    set cancelled_at = pg_catalog.now()
    where invitation.id = matching_invitation_id
      and invitation.accepted_at is null
      and invitation.cancelled_at is null;

    if not found then
      raise exception 'Invitation state changed during membership removal'
        using errcode = '40001';
    end if;

    perform private.append_organization_audit_event(
      actor.user_id,
      actor.membership_id,
      'organization.invitation_cancelled',
      'choir_invitation',
      matching_invitation_id,
      pg_catalog.jsonb_build_object(
        'failed_record', false,
        'membership_withdrawn', false,
        'cancelled_by_membership_removal', true
      )
    );
  end if;

  -- Preserve the current privacy contract: redact every retained invitation
  -- for this subject only after the matching open invitation has been closed.
  invitation_pii_redacted :=
    private.redact_subject_organization_invitation_pii(
      target.user_id,
      array[target.email_normalized]
    );

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'organization.membership_removed',
    'organization_membership',
    target_membership_id,
    pg_catalog.jsonb_build_object(
      'previous_status', target.status,
      'previous_role', target.role,
      'previous_account_setup_status', target.account_setup_status,
      'onboarding_method', target.onboarding_method,
      'voice_group_assigned', (
        select exists (
          select 1
          from public.ensemble_memberships as association
          where association.organization_membership_id = target.id
            and association.voice_group_id is not null
        )
      ),
      'invitations_cancelled', matching_invitation_count,
      'invitation_pii_redacted', invitation_pii_redacted,
      'membership_row_deleted', true,
      'attendance_rows_anonymized', attendance_anonymized,
      'activity_rows_deleted', activity_deleted
    )
  );

  delete from public.organization_memberships as membership
  where membership.id = target_membership_id;

  perform private.enqueue_auth_identity_evaluation(target.user_id);
end;
$$;

ALTER FUNCTION public.remove_organization_member(target_membership_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.remove_organization_membership_from_ensemble(target_ensemble_id uuid, target_organization_membership_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target public.ensemble_memberships%rowtype;
begin
  select * into actor
  from private.control_plane_actor(
    'membership_administration'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Ensemble membership removal requires an active Ensemble'
      using errcode = '23514';
  end if;

  delete from public.ensemble_memberships as ensemble_membership
  where ensemble_membership.ensemble_id = target_ensemble_id
    and ensemble_membership.organization_membership_id =
      target_organization_membership_id
  returning ensemble_membership.* into target;

  if not found then
    raise exception 'Ensemble membership was not found' using errcode = 'P0002';
  end if;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.membership_removed',
    'ensemble_membership',
    target.id,
    pg_catalog.jsonb_build_object(
      'ensemble_id', target_ensemble_id,
      'organization_membership_id', target_organization_membership_id,
      'voice_group_id', target.voice_group_id
    )
  );
end;
$$;

ALTER FUNCTION public.remove_organization_membership_from_ensemble(target_ensemble_id uuid, target_organization_membership_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.reorder_ensemble_pieces(target_ensemble_id uuid, ordered_piece_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Piece ordering requires an active Ensemble'
      using errcode = '23514';
  end if;

  if ordered_piece_ids is null
     or pg_catalog.cardinality(ordered_piece_ids) <> (
       select count(distinct input.id)
       from pg_catalog.unnest(ordered_piece_ids) as input(id)
     )
     or exists (
       select input.id
       from pg_catalog.unnest(ordered_piece_ids) as input(id)
       left join public.ensemble_pieces as association
         on association.ensemble_id = target_ensemble_id
        and association.piece_id = input.id
        and association.status = 'active'
       where association.id is null
     )
     or exists (
       select association.piece_id
       from public.ensemble_pieces as association
       left join pg_catalog.unnest(ordered_piece_ids) as input(id)
         on input.id = association.piece_id
       where association.ensemble_id = target_ensemble_id
         and association.status = 'active'
         and input.id is null
     ) then
    raise exception 'Piece order does not match active Ensemble repertoire'
      using errcode = '22023';
  end if;

  update public.ensemble_pieces as association
  set sort_order = ordered.position::integer * 10
  from pg_catalog.unnest(ordered_piece_ids)
    with ordinality as ordered(piece_id, position)
  where association.ensemble_id = target_ensemble_id
    and association.piece_id = ordered.piece_id
    and association.status = 'active';

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.pieces_reordered',
    'ensemble',
    target_ensemble_id,
    pg_catalog.jsonb_build_object(
      'piece_ids', to_jsonb(ordered_piece_ids)
    )
  );
end;
$$;

ALTER FUNCTION public.reorder_ensemble_pieces(target_ensemble_id uuid, ordered_piece_ids uuid[]) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.reorder_ensemble_voice_groups(target_ensemble_id uuid, ordered_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
begin
  select * into actor
  from private.control_plane_actor(
    'voice_groups_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Voice Group ordering requires an active Ensemble'
      using errcode = '23514';
  end if;

  if ordered_ids is null
    or pg_catalog.cardinality(ordered_ids) <> (
      select count(distinct input.id)
      from pg_catalog.unnest(ordered_ids) as input(id)
    )
    or exists (
      select input.id
      from pg_catalog.unnest(ordered_ids) as input(id)
      left join public.voice_groups as voice_group
        on voice_group.ensemble_id = target_ensemble_id
       and voice_group.id = input.id
      where voice_group.id is null
    )
    or exists (
      select voice_group.id
      from public.voice_groups as voice_group
      left join pg_catalog.unnest(ordered_ids) as input(id)
        on input.id = voice_group.id
      where voice_group.ensemble_id = target_ensemble_id
        and input.id is null
    ) then
    raise exception 'Voice group order does not match the Ensemble';
  end if;

  update public.voice_groups as voice_group
  set sort_order = ordered.position::int * 10
  from pg_catalog.unnest(ordered_ids) with ordinality as ordered(id, position)
  where voice_group.ensemble_id = target_ensemble_id
    and voice_group.id = ordered.id;
end;
$$;

ALTER FUNCTION public.reorder_ensemble_voice_groups(target_ensemble_id uuid, ordered_ids uuid[]) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.reorder_ensembles(target_status text, target_ensemble_ids uuid[]) RETURNS TABLE(ensemble_id uuid, ensemble_sort_order integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  actor_membership_id uuid;
  expected_count bigint;
begin
  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'ensemble_management_not_authorized' using errcode = '42501';
  end if;
  if target_status not in ('active', 'archived')
     or coalesce(pg_catalog.cardinality(target_ensemble_ids), 0) = 0 then
    raise exception 'ensemble_reorder_invalid' using errcode = '22023';
  end if;

  perform 1 from public.choir as organization
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
    and organization.status = 'active'

  for update;
  if not found then
    raise exception 'ensemble_organization_inactive' using errcode = '42501';
  end if;

  select pg_catalog.count(*) into expected_count
  from public.ensembles as ensemble
  where ensemble.status = target_status;

  if expected_count <> pg_catalog.cardinality(target_ensemble_ids)
     or expected_count <> (
       select pg_catalog.count(distinct requested.id)
       from pg_catalog.unnest(target_ensemble_ids) as requested(id)
     )
     or exists (
       select 1
       from pg_catalog.unnest(target_ensemble_ids) as requested(id)
       left join public.ensembles as ensemble
         on ensemble.id = requested.id
        and ensemble.status = target_status
       where ensemble.id is null
     ) then
    raise exception 'ensemble_reorder_conflict' using errcode = '40001';
  end if;

  select membership.id into actor_membership_id
  from public.organization_memberships as membership
  where membership.user_id = actor_user_id
    and membership.status = 'active'
    and membership.role in ('owner', 'admin');

  update public.ensembles as ensemble
  set sort_order = requested.ordinality::integer * 10
  from pg_catalog.unnest(target_ensemble_ids) with ordinality
    as requested(id, ordinality)
  where ensemble.id = requested.id
    and ensemble.status = target_status;

  perform private.append_organization_audit_event(
    actor_user_id,
    actor_membership_id,
    'ensemble.reordered',
    'organization',
    '00000000-0000-0000-0000-000000000001'::uuid,
    pg_catalog.jsonb_build_object(
      'status', target_status,
      'ensemble_ids', target_ensemble_ids
    )
  );

  return query
  select ensemble.id, ensemble.sort_order
  from public.ensembles as ensemble
  where ensemble.status = target_status
  order by ensemble.sort_order, ensemble.name, ensemble.id;
end;
$$;

ALTER FUNCTION public.reorder_ensembles(target_status text, target_ensemble_ids uuid[]) OWNER TO phase6_5h1_ensemble_management_owner;

CREATE FUNCTION public.reorder_learning_resources(target_category text, ordered_ids uuid[]) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin

  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  if target_category is null
    or ordered_ids is null
    or cardinality(ordered_ids) <> (
      select count(distinct input.id)
      from pg_catalog.unnest(ordered_ids) as input(id)
    )
    or exists (
      select input.id
      from pg_catalog.unnest(ordered_ids) as input(id)
      left join public.learning_resources as resource
        on resource.id = input.id
       and resource.category = target_category
      where resource.id is null
    )
    or exists (
      select resource.id
      from public.learning_resources as resource
      left join pg_catalog.unnest(ordered_ids) as input(id)
        on input.id = resource.id
      where resource.category = target_category
        and input.id is null
    )
  then
    raise exception 'Learning resource order does not match the organization category'
      using errcode = '22023';
  end if;

  update public.learning_resources as resource
  set sort_order = ordered.position::int * 10
  from pg_catalog.unnest(ordered_ids) with ordinality as ordered(id, position)
  where resource.id = ordered.id
    and resource.category = target_category;
end;
$$;

ALTER FUNCTION public.reorder_learning_resources(target_category text, ordered_ids uuid[]) OWNER TO postgres;

CREATE FUNCTION public.reorder_piece_files(target_piece_id uuid, target_file_type text, ordered_ids uuid[]) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin

  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  if target_piece_id is null
    or target_file_type is null
    or ordered_ids is null
    or cardinality(ordered_ids) <> (
      select count(distinct input.id)
      from pg_catalog.unnest(ordered_ids) as input(id)
    )
    or not exists (
      select 1
      from public.pieces as piece
      where piece.id = target_piece_id
    )
    or exists (
      select input.id
      from pg_catalog.unnest(ordered_ids) as input(id)
      left join public.piece_files as file
        on file.id = input.id
       and file.piece_id = target_piece_id
       and file.file_type = target_file_type
      where file.id is null
    )
    or exists (
      select file.id
      from public.piece_files as file
      left join pg_catalog.unnest(ordered_ids) as input(id)
        on input.id = file.id
      where file.piece_id = target_piece_id
        and file.file_type = target_file_type
        and input.id is null
    )
  then
    raise exception 'Piece file order does not match the organization piece section'
      using errcode = '22023';
  end if;

  update public.piece_files as file
  set sort_order = ordered.position::int * 10
  from pg_catalog.unnest(ordered_ids) with ordinality as ordered(id, position)
  where file.id = ordered.id
    and file.piece_id = target_piece_id
    and file.file_type = target_file_type;
end;
$$;

ALTER FUNCTION public.reorder_piece_files(target_piece_id uuid, target_file_type text, ordered_ids uuid[]) OWNER TO postgres;

CREATE FUNCTION public.reorder_piece_reference_recordings(target_piece_id uuid, ordered_ids uuid[]) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin

  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  if target_piece_id is null
    or ordered_ids is null
    or cardinality(ordered_ids) <> (
      select count(distinct input.id)
      from pg_catalog.unnest(ordered_ids) as input(id)
    )
    or not exists (
      select 1
      from public.pieces as piece
      where piece.id = target_piece_id
    )
    or exists (
      select input.id
      from pg_catalog.unnest(ordered_ids) as input(id)
      left join public.piece_reference_recordings as recording
        on recording.id = input.id
       and recording.piece_id = target_piece_id
      where recording.id is null
    )
    or exists (
      select recording.id
      from public.piece_reference_recordings as recording
      left join pg_catalog.unnest(ordered_ids) as input(id)
        on input.id = recording.id
      where recording.piece_id = target_piece_id
        and input.id is null
    )
  then
    raise exception 'Reference recording order does not match the organization piece'
      using errcode = '22023';
  end if;

  update public.piece_reference_recordings as recording
  set sort_order = ordered.position::int * 10
  from pg_catalog.unnest(ordered_ids) with ordinality as ordered(id, position)
  where recording.id = ordered.id
    and recording.piece_id = target_piece_id;
end;
$$;

ALTER FUNCTION public.reorder_piece_reference_recordings(target_piece_id uuid, ordered_ids uuid[]) OWNER TO postgres;

CREATE FUNCTION public.replace_concert_program(target_concert_id uuid, target_items jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  item_count integer;
begin
  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'Concert program management is not allowed'
      using errcode = '42501';
  end if;

  if target_items is null
     or pg_catalog.jsonb_typeof(target_items) <> 'array' then
    raise exception 'Concert program must be an array'
      using errcode = '22023';
  end if;

  item_count := pg_catalog.jsonb_array_length(target_items);
  if item_count > 500 then
    raise exception 'Concert program is too large'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.projects as concert
    where concert.id = target_concert_id
  ) then
    raise exception 'Concert was not found'
      using errcode = 'P0002';
  end if;

  delete from public.concert_program_items as item
  where item.concert_id = target_concert_id;

  insert into public.concert_program_items (
    id,
    concert_id,
    item_type,
    piece_id,
    title,
    sort_order,
    is_encore
  )
  select
    coalesce(input.id, gen_random_uuid()),
    target_concert_id,
    input.item_type,
    input.piece_id,
    nullif(pg_catalog.btrim(input.title), ''),
    input.ordinality::integer * 10,
    coalesce(input.is_encore, false)
  from rows from (
    pg_catalog.jsonb_to_recordset(target_items) as (
      id uuid,
      item_type text,
      piece_id uuid,
      title text,
      is_encore boolean
    )
  ) with ordinality as input(id, item_type, piece_id, title, is_encore, ordinality);

  -- The repertoire projection stores one link per Piece at its first position.
  delete from public.project_pieces as link
  where link.project_id = target_concert_id;

  insert into public.project_pieces (
    project_id,
    piece_id,
    sort_order
  )
  select distinct on (item.piece_id)
    item.concert_id,
    item.piece_id,
    item.sort_order
  from public.concert_program_items as item
  where item.concert_id = target_concert_id
    and item.item_type = 'piece'
  order by item.piece_id, item.sort_order, item.id;
end;
$$;

ALTER FUNCTION public.replace_concert_program(target_concert_id uuid, target_items jsonb) OWNER TO postgres;

CREATE FUNCTION public.request_account_deletion() RETURNS TABLE(outcome text, blocking_reason text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  actor_email text;
  membership public.organization_memberships%rowtype;
  invitation record;
  anonymized_total bigint := 0;
  activity_total bigint := 0;
  invitation_total integer := 0;
  removed_profiles bigint;
  redacted_invitations bigint;
begin
  if actor_user_id is null then
    raise exception 'Account deletion requires an authenticated account' using errcode = '42501';
  end if;

  perform private.lock_account_invitations();
  select member.* into membership
  from public.organization_memberships member
  where member.user_id = actor_user_id
  for update;

  if membership.role = 'owner' and membership.status = 'active' then
    perform 1 from public.choir for update;
    if not exists (
      select 1 from public.organization_memberships other_owner
      where other_owner.user_id <> actor_user_id
        and other_owner.role = 'owner' and other_owner.status = 'active'
    ) then
      return query select 'blocked'::text, 'sole_owner'::text;
      return;
    end if;
  end if;

  actor_email := private.self_account_deletion_email(actor_user_id);
  if membership.id is not null then
    anonymized_total := private.anonymize_organization_member_attendance(membership.id, actor_user_id);
    activity_total := private.delete_organization_member_activity(actor_user_id);
  end if;

  -- Close incoming invitations even for a recipient who has no membership.
  -- Invitations the person sent survive with their attribution set to NULL.
  for invitation in
    select i.id from public.choir_invitations i
    where i.accepted_at is null and i.cancelled_at is null
      and (i.auth_user_id = actor_user_id or (
        i.pii_redacted_at is null and i.email_normalized in (actor_email, membership.email_normalized)
      ))
    order by i.id for update
  loop
    update public.choir_invitations set cancelled_at = pg_catalog.now()
    where id = invitation.id and accepted_at is null and cancelled_at is null;
    perform private.append_organization_audit_event(
      case when membership.id is not null then actor_user_id end,
      membership.id, 'organization.invitation_cancelled', 'choir_invitation', invitation.id,
      pg_catalog.jsonb_build_object('failed_record', false, 'membership_withdrawn', false,
        'cancelled_by_account_deletion', true)
    );
    invitation_total := invitation_total + 1;
  end loop;

  redacted_invitations := private.redact_subject_organization_invitation_pii(
    actor_user_id, array[membership.email_normalized, actor_email]
  );
  if membership.id is not null then
    perform private.append_organization_audit_event(
      actor_user_id, membership.id, 'organization.membership_removed', 'organization_membership', membership.id,
      pg_catalog.jsonb_build_object(
        'previous_status', membership.status, 'previous_role', membership.role,
        'previous_account_setup_status', membership.account_setup_status,
        'onboarding_method', membership.onboarding_method,
        'voice_group_assigned', exists(select from public.ensemble_memberships association
          where association.organization_membership_id = membership.id and association.voice_group_id is not null),
        'membership_row_deleted', true, 'self_account_deletion', true, 'invitation_pii_redacted', redacted_invitations
      )
    );
    delete from public.organization_memberships where id = membership.id and user_id = actor_user_id;
  end if;

  removed_profiles := private.delete_profile_projection(actor_user_id);
  perform private.record_self_account_deletion_request(actor_user_id, pg_catalog.jsonb_build_object(
    'memberships_removed', (membership.id is not null)::integer,
    'attendance_rows_anonymized', anonymized_total, 'activity_rows_deleted', activity_total,
    'invitations_closed', invitation_total, 'profile_rows_removed', removed_profiles
  ));
  perform private.enqueue_auth_identity_evaluation(actor_user_id);
  return query select 'account_deletion_requested'::text, null::text;
end;
$$;

ALTER FUNCTION public.request_account_deletion() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.reserve_concert_recording_storage_upload(target_project_id uuid, target_recording_id uuid, target_object_name text, target_reserved_size_bytes bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_id uuid := private.current_auth_user_id();
begin
  if actor_id is null or not private.has_org_capability('content_management'
  ) then
    raise exception 'Storage reservation denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.projects
    where id = target_project_id
  ) or not private.is_valid_new_storage_object_name(
    'concert-recordings', target_object_name, 'concert_recording'
  ) or not private.storage_binding_identity_is_consistent(
    'concert-recordings', target_object_name,
    'concert_recording', target_recording_id
  ) then
    raise exception 'invalid_upload_reservation' using errcode = '22023';
  end if;

  return private.create_storage_reservation('concert-recordings', target_object_name,
    'concert_recording', target_reserved_size_bytes, actor_id
  );
end;
$$;

ALTER FUNCTION public.reserve_concert_recording_storage_upload(target_project_id uuid, target_recording_id uuid, target_object_name text, target_reserved_size_bytes bigint) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.reserve_learning_resource_storage_upload(target_learning_resource_id uuid, target_resource_kind text, target_object_name text, target_reserved_size_bytes bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_id uuid := private.current_auth_user_id();
begin
  if actor_id is null or not private.has_org_capability('content_management'
  ) then
    raise exception 'Storage reservation denied' using errcode = '42501';
  end if;
  if target_resource_kind not in (
    'learning_resource_pdf', 'learning_resource_musicxml',
    'learning_resource_audio'
  ) or private.classify_private_storage_object_name(
    'choir-files', target_object_name, target_resource_kind
  ) <> 'managed' or not private.storage_binding_identity_is_consistent(
    'choir-files', target_object_name,
    target_resource_kind, target_learning_resource_id
  ) then
    raise exception 'invalid_upload_reservation' using errcode = '22023';
  end if;

  return private.create_storage_reservation('choir-files', target_object_name,
    target_resource_kind, target_reserved_size_bytes, actor_id
  );
end;
$$;

ALTER FUNCTION public.reserve_learning_resource_storage_upload(target_learning_resource_id uuid, target_resource_kind text, target_object_name text, target_reserved_size_bytes bigint) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.reserve_storage_object_upload(target_bucket_id text, target_object_name text, target_resource_kind text, target_reserved_size_bytes bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_id uuid := private.current_auth_user_id();
  parsed_parent_resource_id uuid;
  parsed_resource_id uuid;
begin
  if actor_id is null or not private.has_org_capability('content_management'
  ) then
    raise exception 'Storage reservation denied' using errcode = '42501';
  end if;
  if target_resource_kind not in ('piece_file', 'piece_reference_recording')
     or not private.is_valid_new_storage_object_name(
       target_bucket_id, target_object_name, target_resource_kind
     )
     or not private.storage_binding_identity_is_consistent(
       target_bucket_id, target_object_name,
       target_resource_kind, null
     ) then
    raise exception 'invalid_upload_reservation' using errcode = '22023';
  end if;

  parsed_parent_resource_id := private.storage_object_parent_resource_id(
    target_bucket_id, target_object_name, target_resource_kind
  );
  parsed_resource_id := private.storage_object_resource_id(
    target_bucket_id, target_object_name, target_resource_kind
  );
  if not exists (
    select 1 from public.pieces as piece
    where piece.id = parsed_parent_resource_id
  ) then
    raise exception 'Storage key piece mismatch' using errcode = '23514';
  end if;
  if target_resource_kind = 'piece_file' and exists (
    select 1 from public.piece_files where id = parsed_resource_id
  ) and not exists (
    select 1 from public.piece_files
    where id = parsed_resource_id
      and piece_id = parsed_parent_resource_id
  ) then
    raise exception 'Storage key resource mismatch' using errcode = '23514';
  end if;
  if target_resource_kind = 'piece_reference_recording' and exists (
    select 1 from public.piece_reference_recordings
    where id = parsed_resource_id
  ) and not exists (
    select 1 from public.piece_reference_recordings
    where id = parsed_resource_id
      and piece_id = parsed_parent_resource_id
  ) then
    raise exception 'Storage key resource mismatch' using errcode = '23514';
  end if;

  return private.create_storage_reservation(target_bucket_id, target_object_name,
    target_resource_kind, target_reserved_size_bytes, actor_id
  );
end;
$$;

ALTER FUNCTION public.reserve_storage_object_upload(target_bucket_id text, target_object_name text, target_resource_kind text, target_reserved_size_bytes bigint) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.retire_storage_object_binding(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_id uuid := private.current_auth_user_id();
  retired_count integer;
begin
  if actor_id is null
     or not private.has_org_capability(
       'content_management'
     ) then
    raise exception using errcode = '42501', message = 'Storage binding retirement denied';
  end if;

  update private.storage_object_bindings as binding
  set state = case when binding.resource_id is null then 'released' else 'retired' end,
      cleanup_authorized_by = null,
      cleanup_authorized_generation = null,
      cleanup_authorized_at = null,
      cleanup_authorization_expires_at = null,
      updated_at = pg_catalog.clock_timestamp()
  where binding.bucket_id = target_bucket_id
    and binding.object_name = target_object_name
    and binding.state = 'cleanup'
    and binding.cleanup_token = target_cleanup_token
    and binding.cleanup_generation = target_cleanup_generation
    and binding.cleanup_authorized_by = actor_id
    and binding.cleanup_authorized_generation = binding.cleanup_generation
    and binding.cleanup_authorized_at >= binding.cleanup_requested_at
    and binding.cleanup_authorization_expires_at > pg_catalog.clock_timestamp()
    and private.storage_binding_reference_count(
      binding.bucket_id,
      binding.object_name
    ) = 0
    and not exists (
      select 1 from storage.objects
      where bucket_id = target_bucket_id and name = target_object_name
    );
  get diagnostics retired_count = row_count;

  if retired_count = 1 then return true; end if;

  if exists (
    select 1
    from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
      and binding.state in ('released', 'retired')
      and binding.cleanup_token = target_cleanup_token
      and binding.cleanup_generation = target_cleanup_generation
      and private.storage_binding_reference_count(
        binding.bucket_id,
        binding.object_name
      ) = 0
      and not exists (
        select 1 from storage.objects
        where bucket_id = target_bucket_id and name = target_object_name
      )
  ) then
    return true;
  end if;

  raise exception using errcode = '42501', message = 'Storage binding cannot be retired';
end;
$$;

ALTER FUNCTION public.retire_storage_object_binding(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return private.revalidate_auth_identity_deletion_claim(
    target_user_id,
    target_claim_token
  );
end;
$$;

ALTER FUNCTION public.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) OWNER TO choirspace_identity_owner;

COMMENT ON FUNCTION public.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) IS 'Service-only confirmation that the claimed identity is still eligible for deletion.';

CREATE FUNCTION public.revoke_calendar_subscription_token(target_membership_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_id uuid := private.current_auth_user_id();
  changed_count integer;
begin
  if requester_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1
    from public.choir as organization
    join public.organization_settings as settings
      on settings.id = organization.id
     and settings.is_active = true
    join public.organization_memberships as membership
      on TRUE
    where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
      and organization.status = 'active'

      and membership.id = target_membership_id
      and membership.user_id = requester_id
      and membership.status = 'active'
      and private.membership_setup_allows_access(
        membership.onboarding_method,
        membership.account_setup_status
      )
      and membership.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'Active calendar membership was not found'
      using errcode = '42501';
  end if;

  update public.calendar_subscription_tokens
  set revoked_at = pg_catalog.now()
  where organization_membership_id = target_membership_id
    and revoked_at is null;

  get diagnostics changed_count = row_count;
  return changed_count = 1;
end;
$$;

ALTER FUNCTION public.revoke_calendar_subscription_token(target_membership_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.rollback_bulk_playback_set(target_playback_set_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.control_plane_actor(
    'content_management'
  );

  if not exists (
    select 1 from public.playback_sets as playback_set
    where playback_set.id = target_playback_set_id
  ) then
    return false;
  end if;

  delete from public.piece_files as file
  where file.id in (
      select track.piece_file_id
      from public.playback_tracks as track
      where track.playback_set_id = target_playback_set_id
    );

  delete from public.playback_sets as playback_set
  where playback_set.id = target_playback_set_id;

  return true;
end;
$$;

ALTER FUNCTION public.rollback_bulk_playback_set(target_playback_set_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.rollback_storage_historical_migration(target_source_entry_id text, target_source_checksum_sha256 text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  migration private.storage_historical_migrations%rowtype;
  changed_count integer;
begin
  select candidate.* into migration
  from private.storage_historical_migrations as candidate
  where candidate.source_entry_id = target_source_entry_id
  for update;

  if migration.id is null
     or migration.source_checksum_sha256 is distinct from target_source_checksum_sha256 then
    raise exception using errcode = '42501', message = 'Historical rollback checksum proof is invalid';
  end if;
  if migration.state = 'rolled_back' then
    return pg_catalog.jsonb_build_object(
      'migration_id', migration.id,
      'state', 'rolled_back',
      'result', 'already_rolled_back'
    );
  end if;
  if migration.state not in ('authoritative', 'verified')
     or private.storage_object_size_bytes(
       migration.source_bucket_id, migration.source_object_name
     ) is distinct from migration.expected_size_bytes
     or not private.storage_binding_reference_exists(
       migration.target_bucket_id,
       migration.target_object_name,
       migration.resource_kind,
       migration.resource_id
     ) then
    raise exception using errcode = '42501', message = 'Historical rollback revalidation failed';
  end if;

  update private.storage_object_bindings as source_binding
  set state = 'finalized',
      finalized_at = coalesce(source_binding.finalized_at, pg_catalog.clock_timestamp()),
      cleanup_token = null,
      cleanup_generation = 0,
      cleanup_requested_at = null,
      cleanup_authorized_by = null,
      cleanup_authorized_generation = null,
      cleanup_authorized_at = null,
      cleanup_authorization_expires_at = null,
      updated_at = pg_catalog.clock_timestamp()
  where source_binding.bucket_id = migration.source_bucket_id
    and source_binding.object_name = migration.source_object_name
    and source_binding.state = 'retired'
    and source_binding.is_legacy;
  if not found then
    raise exception using errcode = '42501', message = 'Historical rollback source binding is not retained';
  end if;

  changed_count := private.storage_historical_migration_switch_reference(
    migration,
    migration.target_object_name,
    migration.source_object_name
  );
  if changed_count <> 1 then
    raise exception using errcode = '42501', message = 'Historical rollback DB reference changed unexpectedly';
  end if;

  update private.storage_object_bindings as target_binding
  set state = 'retired',
      updated_at = pg_catalog.clock_timestamp()
  where target_binding.bucket_id = migration.target_bucket_id
    and target_binding.object_name = migration.target_object_name
    and target_binding.state in ('finalized', 'cleanup')
    and target_binding.historical_migration_id = migration.id;
  if not found then
    raise exception using errcode = '42501', message = 'Historical rollback target binding is not current';
  end if;

  update private.storage_historical_migrations as candidate
  set state = 'rolled_back',
      rolled_back_at = pg_catalog.clock_timestamp(),
      read_verified_at = null,
      updated_at = pg_catalog.clock_timestamp()
  where candidate.id = migration.id;

  return pg_catalog.jsonb_build_object(
    'migration_id', migration.id,
    'state', 'rolled_back',
    'result', 'authority_rolled_back'
  );
end;
$$;

ALTER FUNCTION public.rollback_storage_historical_migration(target_source_entry_id text, target_source_checksum_sha256 text) OWNER TO phase3_storage_owner;

COMMENT ON FUNCTION public.rollback_storage_historical_migration(target_source_entry_id text, target_source_checksum_sha256 text) IS 'Service-role-only Phase 5H authority rollback after the worker verifies retained/restored source bytes.';

CREATE FUNCTION public.run_calendar_retention_cleanup() RETURNS TABLE(archived_rehearsals bigint, archived_calendar_events bigint, hidden_rehearsals bigint, hidden_calendar_events bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  policy public.calendar_retention_policy%rowtype;
  mutation_at constant timestamp with time zone := pg_catalog.clock_timestamp();
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  select retention_policy.*
  into policy
  from public.calendar_retention_policy as retention_policy

  for update;

  if not found or policy.archive_before is null
     or policy.member_hide_before is null then
    raise exception 'The calendar retention policy is not available'
      using errcode = 'P0002';
  end if;

  update public.rehearsals as rehearsal
  set archived_at = mutation_at,
      archive_updated_at = mutation_at
  where rehearsal.archived_at is null
    and (
      rehearsal.ends_at < (policy.archive_before::timestamp at time zone 'UTC')
      or (
        rehearsal.ends_at is null
        and rehearsal.starts_at < (policy.archive_before::timestamp at time zone 'UTC')
      )
    );
  get diagnostics archived_rehearsals = row_count;

  update public.calendar_events as event
  set archived_at = mutation_at
  where event.archived_at is null
    and (
      event.ends_at < (policy.archive_before::timestamp at time zone 'UTC')
      or (
        event.ends_at is null
        and event.starts_at < (policy.archive_before::timestamp at time zone 'UTC')
      )
    );
  get diagnostics archived_calendar_events = row_count;

  update public.rehearsals as rehearsal
  set member_hidden_at = mutation_at
  where rehearsal.member_hidden_at is null
    and (
      rehearsal.ends_at < (policy.member_hide_before::timestamp at time zone 'UTC')
      or (
        rehearsal.ends_at is null
        and rehearsal.starts_at < (policy.member_hide_before::timestamp at time zone 'UTC')
      )
    );
  get diagnostics hidden_rehearsals = row_count;

  update public.calendar_events as event
  set member_hidden_at = mutation_at
  where event.member_hidden_at is null
    and (
      event.ends_at < (policy.member_hide_before::timestamp at time zone 'UTC')
      or (
        event.ends_at is null
        and event.starts_at < (policy.member_hide_before::timestamp at time zone 'UTC')
      )
    );
  get diagnostics hidden_calendar_events = row_count;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'calendar_retention.cleanup_run',
    'calendar_retention_policy',
    null,
    pg_catalog.jsonb_build_object(
      'archive_before', policy.archive_before,
      'member_hide_before', policy.member_hide_before,
      'archived_rehearsals', archived_rehearsals,
      'archived_calendar_events', archived_calendar_events,
      'hidden_rehearsals', hidden_rehearsals,
      'hidden_calendar_events', hidden_calendar_events
    )
  );

  return next;
end;
$$;

ALTER FUNCTION public.run_calendar_retention_cleanup() OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.save_calendar_retention_policy(target_archive_before date, target_member_hide_before date, target_admin_delete_before date) RETURNS TABLE(archive_before date, member_hide_before date, admin_delete_before date)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if target_archive_before is null or target_member_hide_before is null
     or target_member_hide_before > target_archive_before
     or (
       target_admin_delete_before is not null
       and target_admin_delete_before > target_member_hide_before
     ) then
    raise exception 'The calendar retention policy dates are invalid'
      using errcode = '22007';
  end if;

  insert into public.calendar_retention_policy as policy (
    id,
    archive_before,
    member_hide_before,
    admin_delete_before
  ) values (
    true,
    target_archive_before,
    target_member_hide_before,
    target_admin_delete_before
  )
  on conflict on constraint calendar_retention_policy_pkey do update
  set archive_before = excluded.archive_before,
      member_hide_before = excluded.member_hide_before,
      admin_delete_before = excluded.admin_delete_before;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'calendar_retention.policy_saved',
    'calendar_retention_policy',
    null,
    pg_catalog.jsonb_build_object(
      'archive_before', target_archive_before,
      'member_hide_before', target_member_hide_before,
      'admin_delete_before', target_admin_delete_before
    )
  );

  return query
  select policy.archive_before,
         policy.member_hide_before,
         policy.admin_delete_before
  from public.calendar_retention_policy as policy
  ;
end;
$$;

ALTER FUNCTION public.save_calendar_retention_policy(target_archive_before date, target_member_hide_before date, target_admin_delete_before date) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.save_calendar_subscription_token(target_membership_id uuid, target_user_id uuid, new_token_hash text, new_token_ciphertext text) RETURNS TABLE(created_at timestamp with time zone, last_rotated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  if new_token_hash is null
     or new_token_hash !~ '^[0-9a-f]{64}$'
     or new_token_ciphertext is null
     or char_length(new_token_ciphertext) not between 80 and 2048
     or new_token_ciphertext ~ '[[:space:]]' then
    raise exception 'Invalid calendar subscription token material'
      using errcode = '22023';
  end if;

  perform 1
  from public.choir as organization
  join public.organization_settings as settings
    on settings.id = organization.id
   and settings.is_active = true
  join public.organization_memberships as membership
    on TRUE
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
    and organization.status = 'active'

    and membership.id = target_membership_id
    and membership.user_id = target_user_id
    and membership.status = 'active'
    and membership.role in ('owner', 'admin', 'member')
  for update of membership;

  if not found then
    raise exception 'Active calendar membership was not found'
      using errcode = '42501';
  end if;

  return query
  insert into public.calendar_subscription_tokens as subscription (
    organization_membership_id,
    token_hash,
    token_ciphertext
  ) values (
    target_membership_id,
    new_token_hash,
    new_token_ciphertext
  )
  on conflict (organization_membership_id) do update
  set token_hash = excluded.token_hash,
      token_ciphertext = excluded.token_ciphertext,
      revoked_at = null,
      last_rotated_at = now()
  returning subscription.created_at, subscription.last_rotated_at;
end;
$_$;

ALTER FUNCTION public.save_calendar_subscription_token(target_membership_id uuid, target_user_id uuid, new_token_hash text, new_token_ciphertext text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.save_musicxml_part_mappings(target_piece_file_id uuid, target_source_revision text, target_mappings jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'MusicXML part mappings require content-management access';
  end if;

  if target_mappings is null or jsonb_typeof(target_mappings) <> 'array' then
    raise exception 'MusicXML part mappings must be a JSON array';
  end if;

  if jsonb_array_length(target_mappings) > 32 or octet_length(target_mappings::text) > 32768 then
    raise exception 'MusicXML mapping resource limit exceeded';
  end if;

  if not exists (
    select 1
    from public.piece_files as file
    join public.musicxml_playback_analyses as analysis
      on analysis.piece_file_id = file.id
     and analysis.source_revision = file.storage_path
    where file.id = target_piece_file_id
      and file.file_type = 'musicxml'
      and file.storage_path = target_source_revision
  ) then
    raise exception 'The current MusicXML analysis was not found';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(target_mappings) as mapping
    where jsonb_typeof(mapping) is distinct from 'object'
      or jsonb_typeof(mapping -> 'sourcePartId') is distinct from 'string'
      or char_length(btrim(mapping ->> 'sourcePartId')) not between 1 and 240
      or jsonb_typeof(mapping -> 'role') is distinct from 'string'
      or octet_length(mapping::text) > 1024
      or mapping ->> 'role' not in ('voice', 'accompaniment', 'other')
      or (
        mapping ->> 'role' = 'voice'
        and nullif(mapping ->> 'voiceGroupId', '') is null
      )
      or (
        mapping ->> 'role' in ('accompaniment', 'other')
        and nullif(mapping ->> 'voiceGroupId', '') is not null
      )
  ) then
    raise exception 'A MusicXML part mapping is invalid';
  end if;

  if exists (
    with detected as materialized (
      select part ->> 'sourcePartId' as source_part_id
      from public.musicxml_playback_analyses as analysis
      cross join jsonb_array_elements(analysis.detected_parts) as part
      where analysis.piece_file_id = target_piece_file_id
        and analysis.source_revision = target_source_revision
    )
    select 1
    from jsonb_array_elements(target_mappings) as mapping
    left join detected on detected.source_part_id = mapping ->> 'sourcePartId'
    where detected.source_part_id is null
  ) then
    raise exception 'A mapping references an unknown MusicXML source part';
  end if;

  delete from public.musicxml_part_mappings
  where piece_file_id = target_piece_file_id;

  insert into public.musicxml_part_mappings (
    piece_file_id,
    source_revision,
    source_part_id,
    role,
    voice_group_id
  )
  select
    target_piece_file_id,
    target_source_revision,
    mapping ->> 'sourcePartId',
    mapping ->> 'role',
    nullif(mapping ->> 'voiceGroupId', '')::uuid
  from jsonb_array_elements(target_mappings) as mapping;
end;
$$;

ALTER FUNCTION public.save_musicxml_part_mappings(target_piece_file_id uuid, target_source_revision text, target_mappings jsonb) OWNER TO postgres;

CREATE FUNCTION public.save_practice_assignment_with_audience(target_ensemble_id uuid, target_id uuid, target_title text, target_description text, target_due_at timestamp with time zone, target_piece_id uuid, target_rehearsal_id uuid, target_is_active boolean, target_audience_scope text, target_voice_group_ids uuid[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  saved_assignment_id uuid;
  normalized_voice_group_ids uuid[] := coalesce(
    target_voice_group_ids,
    array[]::uuid[]
  );
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Practice Assignments require an active exact Ensemble'
      using errcode = '23514';
  end if;

  if nullif(pg_catalog.btrim(target_title), '') is null
     or target_audience_scope not in ('all', 'selected')
     or (target_audience_scope = 'all' and cardinality(normalized_voice_group_ids) <> 0)
     or (target_audience_scope = 'selected' and cardinality(normalized_voice_group_ids) = 0)
     or cardinality(normalized_voice_group_ids) <> (
       select count(distinct selected.id)
       from pg_catalog.unnest(normalized_voice_group_ids) as selected(id)
     ) then
    raise exception 'Practice Assignment input or audience is invalid'
      using errcode = '23514';
  end if;

  if target_piece_id is not null and not exists (
    select 1
    from public.ensemble_pieces as association
    where association.ensemble_id = target_ensemble_id
      and association.piece_id = target_piece_id
      and association.status = 'active'
  ) then
    raise exception 'Practice Assignment Piece requires active exact-Ensemble repertoire'
      using errcode = '23514';
  end if;

  if target_rehearsal_id is not null and not exists (
    select 1
    from public.rehearsals as rehearsal
    where rehearsal.ensemble_id = target_ensemble_id
      and rehearsal.id = target_rehearsal_id
  ) then
    raise exception 'Practice Assignment Rehearsal must belong to the exact Ensemble'
      using errcode = '23514';
  end if;

  if exists (
    select selected.id
    from pg_catalog.unnest(normalized_voice_group_ids) as selected(id)
    left join public.voice_groups as voice_group
      on voice_group.ensemble_id = target_ensemble_id
     and voice_group.id = selected.id
    left join public.practice_assignment_voice_groups as existing_audience
      on existing_audience.ensemble_id = target_ensemble_id
     and existing_audience.practice_assignment_id = target_id
     and existing_audience.voice_group_id = selected.id
    where selected.id is null
       or voice_group.id is null
       or (
         voice_group.is_active = false
         and existing_audience.voice_group_id is null
       )
  ) then
    raise exception 'Practice Assignment Voice Groups must be active in the exact Ensemble'
      using errcode = '23514';
  end if;

  if target_id is null then
    insert into public.practice_assignments (
      ensemble_id,
      piece_id,
      rehearsal_id,
      title,
      description,
      due_at,
      audience_scope,
      is_active
    ) values (
      target_ensemble_id,
      target_piece_id,
      target_rehearsal_id,
      pg_catalog.btrim(target_title),
      nullif(pg_catalog.btrim(coalesce(target_description, '')), ''),
      target_due_at,
      target_audience_scope,
      coalesce(target_is_active, true)
    )
    returning id into saved_assignment_id;
  else
    update public.practice_assignments as assignment
    set piece_id = target_piece_id,
        rehearsal_id = target_rehearsal_id,
        title = pg_catalog.btrim(target_title),
        description = nullif(
          pg_catalog.btrim(coalesce(target_description, '')),
          ''
        ),
        due_at = target_due_at,
        audience_scope = target_audience_scope,
        is_active = coalesce(target_is_active, true)
    where assignment.ensemble_id = target_ensemble_id
      and assignment.id = target_id
    returning assignment.id into saved_assignment_id;

    if saved_assignment_id is null then
      raise exception 'Practice Assignment was not found in the exact Ensemble'
        using errcode = 'P0002';
    end if;
  end if;

  delete from public.practice_assignment_voice_groups as audience
  where audience.ensemble_id = target_ensemble_id
    and audience.practice_assignment_id = saved_assignment_id
    and not (audience.voice_group_id = any(normalized_voice_group_ids));

  insert into public.practice_assignment_voice_groups (
    ensemble_id,
    practice_assignment_id,
    voice_group_id
  )
  select
    target_ensemble_id,
    saved_assignment_id,
    selected.id
  from pg_catalog.unnest(normalized_voice_group_ids) as selected(id)
  on conflict (practice_assignment_id, voice_group_id) do nothing;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    case when target_id is null
      then 'practice_assignment.created'
      else 'practice_assignment.updated'
    end,
    'practice_assignment',
    saved_assignment_id,
    pg_catalog.jsonb_build_object(
      'ensemble_id', target_ensemble_id,
      'audience_scope', target_audience_scope,
      'voice_group_ids', to_jsonb(normalized_voice_group_ids)
    )
  );

  return saved_assignment_id;
end;
$$;

ALTER FUNCTION public.save_practice_assignment_with_audience(target_ensemble_id uuid, target_id uuid, target_title text, target_description text, target_due_at timestamp with time zone, target_piece_id uuid, target_rehearsal_id uuid, target_is_active boolean, target_audience_scope text, target_voice_group_ids uuid[]) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.save_practice_assignment_with_loop(target_ensemble_id uuid, target_id uuid, target_title text, target_description text, target_due_at timestamp with time zone, target_piece_id uuid, target_rehearsal_id uuid, target_is_active boolean, target_audience_scope text, target_voice_group_ids uuid[], target_practice_section_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  saved_assignment_id uuid;
begin
  saved_assignment_id := public.save_practice_assignment_with_audience(
    target_ensemble_id,
    target_id,
    target_title,
    target_description,
    target_due_at,
    target_piece_id,
    target_rehearsal_id,
    target_is_active,
    target_audience_scope,
    target_voice_group_ids
  );

  if target_practice_section_id is not null and not exists (
    select 1
    from public.practice_sections as section
    join public.ensemble_practice_section_audiences as audience
      on audience.ensemble_id = target_ensemble_id
     and audience.piece_id = section.piece_id
     and audience.practice_section_id = section.id
     and audience.is_active = true
    where section.piece_id = target_piece_id
      and section.id = target_practice_section_id
      and section.is_active = true
      and section.start_measure is not null
      and section.end_measure is not null
      and (
        audience.audience_scope = 'all'
        or (
          target_audience_scope = 'selected'
          and not exists (
            select input.id
            from pg_catalog.unnest(
              coalesce(target_voice_group_ids, array[]::uuid[])
            ) as input(id)
            where not exists (
              select 1
              from public.ensemble_practice_section_voice_groups as link
              where link.ensemble_id = audience.ensemble_id
                and link.audience_id = audience.id
                and link.voice_group_id = input.id
            )
          )
        )
      )
  ) then
    raise exception
      'Practice Assignment loop must be an active measured passage visible to the entire Assignment audience'
      using errcode = '23514';
  end if;

  update public.practice_assignments as assignment
  set practice_section_id = target_practice_section_id
  where assignment.ensemble_id = target_ensemble_id
    and assignment.id = saved_assignment_id;

  return saved_assignment_id;
end;
$$;

ALTER FUNCTION public.save_practice_assignment_with_loop(target_ensemble_id uuid, target_id uuid, target_title text, target_description text, target_due_at timestamp with time zone, target_piece_id uuid, target_rehearsal_id uuid, target_is_active boolean, target_audience_scope text, target_voice_group_ids uuid[], target_practice_section_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.save_practice_task(target_ensemble_id uuid, target_task jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  assignment_id uuid := nullif(target_task ->> 'id', '')::uuid;
  task_piece_id uuid := nullif(target_task ->> 'pieceId', '')::uuid;
  section_id uuid;
  range_mode text := coalesce(target_task ->> 'rangeMode', 'none');
  selected_groups uuid[];
  range_data jsonb := target_task -> 'range';
  start_bar numeric;
  end_bar numeric;
  set_id uuid;
  audio_id uuid;
  task_audience_id uuid;
begin
  perform private.control_plane_actor('content_management');
  if pg_catalog.jsonb_typeof(target_task) is distinct from 'object'
     or range_mode not in ('none', 'existing', 'new') then
    raise exception 'Practice task is invalid' using errcode = '23514';
  end if;
  if assignment_id is not null then
    perform 1
    from public.practice_assignments a
    where a.ensemble_id = target_ensemble_id and a.id = assignment_id
    for update;
    if not found then
      raise exception 'Practice Assignment was not found in the exact Ensemble' using errcode = '42501';
    end if;
    -- Detach before changing the Piece; the composite FK must remain valid.
    update public.practice_assignments set practice_section_id = null
    where id = assignment_id;
  end if;
  select coalesce(array_agg(value::uuid), array[]::uuid[]) into selected_groups
  from pg_catalog.jsonb_array_elements_text(coalesce(target_task -> 'voiceGroupIds', '[]'::jsonb));
  assignment_id := public.save_practice_assignment_with_audience(target_ensemble_id, assignment_id,
    target_task ->> 'title', target_task ->> 'description',
    nullif(target_task ->> 'dueAt', '')::timestamptz, task_piece_id,
    nullif(target_task ->> 'rehearsalId', '')::uuid,
    coalesce((target_task ->> 'isActive')::boolean, true),
    target_task ->> 'audienceScope', selected_groups
  );

  if range_mode = 'existing' then
    section_id := nullif(target_task ->> 'practiceSectionId', '')::uuid;
    if section_id is null or not exists (
      select 1 from public.practice_sections s
      where s.id = section_id
        and (s.is_standalone or s.created_for_assignment_id = assignment_id)
    ) then
      raise exception 'Choose a published difficult passage' using errcode = '23514';
    end if;
  elsif range_mode = 'new' then
    start_bar := (range_data ->> 'startMeasure')::numeric;
    end_bar := (range_data ->> 'endMeasure')::numeric;
    audio_id := nullif(range_data ->> 'audioFileId', '')::uuid;
    set_id := nullif(range_data ->> 'playbackSetId', '')::uuid;
    if task_piece_id is null or start_bar is null or end_bar is null
       or start_bar < 1 or end_bar < start_bar
       or start_bar * 2 <> trunc(start_bar * 2) or end_bar * 2 <> trunc(end_bar * 2)
       or (audio_id is not null and set_id is not null)
       or coalesce((range_data ->> 'defaultTempoPercent')::numeric, 100) not between 25 and 200 then
      raise exception 'Practice range is invalid' using errcode = '23514';
    end if;
    if set_id is not null and not exists (
      select 1 from public.playback_sets s
      where s.ensemble_id = target_ensemble_id
        and s.piece_id = task_piece_id and s.id = set_id
        and (s.mode = 'traditional' or s.synchronization_status = 'duration_validated')
    ) then
      raise exception 'Playback set must belong to the exact Piece and Ensemble' using errcode = '23514';
    end if;
    if audio_id is not null and not exists (
      select 1 from public.piece_files f
      join public.ensemble_piece_file_audiences a
        on a.piece_file_id = f.id
      where f.piece_id = task_piece_id
        and f.id = audio_id and f.file_type = 'audio' and a.ensemble_id = target_ensemble_id
        and not exists (select 1 from public.playback_tracks t join public.playback_sets s
          on s.id = t.playback_set_id
          where t.piece_file_id = f.id and s.mode = 'mixer_ready')
    ) then
      raise exception 'Recording must belong to the exact Piece and Ensemble' using errcode = '23514';
    end if;
    if (set_id is not null and not exists (select 1 from public.playback_tracks t
          where t.ensemble_id = target_ensemble_id and t.playback_set_id = set_id))
      or exists (
        select 1 from (
          select audio_id as file_id where audio_id is not null
          union select t.piece_file_id from public.playback_tracks t
          where t.ensemble_id = target_ensemble_id and t.playback_set_id = set_id
        ) target
        left join public.playback_tracks t on t.piece_file_id = target.file_id
        left join public.playback_sets ps on ps.id = t.playback_set_id
        left join public.measure_time_maps fm on fm.piece_id = task_piece_id and fm.audio_file_id = target.file_id and fm.is_active
        left join public.measure_time_maps m on m.piece_id = task_piece_id and m.id = coalesce(ps.measure_map_id, fm.id) and m.is_active
        where m.id is null or not exists (
          select 1 from public.measure_time_map_entries first_bar
          join public.measure_time_map_entries last_bar
            on last_bar.map_id = first_bar.map_id
          where first_bar.map_id = m.id
            and first_bar.internal_measure = floor(start_bar) and first_bar.occurrence = 1
            and last_bar.internal_measure = floor(end_bar) and last_bar.occurrence = 1
            and first_bar.start_seconds is not null and first_bar.end_seconds > first_bar.start_seconds
            and last_bar.start_seconds is not null and last_bar.end_seconds > last_bar.start_seconds
            and last_bar.play_index >= first_bar.play_index and last_bar.end_seconds > first_bar.start_seconds
        )
      ) then
      raise exception 'Selected playback cannot resolve the practice range' using errcode = '23514';
    end if;

    delete from public.practice_sections s
    where s.created_for_assignment_id = assignment_id
      and s.piece_id is distinct from task_piece_id and not s.is_standalone
      and not exists (select 1 from public.practice_assignments a where a.practice_section_id = s.id);
    update public.practice_sections s set created_for_assignment_id = null
    where s.created_for_assignment_id = assignment_id
      and s.piece_id is distinct from task_piece_id;
    select s.id into section_id from public.practice_sections s
    where s.created_for_assignment_id = assignment_id;
    -- Published ranges reused elsewhere keep their identity and audience.
    if section_id is not null and exists (
      select 1 from public.practice_assignments a where a.practice_section_id = section_id and a.id <> assignment_id
      union all select 1 from public.rehearsal_practice_sections r where r.practice_section_id = section_id
      union all select 1 from public.ensemble_practice_section_audiences a
        where a.practice_section_id = section_id
          and a.ensemble_id <> target_ensemble_id
    ) then
      update public.practice_sections set created_for_assignment_id = null
      where id = section_id;
      section_id := null;
    end if;
    if section_id is not null then
      update public.practice_sections set piece_id = task_piece_id,
        title = pg_catalog.btrim(target_task ->> 'title'), description = target_task ->> 'description',
        start_measure = start_bar, end_measure = end_bar, audio_file_id = audio_id, playback_set_id = set_id,
        audio_start_seconds = null, audio_end_seconds = null,
        default_tempo_percent = coalesce((range_data ->> 'defaultTempoPercent')::numeric, 100),
        is_standalone = coalesce((range_data ->> 'publishPassage')::boolean, false), is_active = true
      where id = section_id;
    else
      insert into public.practice_sections(piece_id, title, description,
        start_measure, end_measure, audio_file_id, playback_set_id, default_tempo_percent,
        is_standalone, created_for_assignment_id, is_active)
      values (task_piece_id, pg_catalog.btrim(target_task ->> 'title'), target_task ->> 'description',
        start_bar, end_bar, audio_id, set_id, coalesce((range_data ->> 'defaultTempoPercent')::numeric, 100),
        coalesce((range_data ->> 'publishPassage')::boolean, false), assignment_id, true)
      returning id into section_id;
    end if;
    -- An assignment range belongs only to the originating exact Ensemble.
    -- The manual-passage helper deliberately requires ALL active Piece Ensembles.
    delete from public.ensemble_practice_section_audiences a
    where a.practice_section_id = section_id
      and a.ensemble_id <> target_ensemble_id;
    insert into public.ensemble_practice_section_audiences
      (ensemble_id, ensemble_piece_id, piece_id, practice_section_id, audience_scope, is_active, sort_order)
    select target_ensemble_id, ep.id, task_piece_id, section_id,
      target_task ->> 'audienceScope', true, coalesce(s.sort_order, 0)
    from public.ensemble_pieces ep join public.practice_sections s
      on s.piece_id = ep.piece_id and s.id = section_id
    where ep.ensemble_id = target_ensemble_id
      and ep.piece_id = task_piece_id and ep.status = 'active'
    on conflict (ensemble_piece_id, practice_section_id) do update
      set audience_scope = excluded.audience_scope, is_active = excluded.is_active
    returning id into task_audience_id;
    delete from public.ensemble_practice_section_voice_groups a
    where a.ensemble_id = target_ensemble_id
      and a.audience_id = task_audience_id;
    insert into public.ensemble_practice_section_voice_groups(ensemble_id, audience_id, voice_group_id)
    select target_ensemble_id, task_audience_id, g.id
    from pg_catalog.unnest(selected_groups) g(id);
  end if;

  perform public.save_practice_assignment_with_loop(target_ensemble_id, assignment_id,
    target_task ->> 'title', target_task ->> 'description', nullif(target_task ->> 'dueAt', '')::timestamptz,
    task_piece_id, nullif(target_task ->> 'rehearsalId', '')::uuid,
    coalesce((target_task ->> 'isActive')::boolean, true), target_task ->> 'audienceScope', selected_groups, section_id);
  -- Replacing/removing an unpublished range must not leave a new standalone item.
  delete from public.practice_sections s
  where s.created_for_assignment_id = assignment_id
    and s.id is distinct from section_id and not s.is_standalone
    and not exists (select 1 from public.practice_assignments a where a.practice_section_id = s.id);
  update public.practice_sections s set created_for_assignment_id = null
  where s.created_for_assignment_id = assignment_id
    and s.id is distinct from section_id and s.is_standalone;
  return assignment_id;
end;
$$;

ALTER FUNCTION public.save_practice_task(target_ensemble_id uuid, target_task jsonb) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.save_rehearsal_with_audience(target_ensemble_id uuid, target_id uuid, target_starts_at timestamp with time zone, target_ends_at timestamp with time zone, target_type text, target_location text, target_planned_notes text, target_is_cancelled boolean, target_audience_scope text, target_voice_group_ids uuid[]) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  saved_rehearsal_id uuid;
  normalized_voice_group_ids uuid[] := coalesce(
    target_voice_group_ids,
    array[]::uuid[]
  );
begin
  if not private.can_manage_active_rehearsal_ensemble(
    target_ensemble_id
  ) then
    raise exception 'Active exact-Ensemble content management is required'
      using errcode = '42501';
  end if;

  if target_id is not null and not exists (
    select 1
    from public.rehearsals as rehearsal
    where rehearsal.ensemble_id = target_ensemble_id
      and rehearsal.id = target_id
  ) then
    raise exception 'Rehearsal not found in the exact Ensemble'
      using errcode = 'P0002';
  end if;

  if target_type not in ('regular', 'extra', 'dress', 'sectional') then
    raise exception 'Invalid rehearsal type' using errcode = '23514';
  end if;

  if target_audience_scope not in ('all', 'selected') then
    raise exception 'Invalid rehearsal audience' using errcode = '23514';
  end if;

  if target_type = 'sectional' and target_audience_scope <> 'selected' then
    raise exception 'Sectional rehearsals require selected voice groups'
      using errcode = '23514';
  end if;

  if target_audience_scope = 'all' then
    normalized_voice_group_ids := array[]::uuid[];
  elsif pg_catalog.cardinality(normalized_voice_group_ids) = 0 then
    raise exception 'Selected rehearsal audiences require at least one voice group'
      using errcode = '23514';
  end if;

  if pg_catalog.cardinality(normalized_voice_group_ids) <> (
    select count(distinct selected.id)
    from pg_catalog.unnest(normalized_voice_group_ids) as selected(id)
  ) then
    raise exception 'Voice groups must not be selected more than once'
      using errcode = '23514';
  end if;

  if exists (
    select selected.id
    from pg_catalog.unnest(normalized_voice_group_ids) as selected(id)
    left join public.voice_groups as voice_group
      on voice_group.ensemble_id = target_ensemble_id
     and voice_group.id = selected.id
    left join public.rehearsal_voice_groups as existing_audience
      on existing_audience.ensemble_id = target_ensemble_id
     and existing_audience.rehearsal_id = target_id
     and existing_audience.voice_group_id = selected.id
    where selected.id is null
       or voice_group.id is null
       or (
         voice_group.is_active = false
         and existing_audience.voice_group_id is null
       )
  ) then
    raise exception 'Voice groups must be active and belong to the exact Rehearsal Ensemble'
      using errcode = '23514';
  end if;

  if target_id is null then
    insert into public.rehearsals (
      ensemble_id, starts_at, ends_at, type, location,
      planned_notes, is_cancelled, audience_scope
    ) values (
      target_ensemble_id, target_starts_at,
      target_ends_at, target_type, target_location, target_planned_notes,
      coalesce(target_is_cancelled, false), target_audience_scope
    )
    returning id into saved_rehearsal_id;
  else
    update public.rehearsals as rehearsal
    set starts_at = target_starts_at,
        ends_at = target_ends_at,
        type = target_type,
        location = target_location,
        planned_notes = target_planned_notes,
        is_cancelled = coalesce(target_is_cancelled, false),
        audience_scope = target_audience_scope
    where rehearsal.ensemble_id = target_ensemble_id
      and rehearsal.id = target_id
    returning rehearsal.id into saved_rehearsal_id;

    if saved_rehearsal_id is null then
      raise exception 'Rehearsal not found in the exact Ensemble'
        using errcode = 'P0002';
    end if;
  end if;

  delete from public.rehearsal_voice_groups as audience
  where audience.ensemble_id = target_ensemble_id
    and audience.rehearsal_id = saved_rehearsal_id
    and not (audience.voice_group_id = any(normalized_voice_group_ids));

  insert into public.rehearsal_voice_groups (
    ensemble_id, rehearsal_id, voice_group_id
  )
  select target_ensemble_id,
    saved_rehearsal_id, selected.id
  from pg_catalog.unnest(normalized_voice_group_ids) as selected(id)
  left join public.rehearsal_voice_groups as existing_audience
    on existing_audience.ensemble_id = target_ensemble_id
   and existing_audience.rehearsal_id = saved_rehearsal_id
   and existing_audience.voice_group_id = selected.id
  where existing_audience.voice_group_id is null
  on conflict do nothing;

  return saved_rehearsal_id;
end;
$$;

ALTER FUNCTION public.save_rehearsal_with_audience(target_ensemble_id uuid, target_id uuid, target_starts_at timestamp with time zone, target_ends_at timestamp with time zone, target_type text, target_location text, target_planned_notes text, target_is_cancelled boolean, target_audience_scope text, target_voice_group_ids uuid[]) OWNER TO phase3_authorization_owner;

CREATE FUNCTION public.save_rehearsal_wrap_up(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  rehearsal_row public.rehearsals%rowtype;
  normalized_piece_ids uuid[] := coalesce(target_piece_ids, array[]::uuid[]);
  normalized_assignments jsonb := coalesce(target_assignments, '[]'::jsonb);
  normalized_sections jsonb := coalesce(target_sections, '[]'::jsonb);
  saved_assignment_ids uuid[] := array[]::uuid[];
  saved_section_ids uuid[] := array[]::uuid[];
  removed_section_ids uuid[] := array[]::uuid[];
  item jsonb;
  item_id uuid;
  item_piece_id uuid;
  item_target_rehearsal_id uuid;
  item_voice_group_id uuid;
  item_audio_file_id uuid;
  item_title text;
  item_description text;
  item_due_at timestamptz;
  item_start_measure numeric;
  item_end_measure numeric;
  item_audio_start numeric;
  item_audio_end numeric;
  now_at timestamptz := pg_catalog.now();
begin
  if target_ensemble_id is null
     or target_rehearsal_id is null
     or jsonb_typeof(normalized_assignments) <> 'array'
     or jsonb_typeof(normalized_sections) <> 'array'
     or pg_catalog.char_length(coalesce(target_archive_summary, '')) > 4000
     or cardinality(normalized_piece_ids) > 50
     or jsonb_array_length(normalized_assignments) > 50
     or jsonb_array_length(normalized_sections) > 50
     or cardinality(normalized_piece_ids) <> (
       select count(distinct piece_id)
       from pg_catalog.unnest(normalized_piece_ids) as selected(piece_id)
     ) then
    raise exception 'Wrap-up input is invalid' using errcode = '23514';
  end if;

  select rehearsal.* into rehearsal_row
  from public.rehearsals as rehearsal
  where rehearsal.ensemble_id = target_ensemble_id
    and rehearsal.id = target_rehearsal_id;

  if rehearsal_row.id is null then
    raise exception 'Rehearsal was not found in the exact Ensemble'
      using errcode = 'P0002';
  end if;

  if not private.can_manage_rehearsal(
    target_rehearsal_id
  ) then
    raise exception 'Rehearsal wrap-up is not authorized'
      using errcode = '42501';
  end if;

  if coalesce(rehearsal_row.ends_at, rehearsal_row.starts_at) > now_at then
    raise exception 'Rehearsal wrap-up is available after the rehearsal ends'
      using errcode = '23514';
  end if;

  if exists (
    select selected.piece_id
    from pg_catalog.unnest(normalized_piece_ids) as selected(piece_id)
    left join public.ensemble_pieces as association
      on association.ensemble_id = target_ensemble_id
     and association.piece_id = selected.piece_id
    where selected.piece_id is null or association.piece_id is null
  ) then
    raise exception 'Worked-on Pieces must belong to the exact Ensemble'
      using errcode = '23514';
  end if;

  update public.rehearsals
  set archive_summary = nullif(
        pg_catalog.btrim(coalesce(target_archive_summary, '')),
        ''
      ),
      archived_at = coalesce(archived_at, now_at),
      archive_updated_at = now_at
  where ensemble_id = target_ensemble_id
    and id = target_rehearsal_id;

  insert into public.rehearsal_pieces (
    rehearsal_id,
    piece_id,
    planned,
    actually_rehearsed,
    sort_order
  )
  select
    target_rehearsal_id,
    selected.piece_id,
    false,
    true,
    selected.ordinality * 10
  from pg_catalog.unnest(normalized_piece_ids)
    with ordinality as selected(piece_id, ordinality)
  on conflict (rehearsal_id, piece_id) do update
  set actually_rehearsed = true,
      sort_order = excluded.sort_order;

  update public.rehearsal_pieces as link
  set actually_rehearsed = false,
      worked_on_note = null
  where link.rehearsal_id = target_rehearsal_id
    and link.planned = true
    and not (link.piece_id = any(normalized_piece_ids));

  delete from public.rehearsal_pieces as link
  where link.rehearsal_id = target_rehearsal_id
    and link.planned = false
    and not (link.piece_id = any(normalized_piece_ids));

  for item in select value from jsonb_array_elements(normalized_assignments)
  loop
    item_id := nullif(item ->> 'id', '')::uuid;
    item_title := nullif(pg_catalog.btrim(item ->> 'title'), '');
    item_description := nullif(
      pg_catalog.btrim(coalesce(item ->> 'description', '')),
      ''
    );
    item_piece_id := nullif(item ->> 'pieceId', '')::uuid;
    item_target_rehearsal_id := nullif(item ->> 'targetRehearsalId', '')::uuid;
    item_due_at := nullif(item ->> 'dueAt', '')::timestamptz;
    item_voice_group_id := nullif(item ->> 'voiceGroupId', '')::uuid;

    if item_id is null
       or item_title is null
       or pg_catalog.char_length(item_title) > 2000
       or pg_catalog.char_length(coalesce(item_description, '')) > 2000
       or item_id = any(saved_assignment_ids)
       or (item_piece_id is not null and not (item_piece_id = any(normalized_piece_ids))) then
      raise exception 'Practice Assignment input is invalid'
        using errcode = '23514';
    end if;

    if exists (
      select 1
      from public.practice_assignments as assignment
      where assignment.id = item_id
        and (
          assignment.ensemble_id is distinct from target_ensemble_id
          or assignment.source_rehearsal_id is distinct from target_rehearsal_id
        )
    ) then
      raise exception 'Practice Assignment ID belongs to another source'
        using errcode = '23514';
    end if;

    if item_piece_id is not null and not exists (
      select 1
      from public.ensemble_pieces as association
      where association.ensemble_id = target_ensemble_id
        and association.piece_id = item_piece_id
    ) then
      raise exception 'Practice Assignment Piece is outside the exact Ensemble'
        using errcode = '23514';
    end if;

    if item_target_rehearsal_id is not null and not exists (
      select 1
      from public.rehearsals as target_rehearsal
      where target_rehearsal.ensemble_id = target_ensemble_id
        and target_rehearsal.id = item_target_rehearsal_id
        and target_rehearsal.id <> target_rehearsal_id
    ) then
      raise exception 'Practice Assignment target Rehearsal is invalid'
        using errcode = '23514';
    end if;

    if item_voice_group_id is not null and not exists (
      select 1
      from public.voice_groups as voice_group
      where voice_group.ensemble_id = target_ensemble_id
        and voice_group.id = item_voice_group_id
        and voice_group.is_active = true
    ) then
      raise exception 'Practice Assignment Voice Group is invalid'
        using errcode = '23514';
    end if;

    insert into public.practice_assignments (
      id,
      ensemble_id,
      source_rehearsal_id,
      piece_id,
      rehearsal_id,
      title,
      description,
      due_at,
      audience_scope,
      sort_order,
      is_active
    ) values (
      item_id,
      target_ensemble_id,
      target_rehearsal_id,
      item_piece_id,
      item_target_rehearsal_id,
      item_title,
      item_description,
      item_due_at,
      case when item_voice_group_id is null then 'all' else 'selected' end,
      (cardinality(saved_assignment_ids) + 1) * 10,
      true
    )
    on conflict (id) do update
    set piece_id = excluded.piece_id,
        rehearsal_id = excluded.rehearsal_id,
        title = excluded.title,
        description = excluded.description,
        due_at = excluded.due_at,
        audience_scope = excluded.audience_scope,
        sort_order = excluded.sort_order,
        is_active = true;

    delete from public.practice_assignment_voice_groups as audience
    where audience.ensemble_id = target_ensemble_id
      and audience.practice_assignment_id = item_id;

    if item_voice_group_id is not null then
      insert into public.practice_assignment_voice_groups (
        ensemble_id,
        practice_assignment_id,
        voice_group_id
      ) values (
        target_ensemble_id,
        item_id,
        item_voice_group_id
      );
    end if;

    saved_assignment_ids := array_append(saved_assignment_ids, item_id);
  end loop;

  delete from public.practice_assignments as assignment
  where assignment.ensemble_id = target_ensemble_id
    and assignment.source_rehearsal_id = target_rehearsal_id
    and not (assignment.id = any(saved_assignment_ids));

  for item in select value from jsonb_array_elements(normalized_sections)
  loop
    item_id := nullif(item ->> 'id', '')::uuid;
    item_piece_id := nullif(item ->> 'pieceId', '')::uuid;
    item_title := nullif(pg_catalog.btrim(item ->> 'title'), '');
    item_description := nullif(
      pg_catalog.btrim(coalesce(item ->> 'description', '')),
      ''
    );
    item_start_measure := nullif(item ->> 'startMeasure', '')::numeric;
    item_end_measure := nullif(item ->> 'endMeasure', '')::numeric;
    item_voice_group_id := nullif(item ->> 'voiceGroupId', '')::uuid;
    item_audio_file_id := nullif(item ->> 'audioFileId', '')::uuid;
    item_audio_start := nullif(item ->> 'audioStartSeconds', '')::numeric;
    item_audio_end := nullif(item ->> 'audioEndSeconds', '')::numeric;

    if item_id is null
       or item_piece_id is null
       or item_title is null
       or pg_catalog.char_length(item_title) > 2000
       or pg_catalog.char_length(coalesce(item_description, '')) > 2000
       or item_start_measure is null
       or item_end_measure is null
       or item_start_measure <= 0
       or item_end_measure < item_start_measure
       or item_start_measure * 2 <> trunc(item_start_measure * 2)
       or item_end_measure * 2 <> trunc(item_end_measure * 2)
       or item_id = any(saved_section_ids)
       or not (item_piece_id = any(normalized_piece_ids))
       or ((item_audio_start is null) <> (item_audio_end is null))
       or (item_audio_start is not null and item_audio_start < 0)
       or (item_audio_start is not null and item_audio_end <= item_audio_start)
       or (item_audio_file_id is null and item_audio_start is not null) then
      raise exception 'Difficult Passage input is invalid'
        using errcode = '23514';
    end if;

    if exists (
      select 1
      from public.practice_sections as section
      where section.id = item_id
        and (
          not (
            section.source_rehearsal_id = target_rehearsal_id
            and section.source_ensemble_id = target_ensemble_id
          )
        )
        and not exists (
          select 1
          from public.rehearsal_practice_sections as existing_link
          where existing_link.ensemble_id = target_ensemble_id
            and existing_link.rehearsal_id = target_rehearsal_id
            and existing_link.practice_section_id = section.id
        )
    ) then
      raise exception 'Difficult Passage ID belongs to another source'
        using errcode = '23514';
    end if;

    if not exists (
      select 1
      from public.ensemble_pieces as association
      where association.ensemble_id = target_ensemble_id
        and association.piece_id = item_piece_id
    ) then
      raise exception 'Difficult Passage Piece is outside the exact Ensemble'
        using errcode = '23514';
    end if;

    if item_voice_group_id is not null and not exists (
      select 1
      from public.voice_groups as voice_group
      where voice_group.ensemble_id = target_ensemble_id
        and voice_group.id = item_voice_group_id
        and voice_group.is_active = true
    ) then
      raise exception 'Difficult Passage Voice Group is invalid'
        using errcode = '23514';
    end if;

    if item_audio_file_id is not null and not exists (
      select 1
      from public.piece_files as audio_file
      where audio_file.piece_id = item_piece_id
        and audio_file.id = item_audio_file_id
        and audio_file.file_type = 'audio'
    ) then
      raise exception 'Difficult Passage Playback is invalid'
        using errcode = '23514';
    end if;

    insert into public.practice_sections (
      id,
      source_ensemble_id,
      source_rehearsal_id,
      piece_id,
      title,
      description,
      start_measure,
      end_measure,
      audio_file_id,
      audio_start_seconds,
      audio_end_seconds,
      default_tempo_percent,
      sort_order,
      is_active
    ) values (
      item_id,
      target_ensemble_id,
      target_rehearsal_id,
      item_piece_id,
      item_title,
      item_description,
      item_start_measure,
      item_end_measure,
      item_audio_file_id,
      item_audio_start,
      item_audio_end,
      100,
      (cardinality(saved_section_ids) + 1) * 10,
      true
    )
    on conflict (id) do update
    set piece_id = excluded.piece_id,
        title = excluded.title,
        description = excluded.description,
        start_measure = excluded.start_measure,
        end_measure = excluded.end_measure,
        audio_file_id = excluded.audio_file_id,
        audio_start_seconds = excluded.audio_start_seconds,
        audio_end_seconds = excluded.audio_end_seconds,
        sort_order = excluded.sort_order,
        is_active = true;

    insert into public.rehearsal_practice_sections (
      ensemble_id,
      rehearsal_id,
      practice_section_id,
      target_voice_group_id,
      sort_order
    ) values (
      target_ensemble_id,
      target_rehearsal_id,
      item_id,
      item_voice_group_id,
      (cardinality(saved_section_ids) + 1) * 10
    )
    on conflict (rehearsal_id, practice_section_id) do update
    set ensemble_id = excluded.ensemble_id,
        target_voice_group_id = excluded.target_voice_group_id,
        sort_order = excluded.sort_order;

    saved_section_ids := array_append(saved_section_ids, item_id);
  end loop;

  select coalesce(
    array_agg(link.practice_section_id),
    array[]::uuid[]
  ) into removed_section_ids
  from public.rehearsal_practice_sections as link
  where link.ensemble_id = target_ensemble_id
    and link.rehearsal_id = target_rehearsal_id
    and not (link.practice_section_id = any(saved_section_ids));

  delete from public.rehearsal_practice_sections as link
  where link.ensemble_id = target_ensemble_id
    and link.rehearsal_id = target_rehearsal_id
    and not (link.practice_section_id = any(saved_section_ids));

  delete from public.practice_sections as section
  where section.source_ensemble_id = target_ensemble_id
    and section.source_rehearsal_id = target_rehearsal_id
    and section.id = any(removed_section_ids)
    and not exists (
      select 1
      from public.rehearsal_practice_sections as remaining_link
      where remaining_link.practice_section_id = section.id
    );

  return pg_catalog.jsonb_build_object(
    'assignmentIds', to_jsonb(saved_assignment_ids),
    'sectionIds', to_jsonb(saved_section_ids),
    'publishedAt', to_jsonb(now_at)
  );
end;
$$;

ALTER FUNCTION public.save_rehearsal_wrap_up(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.save_rehearsal_wrap_up_details(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb, target_notes jsonb, target_attendance jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  result jsonb;
  item jsonb;
  note_key text;
  seen_users uuid[] := array[]::uuid[];
  member_user_id uuid;
  selected_groups uuid[];
begin
  -- New clients reset their range when changing Piece. Detach that link before
  -- the canonical upsert changes Piece so its composite FK remains valid.
  -- The canonical save below still validates timing, cancellation and payload;
  -- any failure rolls this preliminary write back in the same transaction.
  if not private.can_manage_rehearsal(target_rehearsal_id) then
    raise exception 'Rehearsal cannot be managed by this caller' using errcode = '42501';
  end if;
  update public.practice_assignments a set practice_section_id = null
  where a.ensemble_id = target_ensemble_id
    and a.source_rehearsal_id = target_rehearsal_id
    and exists (
      select 1 from pg_catalog.jsonb_array_elements(target_assignments) input(item)
      where input.item ? 'taskRange' and a.id = nullif(input.item ->> 'id', '')::uuid
        and a.piece_id is distinct from nullif(input.item ->> 'pieceId', '')::uuid
    );
  -- The canonical function checks the actor, exact Ensemble and rehearsal end
  -- before any write. Any later failure rolls these writes back as well.
  result := public.save_rehearsal_wrap_up(target_ensemble_id, target_rehearsal_id,
    target_archive_summary, target_piece_ids, target_assignments, target_sections
  );

  if pg_catalog.jsonb_typeof(target_notes) is distinct from 'object'
     or pg_catalog.jsonb_typeof(target_notes -> 'pieceNotes') is distinct from 'object'
     or pg_catalog.jsonb_typeof(target_attendance) is distinct from 'array' then
    raise exception 'Wrap-up details are invalid' using errcode = '23514';
  end if;
  foreach note_key in array array['workedOnNotes', 'correctionNotes', 'homeworkNotes'] loop
    if pg_catalog.jsonb_typeof(target_notes -> note_key) is distinct from 'string'
       or pg_catalog.char_length(target_notes ->> note_key) > 4000 then
      raise exception 'Archive note is invalid' using errcode = '23514';
    end if;
  end loop;
  for note_key, item in select key, value from pg_catalog.jsonb_each(target_notes -> 'pieceNotes') loop
    if not (note_key::uuid = any(coalesce(target_piece_ids, array[]::uuid[])))
       or pg_catalog.jsonb_typeof(item) is distinct from 'string'
       or pg_catalog.char_length(item #>> '{}') > 4000 then
      raise exception 'Piece note is invalid' using errcode = '23514';
    end if;
  end loop;

  -- Optional key preserves private notes when an older client publishes a wrap-up.
  if target_notes ? 'privateNotes' then
    if pg_catalog.jsonb_typeof(target_notes -> 'privateNotes') is distinct from 'string'
       or pg_catalog.char_length(target_notes ->> 'privateNotes') > 4000 then
      raise exception 'Private rehearsal note is invalid' using errcode = '23514';
    end if;
    insert into public.rehearsal_private_notes (ensemble_id, rehearsal_id, notes)
    values (target_ensemble_id, target_rehearsal_id,
      pg_catalog.btrim(target_notes ->> 'privateNotes'))
    on conflict (ensemble_id, rehearsal_id) do update set notes = excluded.notes;
  end if;

  update public.rehearsals
  set worked_on_notes = nullif(pg_catalog.btrim(target_notes ->> 'workedOnNotes'), ''),
      correction_notes = nullif(pg_catalog.btrim(target_notes ->> 'correctionNotes'), ''),
      homework_notes = nullif(pg_catalog.btrim(target_notes ->> 'homeworkNotes'), '')
  where ensemble_id = target_ensemble_id and id = target_rehearsal_id;
  if not found then
    raise exception 'Archive notes are not writable' using errcode = '42501';
  end if;

  update public.rehearsal_pieces
  set worked_on_note = nullif(pg_catalog.btrim(target_notes -> 'pieceNotes' ->> piece_id::text), '')
  where rehearsal_id = target_rehearsal_id and piece_id = any(target_piece_ids);

  for item in select value from pg_catalog.jsonb_array_elements(target_attendance) loop
    if pg_catalog.jsonb_typeof(item) is distinct from 'object'
       or pg_catalog.jsonb_typeof(item -> 'userId') is distinct from 'string'
       or coalesce(pg_catalog.jsonb_typeof(item -> 'attended'), '') not in ('boolean', 'null')
       or pg_catalog.jsonb_typeof(item -> 'note') is distinct from 'string'
       or pg_catalog.char_length(item ->> 'note') > 4000 then
      raise exception 'Attendance entry is invalid' using errcode = '23514';
    end if;
    member_user_id := (item ->> 'userId')::uuid;
    if member_user_id = any(seen_users) or not exists (
      select 1 from public.organization_memberships as membership
      join public.ensemble_memberships as ensemble_membership
        on ensemble_membership.organization_membership_id = membership.id
      where membership.user_id = member_user_id
        and membership.status = 'active'
        and membership.role in ('owner', 'admin', 'member')
        and ensemble_membership.ensemble_id = target_ensemble_id
    ) then
      raise exception 'Attendance member is not eligible in this Ensemble' using errcode = '23514';
    end if;
    seen_users := pg_catalog.array_append(seen_users, member_user_id);

    -- Unknown attendance is not absence. Only explicitly recorded states write
    -- a row; former-member evidence and omitted rows remain untouched.
    if item ->> 'attended' is null then
      if nullif(pg_catalog.btrim(item ->> 'note'), '') is not null then
        raise exception 'Choose attendance before adding a note' using errcode = '23514';
      end if;
      continue;
    end if;
    insert into public.rehearsal_attendance (rehearsal_id, user_id, attended, note)
    values (target_rehearsal_id, member_user_id,
      (item ->> 'attended')::boolean, nullif(pg_catalog.btrim(item ->> 'note'), ''))
    on conflict (rehearsal_id, user_id) do update
    set attended = excluded.attended, note = excluded.note;
  end loop;
  -- The canonical save above owns source-Rehearsal validation, deletion and
  -- ordering. Apply modern audiences inside this transaction, so no partial
  -- audience or note changes can become visible if any assignment is invalid.
  -- Older wrap-up clients omit taskRange and preserve the existing link.
  for item in select value from pg_catalog.jsonb_array_elements(target_assignments) loop
    if item ? 'audienceScope' or item ? 'voiceGroupIds' then
      if coalesce(item ->> 'audienceScope', '') not in ('all', 'selected')
         or pg_catalog.jsonb_typeof(item -> 'voiceGroupIds') is distinct from 'array' then
        raise exception 'Practice Assignment audience is invalid' using errcode = '23514';
      end if;
      if pg_catalog.jsonb_array_length(item -> 'voiceGroupIds') > 50
         or exists (select 1 from pg_catalog.jsonb_array_elements(item -> 'voiceGroupIds') g
                    where pg_catalog.jsonb_typeof(g) is distinct from 'string') then
        raise exception 'Practice Assignment Voice Groups are invalid' using errcode = '23514';
      end if;
      select coalesce(array_agg(value::uuid), array[]::uuid[]) into selected_groups
      from pg_catalog.jsonb_array_elements_text(item -> 'voiceGroupIds');
      -- Also validate through the audience RPC when no range editor was sent;
      -- omitted taskRange must not detach an existing supporting passage.
      if not (item ? 'taskRange') then
        perform public.save_practice_assignment_with_audience(target_ensemble_id, (item ->> 'id')::uuid,
          item ->> 'title', item ->> 'description',
          nullif(item ->> 'dueAt', '')::timestamptz,
          nullif(item ->> 'pieceId', '')::uuid,
          nullif(item ->> 'targetRehearsalId', '')::uuid,
          true, item ->> 'audienceScope', selected_groups);
      end if;
    end if;
    if item ? 'taskRange' then
      perform public.save_practice_task(target_ensemble_id,
        pg_catalog.jsonb_build_object(
          'id', item ->> 'id', 'pieceId', item ->> 'pieceId', 'title', item ->> 'title',
          'description', item ->> 'description', 'dueAt', item ->> 'dueAt',
          'rehearsalId', item ->> 'targetRehearsalId', 'isActive', true,
          'audienceScope', coalesce(item ->> 'audienceScope', case when nullif(item ->> 'voiceGroupId', '') is null then 'all' else 'selected' end),
          'voiceGroupIds', coalesce(item -> 'voiceGroupIds', case when nullif(item ->> 'voiceGroupId', '') is null then '[]'::jsonb else pg_catalog.jsonb_build_array(item ->> 'voiceGroupId') end),
          'rangeMode', item -> 'taskRange' ->> 'rangeMode',
          'practiceSectionId', item -> 'taskRange' ->> 'practiceSectionId',
          'range', item -> 'taskRange' -> 'range'));
    end if;
  end loop;
  return result;
end;
$$;

ALTER FUNCTION public.save_rehearsal_wrap_up_details(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb, target_notes jsonb, target_attendance jsonb) OWNER TO postgres;

CREATE FUNCTION public.set_ensemble_membership_voice_group(target_ensemble_id uuid, target_organization_membership_id uuid, target_voice_group_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target public.ensemble_memberships%rowtype;
begin
  select * into actor
  from private.control_plane_actor(
    'voice_groups_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Voice Group assignment requires an active Ensemble'
      using errcode = '23514';
  end if;

  select ensemble_membership.* into target
  from public.ensemble_memberships as ensemble_membership
  where ensemble_membership.ensemble_id = target_ensemble_id
    and ensemble_membership.organization_membership_id =
      target_organization_membership_id
  for update;

  if not found then
    raise exception 'Ensemble membership was not found' using errcode = 'P0002';
  end if;

  if target_voice_group_id is not null and not exists (
    select 1
    from public.voice_groups as voice_group
    where voice_group.ensemble_id = target_ensemble_id
      and voice_group.id = target_voice_group_id
      and voice_group.is_active
  ) then
    raise exception 'Voice Group is not active in this Ensemble'
      using errcode = '23514';
  end if;

  update public.ensemble_memberships as ensemble_membership
  set voice_group_id = target_voice_group_id
  where ensemble_membership.id = target.id;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.membership_voice_group_changed',
    'ensemble_membership',
    target.id,
    pg_catalog.jsonb_build_object(
      'ensemble_id', target_ensemble_id,
      'organization_membership_id', target_organization_membership_id,
      'previous_voice_group_id', target.voice_group_id,
      'voice_group_id', target_voice_group_id
    )
  );
end;
$$;

ALTER FUNCTION public.set_ensemble_membership_voice_group(target_ensemble_id uuid, target_organization_membership_id uuid, target_voice_group_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.set_ensemble_piece_file_audience(target_ensemble_id uuid, target_piece_id uuid, target_piece_file_id uuid, target_audience_scope text, target_voice_group_ids uuid[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target_ensemble_piece_id uuid;
  target_audience_id uuid;
  normalized_voice_group_ids uuid[];
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Piece-file audience requires an active Ensemble'
      using errcode = '23514';
  end if;

  select association.id into target_ensemble_piece_id
  from public.ensemble_pieces as association
  where association.ensemble_id = target_ensemble_id
    and association.piece_id = target_piece_id
    and association.status = 'active';

  if target_ensemble_piece_id is null then
    raise exception 'Active Ensemble Piece association was not found'
      using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.piece_files as file
    where file.piece_id = target_piece_id
      and file.id = target_piece_file_id
  ) then
    raise exception 'Piece file was not found on this Piece'
      using errcode = 'P0002';
  end if;

  if target_audience_scope not in ('all', 'selected') then
    raise exception 'Invalid Piece-file audience scope'
      using errcode = '22023';
  end if;

  normalized_voice_group_ids := case
    when target_audience_scope = 'all' then array[]::uuid[]
    else coalesce(target_voice_group_ids, array[]::uuid[])
  end;

  if target_audience_scope = 'selected'
     and (
       pg_catalog.cardinality(normalized_voice_group_ids) = 0
       or pg_catalog.cardinality(normalized_voice_group_ids) <> (
         select count(distinct input.id)
         from pg_catalog.unnest(normalized_voice_group_ids) as input(id)
       )
       or exists (
         select input.id
         from pg_catalog.unnest(normalized_voice_group_ids) as input(id)
         left join public.voice_groups as voice_group
           on voice_group.ensemble_id = target_ensemble_id
          and voice_group.id = input.id
          and voice_group.is_active
         where voice_group.id is null
       )
     ) then
    raise exception 'Selected audience requires active same-Ensemble Voice Groups'
      using errcode = '23514';
  end if;

  insert into public.ensemble_piece_file_audiences (
    ensemble_id,
    ensemble_piece_id,
    piece_id,
    piece_file_id,
    audience_scope
  ) values (
    target_ensemble_id,
    target_ensemble_piece_id,
    target_piece_id,
    target_piece_file_id,
    target_audience_scope
  )
  on conflict (ensemble_piece_id, piece_file_id)
  do update set audience_scope = excluded.audience_scope
  returning id into target_audience_id;

  delete from public.ensemble_piece_file_voice_groups as link
  where link.ensemble_id = target_ensemble_id
    and link.audience_id = target_audience_id;

  if target_audience_scope = 'selected' then
    insert into public.ensemble_piece_file_voice_groups (
      ensemble_id,
      audience_id,
      voice_group_id
    )
    select
      target_ensemble_id,
      target_audience_id,
      input.id
    from pg_catalog.unnest(normalized_voice_group_ids) as input(id);
  end if;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.piece_file_audience_changed',
    'piece_file',
    target_piece_file_id,
    pg_catalog.jsonb_build_object(
      'ensemble_id', target_ensemble_id,
      'piece_id', target_piece_id,
      'audience_scope', target_audience_scope,
      'voice_group_ids', to_jsonb(normalized_voice_group_ids)
    )
  );

  return target_audience_id;
end;
$$;

ALTER FUNCTION public.set_ensemble_piece_file_audience(target_ensemble_id uuid, target_piece_id uuid, target_piece_file_id uuid, target_audience_scope text, target_voice_group_ids uuid[]) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.set_ensemble_practice_section_audiences(target_piece_id uuid, target_practice_section_id uuid, target_audiences jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  audience_item record;
  target_ensemble_piece_id uuid;
  target_audience_id uuid;
  normalized_voice_group_ids uuid[];
  supplied_ensemble_ids uuid[];
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if not exists (
    select 1
    from public.practice_sections as section
    where section.piece_id = target_piece_id
      and section.id = target_practice_section_id
      and section.source_rehearsal_id is null
  ) then
    raise exception 'Manual difficult passage was not found on this Piece'
      using errcode = 'P0002';
  end if;

  if target_audiences is null
     or pg_catalog.jsonb_typeof(target_audiences) <> 'array' then
    raise exception 'Difficult-passage audiences must be an array'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(input.ensemble_id order by input.ensemble_id), array[]::uuid[])
  into supplied_ensemble_ids
  from pg_catalog.jsonb_to_recordset(target_audiences) as input(
    ensemble_id uuid,
    audience_scope text,
    voice_group_ids uuid[]
  );

  if pg_catalog.cardinality(supplied_ensemble_ids) <> (
       select count(distinct input.id)
       from pg_catalog.unnest(supplied_ensemble_ids) as input(id)
     )
     or supplied_ensemble_ids is distinct from (
       select coalesce(array_agg(association.ensemble_id order by association.ensemble_id), array[]::uuid[])
       from public.ensemble_pieces as association
       where association.piece_id = target_piece_id
         and association.status = 'active'
     ) then
    raise exception 'Difficult-passage audiences must match the active Piece Ensembles'
      using errcode = '23514';
  end if;

  for audience_item in
    select input.*
    from pg_catalog.jsonb_to_recordset(target_audiences) as input(
      ensemble_id uuid,
      audience_scope text,
      voice_group_ids uuid[]
    )
  loop
    if audience_item.audience_scope not in ('all', 'selected') then
      raise exception 'Invalid difficult-passage audience scope'
        using errcode = '22023';
    end if;

    select association.id
    into target_ensemble_piece_id
    from public.ensemble_pieces as association
    where association.ensemble_id = audience_item.ensemble_id
      and association.piece_id = target_piece_id
      and association.status = 'active';

    normalized_voice_group_ids := case
      when audience_item.audience_scope = 'all' then array[]::uuid[]
      else coalesce(audience_item.voice_group_ids, array[]::uuid[])
    end;

    if audience_item.audience_scope = 'selected'
       and (
         pg_catalog.cardinality(normalized_voice_group_ids) = 0
         or pg_catalog.cardinality(normalized_voice_group_ids) <> (
           select count(distinct input.id)
           from pg_catalog.unnest(normalized_voice_group_ids) as input(id)
         )
         or exists (
           select input.id
           from pg_catalog.unnest(normalized_voice_group_ids) as input(id)
           left join public.voice_groups as voice_group
             on voice_group.ensemble_id = audience_item.ensemble_id
            and voice_group.id = input.id
            and voice_group.is_active
           where voice_group.id is null
         )
       ) then
      raise exception 'Selected audience requires active same-Ensemble Voice Groups'
        using errcode = '23514';
    end if;

    insert into public.ensemble_practice_section_audiences (
      ensemble_id,
      ensemble_piece_id,
      piece_id,
      practice_section_id,
      audience_scope,
      is_active,
      sort_order
    )
    select
      audience_item.ensemble_id,
      target_ensemble_piece_id,
      target_piece_id,
      target_practice_section_id,
      audience_item.audience_scope,
      coalesce(section.is_active, true),
      coalesce(section.sort_order, 0)
    from public.practice_sections as section
    where section.piece_id = target_piece_id
      and section.id = target_practice_section_id
    on conflict (ensemble_piece_id, practice_section_id)
    do update set
      audience_scope = excluded.audience_scope,
      is_active = excluded.is_active,
      sort_order = excluded.sort_order
    returning id into target_audience_id;

    delete from public.ensemble_practice_section_voice_groups as link
    where link.ensemble_id = audience_item.ensemble_id
      and link.audience_id = target_audience_id;

    if audience_item.audience_scope = 'selected' then
      insert into public.ensemble_practice_section_voice_groups (
        ensemble_id,
        audience_id,
        voice_group_id
      )
      select
        audience_item.ensemble_id,
        target_audience_id,
        input.id
      from pg_catalog.unnest(normalized_voice_group_ids) as input(id);
    end if;
  end loop;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'ensemble.practice_section_audiences_changed',
    'practice_section',
    target_practice_section_id,
    pg_catalog.jsonb_build_object(
      'piece_id', target_piece_id,
      'audiences', target_audiences
    )
  );
end;
$$;

ALTER FUNCTION public.set_ensemble_practice_section_audiences(target_piece_id uuid, target_practice_section_id uuid, target_audiences jsonb) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.set_ensemble_voice_group_active(target_ensemble_id uuid, target_voice_group_id uuid, target_is_active boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
begin
  select * into actor
  from private.control_plane_actor(
    'voice_groups_management'
  );

  if target_is_active is null
     or not private.ensemble_is_active(
       target_ensemble_id
     ) then
    raise exception 'Voice Group lifecycle requires an active Ensemble'
      using errcode = '23514';
  end if;

  update public.voice_groups as voice_group
  set is_active = target_is_active
  where voice_group.ensemble_id = target_ensemble_id
    and voice_group.id = target_voice_group_id;

  if not found then
    raise exception 'Ensemble Voice Group was not found' using errcode = 'P0002';
  end if;
end;
$$;

ALTER FUNCTION public.set_ensemble_voice_group_active(target_ensemble_id uuid, target_voice_group_id uuid, target_is_active boolean) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.set_member_role(target_membership_id uuid, target_role text, target_guest_can_view_sheet_music boolean DEFAULT false, target_guest_access_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target public.organization_memberships%rowtype;
begin
  select * into actor
  from private.control_plane_actor('role_administration');

  if target_role not in ('member', 'guest', 'admin') then
    raise exception 'Invalid member role' using errcode = '22023';
  end if;

  select membership.* into target
  from public.organization_memberships as membership
  where membership.id = target_membership_id
  for update;

  if not found then
    raise exception 'Membership was not found' using errcode = 'P0002';
  end if;

  if target.status <> 'active' then
    raise exception 'Only active memberships can change role'
      using errcode = '22023';
  end if;

  if target.role = 'owner' or target_role = 'owner' then
    raise exception 'Owner changes require the ownership transfer path'
      using errcode = '42501';
  end if;

  if target.user_id = actor.user_id and target_role <> target.role then
    raise exception 'Administrators cannot change their own role'
      using errcode = '42501';
  end if;

  update public.organization_memberships
  set role = target_role,
      guest_can_view_sheet_music = case
        when target_role = 'guest' then coalesce(target_guest_can_view_sheet_music, false)
        else false
      end,
      guest_access_expires_at = case
        when target_role = 'guest' then target_guest_access_expires_at
        else null
      end,
      approved_at = coalesce(approved_at, now()),
      approved_by = coalesce(approved_by, actor.user_id)
  where id = target_membership_id;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'organization.membership_role_changed',
    'organization_membership',
    target_membership_id,
    jsonb_build_object('previous_role', target.role, 'role', target_role)
  );
end;
$$;

ALTER FUNCTION public.set_member_role(target_membership_id uuid, target_role text, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.set_profile_email_normalized() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.email_normalized is null then
    select lower(btrim(email))
    into new.email_normalized
    from auth.users
    where id = new.id;
  else
    new.email_normalized := lower(btrim(new.email_normalized));
  end if;

  return new;
end;
$$;

ALTER FUNCTION public.set_profile_email_normalized() OWNER TO postgres;

CREATE FUNCTION public.set_project_ensembles(target_project_id uuid, target_ensemble_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
begin
  select * into actor
  from private.control_plane_actor(
    'content_management'
  );

  if not exists (
    select 1 from public.projects as project
    where project.id = target_project_id
  ) then
    raise exception 'Project was not found in this Organization'
      using errcode = 'P0002';
  end if;

  if target_ensemble_ids is null
     or pg_catalog.cardinality(target_ensemble_ids) = 0
     or pg_catalog.cardinality(target_ensemble_ids) <> (
       select count(distinct input.id)
       from pg_catalog.unnest(target_ensemble_ids) as input(id)
     )
     or exists (
       select input.id
       from pg_catalog.unnest(target_ensemble_ids) as input(id)
       left join public.ensembles as ensemble
         on ensemble.id = input.id
        and ensemble.status = 'active'
       where ensemble.id is null
     ) then
    raise exception 'Project requires one or more active same-Organization Ensembles'
      using errcode = '23514';
  end if;

  delete from public.project_ensembles as association
  where association.project_id = target_project_id
    and not (association.ensemble_id = any(target_ensemble_ids));

  insert into public.project_ensembles (
    project_id,
    ensemble_id
  )
  select target_project_id, input.id
  from pg_catalog.unnest(target_ensemble_ids) as input(id)
  on conflict (project_id, ensemble_id) do nothing;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'project.ensembles_changed',
    'project',
    target_project_id,
    pg_catalog.jsonb_build_object(
      'ensemble_ids', to_jsonb(target_ensemble_ids)
    )
  );
end;
$$;

ALTER FUNCTION public.set_project_ensembles(target_project_id uuid, target_ensemble_ids uuid[]) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.start_bulk_member_operation(target_id uuid, target_actor_membership_id uuid, target_rows jsonb, target_results jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare stored public.bulk_member_operations%rowtype;
begin
  insert into public.bulk_member_operations(id, actor_membership_id, rows)
  values (target_id, target_actor_membership_id, target_rows)
  on conflict (id) do nothing;
  select * into strict stored from public.bulk_member_operations where id = target_id for update;
  if stored.actor_membership_id <> target_actor_membership_id
     or stored.rows <> target_rows then raise exception 'operation_payload_changed' using errcode = '22023'; end if;
  insert into public.bulk_member_operation_rows(operation_id, row_id, email_normalized, status)
  select target_id, r.value->>'id', lower(r.value->>'email'), s.value->>'status'
  from jsonb_array_elements(target_rows) r(value)
  join jsonb_array_elements(target_results) s(value) on s.value->>'id' = r.value->>'id'
  on conflict (operation_id, row_id) do nothing;
  if (select count(*) from public.bulk_member_operation_rows where operation_id = target_id) <> jsonb_array_length(target_rows) then
    raise exception 'incomplete_operation' using errcode = '22023';
  end if;
end;
$$;

ALTER FUNCTION public.start_bulk_member_operation(target_id uuid, target_actor_membership_id uuid, target_rows jsonb, target_results jsonb) OWNER TO postgres;

CREATE FUNCTION public.storage_janitor_complete_candidate(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_result text, target_bytes_reclaimed bigint, target_now timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  binding private.storage_object_bindings%rowtype;
begin
  if target_result not in ('deleted', 'already_missing') then
    raise exception using errcode = '22023', message = 'Invalid Storage janitor completion result';
  end if;

  select candidate.* into binding
  from private.storage_object_bindings as candidate
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name
  for update;

  if not found
     or binding.state <> 'cleanup'
     or binding.cleanup_token is distinct from target_cleanup_token
     or binding.cleanup_generation is distinct from target_cleanup_generation
     or private.storage_binding_reference_count(target_bucket_id, target_object_name) <> 0
     or exists (
       select 1 from storage.objects
       where bucket_id = target_bucket_id and name = target_object_name
     ) then
    raise exception using errcode = '42501', message = 'Storage janitor completion revalidation failed';
  end if;

  update private.storage_object_bindings as candidate
  set state = case when candidate.resource_id is null then 'released' else 'retired' end,
      cleanup_authorized_by = null,
      cleanup_authorized_generation = null,
      cleanup_authorized_at = null,
      cleanup_authorization_expires_at = null,
      updated_at = pg_catalog.clock_timestamp()
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name;

  insert into private.storage_janitor_events (
    occurred_at, bucket_id, object_name, storage_object_id, resource_kind, resource_id, lifecycle_class, cleanup_token,
    cleanup_generation, result, bytes_reclaimed
  ) values (
    target_now, binding.bucket_id, binding.object_name,
    target_storage_object_id, binding.resource_kind,
    binding.resource_id, 'lifecycle_known_cleanup', binding.cleanup_token,
    binding.cleanup_generation, target_result,
    case when target_result = 'deleted' then target_bytes_reclaimed else 0 end
  );

  return true;
end;
$$;

ALTER FUNCTION public.storage_janitor_complete_candidate(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_result text, target_bytes_reclaimed bigint, target_now timestamp with time zone) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.storage_janitor_current_references() RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    BEGIN ATOMIC
 SELECT private.storage_janitor_current_references() AS storage_janitor_current_references;
END;

ALTER FUNCTION public.storage_janitor_current_references() OWNER TO postgres;

COMMENT ON FUNCTION public.storage_janitor_current_references() IS 'Service-only, read-only current Storage reference snapshot; hashed identities and exact finalized-binding checks. No cleanup authorization.';

CREATE FUNCTION public.storage_janitor_discover_ledger_candidates(target_batch_size integer, target_now timestamp with time zone, target_cleanup_delay interval, target_reservation_grace interval) RETURNS TABLE(bucket_id text, object_name text, resource_kind text, resource_id uuid, lifecycle_class text, eligible_at timestamp with time zone, reason text, cleanup_token uuid, cleanup_generation bigint, storage_object_id uuid, storage_object_created_at timestamp with time zone, storage_object_updated_at timestamp with time zone, object_size_bytes bigint, object_exists boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  perform private.storage_janitor_assert_parameters(
    target_batch_size,
    target_cleanup_delay,
    target_reservation_grace
  );

  return query
  select
    binding.bucket_id,
    binding.object_name,
    binding.resource_kind,
    binding.resource_id,
    case
      when binding.state = 'cleanup' then 'lifecycle_known_cleanup'
      else 'stale_reservation'
    end,
    case
      when binding.state = 'cleanup'
        then binding.cleanup_requested_at + target_cleanup_delay
      else binding.expires_at + target_reservation_grace
    end,
    case
      when binding.state = 'cleanup'
        then 'explicit cleanup state and safety delay elapsed'
      else 'reservation expiry and additional resume grace elapsed'
    end,
    binding.cleanup_token,
    binding.cleanup_generation,
    object.id,
    object.created_at,
    object.updated_at,
    coalesce(
      binding.object_size_bytes,
      case
        when object.metadata ->> 'size' ~ '^[0-9]+$'
          and (object.metadata ->> 'size')::numeric <= 9223372036854775807
        then (object.metadata ->> 'size')::bigint
        else null::bigint
      end
    ),
    object.id is not null
  from private.storage_object_bindings as binding
  left join storage.objects as object
    on object.bucket_id = binding.bucket_id
   and object.name = binding.object_name
  where (
    (
      binding.state = 'cleanup'
      and binding.cleanup_token is not null
      and binding.cleanup_requested_at <= target_now - target_cleanup_delay
    )
    or (
      binding.state in ('reserved', 'ready', 'claimed')
      and binding.expires_at <= target_now - target_reservation_grace
    )
  )
  and private.storage_binding_reference_count(
    binding.bucket_id,
    binding.object_name
  ) = 0
  order by
    case
      when binding.state = 'cleanup' then binding.cleanup_requested_at
      else binding.expires_at
    end,
    binding.bucket_id,
    binding.object_name
  limit target_batch_size;
end;
$_$;

ALTER FUNCTION public.storage_janitor_discover_ledger_candidates(target_batch_size integer, target_now timestamp with time zone, target_cleanup_delay interval, target_reservation_grace interval) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.storage_janitor_discover_unbound_candidates(target_batch_size integer, target_now timestamp with time zone, target_unbound_minimum_age interval, target_reobservation_interval interval) RETURNS TABLE(bucket_id text, object_name text, lifecycle_class text, reason text, storage_object_id uuid, storage_object_created_at timestamp with time zone, storage_object_updated_at timestamp with time zone, object_size_bytes bigint, first_observed_at timestamp with time zone, last_observed_at timestamp with time zone, observation_count integer, manual_gate_eligible boolean, automatic_delete_enabled boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  perform private.storage_janitor_assert_parameters(
    target_batch_size,
    interval '15 minutes',
    interval '24 hours',
    target_unbound_minimum_age,
    target_reobservation_interval
  );

  return query
  select
    object.bucket_id,
    object.name,
    'unbound_orphan',
    case
      when object.created_at > target_now - target_unbound_minimum_age
        then 'object has not reached the unbound quarantine age'
      when observation.bucket_id is null
        then 'first persistent observation required'
      when observation.observation_count < 2
        or observation.last_observed_at < observation.first_observed_at + target_reobservation_interval
        then 'repeated observation after the minimum interval required'
      else 'manual cleanup gate may review; automatic unbound deletion is disabled'
    end,
    object.id,
    object.created_at,
    object.updated_at,
    case
      when object.metadata ->> 'size' ~ '^[0-9]+$'
        and (object.metadata ->> 'size')::numeric <= 9223372036854775807
      then (object.metadata ->> 'size')::bigint
      else null::bigint
    end,
    observation.first_observed_at,
    observation.last_observed_at,
    coalesce(observation.observation_count, 0),
    object.created_at <= target_now - target_unbound_minimum_age
      and observation.observation_count >= 2
      and observation.last_observed_at >= observation.first_observed_at + target_reobservation_interval,
    false
  from storage.objects as object
  left join private.storage_janitor_orphan_observations as observation
    on observation.bucket_id = object.bucket_id
   and observation.object_name = object.name
   and observation.storage_object_id = object.id
   and observation.status = 'quarantined'
  where object.bucket_id in ('choir-files', 'concert-recordings')
    and not exists (
      select 1
      from private.storage_object_bindings as binding
      where binding.bucket_id = object.bucket_id
        and binding.object_name = object.name
    )
    and private.storage_binding_reference_count(object.bucket_id, object.name) = 0
  order by object.created_at, object.bucket_id, object.name
  limit target_batch_size;
end;
$_$;

ALTER FUNCTION public.storage_janitor_discover_unbound_candidates(target_batch_size integer, target_now timestamp with time zone, target_unbound_minimum_age interval, target_reobservation_interval interval) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.storage_janitor_observe_unbound_candidate(target_bucket_id text, target_object_name text, target_storage_object_id uuid, target_storage_object_created_at timestamp with time zone, target_storage_object_updated_at timestamp with time zone, target_object_size_bytes bigint, target_now timestamp with time zone, target_reobservation_interval interval) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  object_row storage.objects%rowtype;
  observation private.storage_janitor_orphan_observations%rowtype;
begin
  perform private.storage_janitor_assert_parameters(
    1,
    interval '15 minutes',
    interval '24 hours',
    interval '30 days',
    target_reobservation_interval
  );

  select object.* into object_row
  from storage.objects as object
  where object.bucket_id = target_bucket_id
    and object.name = target_object_name;

  if not found
     or object_row.id is distinct from target_storage_object_id
     or object_row.created_at is distinct from target_storage_object_created_at
     or object_row.updated_at is distinct from target_storage_object_updated_at then
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'Storage object identity changed');
  end if;

  if exists (
    select 1 from private.storage_object_bindings as binding
    where binding.bucket_id = target_bucket_id
      and binding.object_name = target_object_name
  ) then
    update private.storage_janitor_orphan_observations
    set status = 'resolved',
        resolution_reason = 'binding appeared',
        last_observed_at = target_now
    where bucket_id = target_bucket_id
      and object_name = target_object_name
      and status = 'quarantined';
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'binding appeared');
  end if;

  if private.storage_binding_reference_count(target_bucket_id, target_object_name) <> 0 then
    update private.storage_janitor_orphan_observations
    set status = 'resolved',
        resolution_reason = 'DB reference appeared without binding',
        last_observed_at = target_now
    where bucket_id = target_bucket_id
      and object_name = target_object_name
      and status = 'quarantined';
    insert into private.storage_janitor_events (
      occurred_at, bucket_id, object_name, storage_object_id,
      lifecycle_class, result, detail
    ) values (
      target_now, target_bucket_id, target_object_name,
      target_storage_object_id, 'unbound_orphan', 'integrity_anomaly',
      'DB reference appeared without binding; automatic deletion refused'
    );
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'integrity anomaly: DB reference without binding');
  end if;

  select candidate.* into observation
  from private.storage_janitor_orphan_observations as candidate
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name
  for update;

  if not found or observation.storage_object_id is distinct from target_storage_object_id then
    insert into private.storage_janitor_orphan_observations (
      bucket_id, object_name, storage_object_id, object_created_at,
      object_updated_at, object_size_bytes, first_observed_at,
      last_observed_at, observation_count, status, resolution_reason
    ) values (
      target_bucket_id, target_object_name, target_storage_object_id,
      target_storage_object_created_at, target_storage_object_updated_at,
      target_object_size_bytes, target_now, target_now, 1,
      'quarantined', null
    )
    on conflict (bucket_id, object_name) do update
    set storage_object_id = excluded.storage_object_id,
        object_created_at = excluded.object_created_at,
        object_updated_at = excluded.object_updated_at,
        object_size_bytes = excluded.object_size_bytes,
        first_observed_at = excluded.first_observed_at,
        last_observed_at = excluded.last_observed_at,
        observation_count = 1,
        status = 'quarantined',
        resolution_reason = null
    returning * into observation;
  elsif observation.status = 'resolved' then
    update private.storage_janitor_orphan_observations
    set first_observed_at = target_now,
        last_observed_at = target_now,
        observation_count = 1,
        object_created_at = target_storage_object_created_at,
        object_updated_at = target_storage_object_updated_at,
        object_size_bytes = target_object_size_bytes,
        status = 'quarantined',
        resolution_reason = null
    where bucket_id = target_bucket_id and object_name = target_object_name
    returning * into observation;
  elsif target_now >= observation.last_observed_at + target_reobservation_interval then
    update private.storage_janitor_orphan_observations
    set last_observed_at = target_now,
        observation_count = observation_count + 1,
        object_updated_at = target_storage_object_updated_at,
        object_size_bytes = target_object_size_bytes
    where bucket_id = target_bucket_id and object_name = target_object_name
    returning * into observation;
  end if;

  insert into private.storage_janitor_events (
    occurred_at, bucket_id, object_name, storage_object_id,
    lifecycle_class, result, bytes_reclaimed
  ) values (
    target_now, target_bucket_id, target_object_name,
    target_storage_object_id, 'unbound_orphan', 'unbound_observed', null
  );

  return pg_catalog.jsonb_build_object(
    'status', 'quarantined',
    'observationCount', observation.observation_count,
    'firstObservedAt', observation.first_observed_at,
    'lastObservedAt', observation.last_observed_at,
    'automaticDeleteEnabled', false
  );
end;
$$;

ALTER FUNCTION public.storage_janitor_observe_unbound_candidate(target_bucket_id text, target_object_name text, target_storage_object_id uuid, target_storage_object_created_at timestamp with time zone, target_storage_object_updated_at timestamp with time zone, target_object_size_bytes bigint, target_now timestamp with time zone, target_reobservation_interval interval) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.storage_janitor_record_delete_failure(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_detail text, target_now timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  binding private.storage_object_bindings%rowtype;
begin
  select candidate.* into binding
  from private.storage_object_bindings as candidate
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name
    and candidate.state = 'cleanup'
    and candidate.cleanup_token = target_cleanup_token
    and candidate.cleanup_generation = target_cleanup_generation;

  if not found then
    raise exception using errcode = '42501', message = 'Storage janitor failure identity changed';
  end if;

  insert into private.storage_janitor_events (
    occurred_at, bucket_id, object_name, storage_object_id, resource_kind, resource_id, lifecycle_class, cleanup_token,
    cleanup_generation, result, detail
  ) values (
    target_now, binding.bucket_id, binding.object_name,
    target_storage_object_id, binding.resource_kind,
    binding.resource_id, 'lifecycle_known_cleanup', binding.cleanup_token,
    binding.cleanup_generation, 'delete_failed',
    pg_catalog.left(coalesce(target_detail, 'Storage API delete failed'), 512)
  );

  return true;
end;
$$;

ALTER FUNCTION public.storage_janitor_record_delete_failure(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_detail text, target_now timestamp with time zone) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.storage_janitor_revalidate_candidate(target_bucket_id text, target_object_name text, target_lifecycle_class text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_storage_object_updated_at timestamp with time zone, target_now timestamp with time zone, target_cleanup_delay interval, target_reservation_grace interval) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  binding private.storage_object_bindings%rowtype;
  object_row storage.objects%rowtype;
begin
  perform private.storage_janitor_assert_parameters(
    1,
    target_cleanup_delay,
    target_reservation_grace
  );

  select candidate.* into binding
  from private.storage_object_bindings as candidate
  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name
  for update;

  if not found then
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'binding identity changed');
  end if;
  if binding.state = 'finalized' then
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'binding is finalized');
  end if;
  if private.storage_binding_reference_count(target_bucket_id, target_object_name) <> 0 then
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'authoritative DB reference exists');
  end if;

  if target_lifecycle_class = 'stale_reservation' then
    if binding.state not in ('reserved', 'ready', 'claimed')
       or binding.expires_at > target_now - target_reservation_grace then
      return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'reservation is no longer stale');
    end if;

    update private.storage_object_bindings as candidate
    set state = 'cleanup',
        cleanup_token = coalesce(candidate.cleanup_token, extensions.gen_random_uuid()),
        cleanup_generation = candidate.cleanup_generation + 1,
        cleanup_requested_at = target_now,
        cleanup_authorized_by = null,
        cleanup_authorized_generation = null,
        cleanup_authorized_at = null,
        cleanup_authorization_expires_at = null,
        updated_at = pg_catalog.clock_timestamp()
    where candidate.bucket_id = target_bucket_id
      and candidate.object_name = target_object_name
    returning candidate.* into binding;

    insert into private.storage_janitor_events (
      occurred_at, bucket_id, object_name, resource_kind,
      resource_id, lifecycle_class, cleanup_token, cleanup_generation, result
    ) values (
      target_now, binding.bucket_id, binding.object_name,
      binding.resource_kind, binding.resource_id,
      'stale_reservation', binding.cleanup_token, binding.cleanup_generation,
      'prepared'
    );

    return pg_catalog.jsonb_build_object(
      'status', 'deferred',
      'reason', 'stale reservation entered cleanup safety delay',
      'cleanupToken', binding.cleanup_token,
      'cleanupGeneration', binding.cleanup_generation
    );
  end if;

  if target_lifecycle_class <> 'lifecycle_known_cleanup'
     or binding.state <> 'cleanup'
     or binding.cleanup_token is distinct from target_cleanup_token
     or binding.cleanup_generation is distinct from target_cleanup_generation
     or binding.cleanup_requested_at > target_now - target_cleanup_delay then
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'cleanup identity or safety delay changed');
  end if;

  select object.* into object_row
  from storage.objects as object
  where object.bucket_id = target_bucket_id
    and object.name = target_object_name;

  if found and (
    object_row.id is distinct from target_storage_object_id
    or object_row.updated_at is distinct from target_storage_object_updated_at
  ) then
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'Storage object identity changed');
  end if;
  if not found and target_storage_object_id is not null then
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'Storage object disappeared after discovery');
  end if;
  if found and target_storage_object_id is null then
    return pg_catalog.jsonb_build_object('status', 'blocked', 'reason', 'Storage object appeared after discovery');
  end if;

  return pg_catalog.jsonb_build_object(
    'status', 'ready',
    'bucket', binding.bucket_id,
    'objectName', binding.object_name,
    'organizationId', '00000000-0000-0000-0000-000000000001'::uuid,
    'resourceKind', binding.resource_kind,
    'resourceId', binding.resource_id,
    'lifecycleClass', 'lifecycle_known_cleanup',
    'cleanupToken', binding.cleanup_token,
    'cleanupGeneration', binding.cleanup_generation,
    'storageObjectId', object_row.id,
    'objectSizeBytes', coalesce(
      binding.object_size_bytes,
      case
        when object_row.metadata ->> 'size' ~ '^[0-9]+$'
          and (object_row.metadata ->> 'size')::numeric <= 9223372036854775807
        then (object_row.metadata ->> 'size')::bigint
        else null::bigint
      end
    ),
    'objectExists', object_row.id is not null
  );
end;
$_$;

ALTER FUNCTION public.storage_janitor_revalidate_candidate(target_bucket_id text, target_object_name text, target_lifecycle_class text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_storage_object_updated_at timestamp with time zone, target_now timestamp with time zone, target_cleanup_delay interval, target_reservation_grace interval) OWNER TO phase3_storage_owner;

CREATE FUNCTION public.touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;

ALTER FUNCTION public.touch_updated_at() OWNER TO postgres;

CREATE FUNCTION public.transfer_organization_ownership(target_membership_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target_role text;
  target_status text;
  organization_status text;
begin
  select * into actor
  from private.control_plane_actor('owner_transfer');

  if actor.membership_id = target_membership_id then
    raise exception 'Ownership target must be another active admin membership'
      using errcode = '22023';
  end if;

  perform 1
  from public.organization_memberships
  where id in (actor.membership_id, target_membership_id)
  order by id
  for update;

  select membership.role, membership.status
  into target_role, target_status
  from public.organization_memberships as membership
  where membership.id = target_membership_id;

  if not found or target_status <> 'active' or target_role <> 'admin' then
    raise exception 'Ownership target must be an active admin membership in the organization'
      using errcode = '22023';
  end if;

  select organization.status into organization_status
  from public.choir as organization
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
  for update;

  if not found or organization_status <> 'active' then
    raise exception 'Active organization was not found' using errcode = 'P0002';
  end if;

  update public.organization_memberships
  set role = 'owner'
  where id = target_membership_id;

  update public.organization_memberships
  set role = 'admin'
  where id = actor.membership_id
    and role = 'owner'
    and status = 'active';

  if not found then
    raise exception 'The ownership actor changed concurrently'
      using errcode = '40001';
  end if;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    'organization.ownership_transferred',
    'organization_membership',
    target_membership_id,
    jsonb_build_object('previous_owner_membership_id', actor.membership_id)
  );
end;
$$;

ALTER FUNCTION public.transfer_organization_ownership(target_membership_id uuid) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.transition_storage_historical_migration(target_source_entry_id text, target_checksum_sha256 text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  migration private.storage_historical_migrations%rowtype;
  changed_count integer;
begin
  if not exists (
    select 1
    from private.storage_historical_migration_gate as gate
    where gate.singleton and gate.enabled
  ) then
    raise exception using errcode = '42501', message = 'Historical Storage migration gate is disabled';
  end if;

  select candidate.* into migration
  from private.storage_historical_migrations as candidate
  where candidate.source_entry_id = target_source_entry_id
  for update;

  if migration.id is null
     or migration.target_checksum_sha256 is distinct from target_checksum_sha256 then
    raise exception using errcode = '42501', message = 'Historical migration checksum proof is invalid';
  end if;
  if migration.state in ('authoritative', 'verified') then
    return pg_catalog.jsonb_build_object(
      'migration_id', migration.id,
      'state', migration.state,
      'result', 'already_authoritative'
    );
  end if;
  if migration.state <> 'target_prepared' then
    raise exception using errcode = '55000', message = 'Historical migration target is not prepared';
  end if;

  if not exists (
    select 1
    from private.storage_object_bindings as source_binding
    where source_binding.bucket_id = migration.source_bucket_id
      and source_binding.object_name = migration.source_object_name
      and source_binding.resource_kind = migration.resource_kind
      and source_binding.resource_id = migration.resource_id
      and source_binding.state = 'finalized'
      and source_binding.is_legacy
  ) or not exists (
    select 1
    from private.storage_object_bindings as target_binding
    where target_binding.bucket_id = migration.target_bucket_id
      and target_binding.object_name = migration.target_object_name
      and target_binding.resource_kind = migration.resource_kind
      and target_binding.resource_id = migration.resource_id
      and target_binding.state = 'ready'
      and not target_binding.is_legacy
      and target_binding.historical_migration_id = migration.id
      and target_binding.object_size_bytes = migration.expected_size_bytes
  ) or not private.storage_binding_reference_exists(
    migration.source_bucket_id,
    migration.source_object_name,
    migration.resource_kind,
    migration.resource_id
  ) or private.storage_object_size_bytes(
    migration.source_bucket_id, migration.source_object_name
  ) is distinct from migration.expected_size_bytes
    or private.storage_object_size_bytes(
      migration.target_bucket_id, migration.target_object_name
    ) is distinct from migration.expected_size_bytes then
    raise exception using errcode = '42501', message = 'Historical migration transition revalidation failed';
  end if;

  update private.storage_object_bindings as target_binding
  set state = 'finalized',
      finalized_at = pg_catalog.clock_timestamp(),
      updated_at = pg_catalog.clock_timestamp()
  where target_binding.bucket_id = migration.target_bucket_id
    and target_binding.object_name = migration.target_object_name;

  changed_count := private.storage_historical_migration_switch_reference(
    migration,
    migration.source_object_name,
    migration.target_object_name
  );
  if changed_count <> 1 then
    raise exception using errcode = '42501', message = 'Historical authoritative DB reference changed unexpectedly';
  end if;

  update private.storage_object_bindings as source_binding
  set state = 'retired',
      updated_at = pg_catalog.clock_timestamp()
  where source_binding.bucket_id = migration.source_bucket_id
    and source_binding.object_name = migration.source_object_name;

  update private.storage_historical_migrations as candidate
  set state = 'authoritative',
      authority_switched_at = pg_catalog.clock_timestamp(),
      read_verified_at = null,
      rolled_back_at = null,
      updated_at = pg_catalog.clock_timestamp()
  where candidate.id = migration.id;

  return pg_catalog.jsonb_build_object(
    'migration_id', migration.id,
    'state', 'authoritative',
    'result', 'authority_switched'
  );
end;
$$;

ALTER FUNCTION public.transition_storage_historical_migration(target_source_entry_id text, target_checksum_sha256 text) OWNER TO phase3_storage_owner;

COMMENT ON FUNCTION public.transition_storage_historical_migration(target_source_entry_id text, target_checksum_sha256 text) IS 'Service-role-only atomic Phase 5H DB/binding authority switch; legacy source bytes and binding are retained.';

CREATE FUNCTION public.update_ensemble_metadata(target_ensemble_id uuid, target_name text, target_short_name text DEFAULT NULL::text) RETURNS TABLE(ensemble_id uuid, ensemble_name text, ensemble_short_name text, ensemble_status text, ensemble_sort_order integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor_user_id uuid := private.current_auth_user_id();
  actor_membership_id uuid;
  normalized_name text := pg_catalog.btrim(target_name);
  normalized_short_name text := nullif(pg_catalog.btrim(target_short_name), '');
  previous_name text;
  previous_short_name text;
begin
  if not private.has_org_capability(
    'content_management'
  ) then
    raise exception 'ensemble_management_not_authorized' using errcode = '42501';
  end if;

  if target_ensemble_id is null then
    raise exception 'ensemble_id_invalid' using errcode = '22023';
  end if;
  if normalized_name is null
     or pg_catalog.char_length(normalized_name) not between 1 and 120
     or normalized_name ~ '[[:cntrl:]]' then
    raise exception 'ensemble_name_invalid' using errcode = '22023';
  end if;
  if normalized_short_name is not null
     and (
       pg_catalog.char_length(normalized_short_name) > 60
       or normalized_short_name ~ '[[:cntrl:]]'
     ) then
    raise exception 'ensemble_short_name_invalid' using errcode = '22023';
  end if;

  select ensemble.name, ensemble.short_name
  into previous_name, previous_short_name
  from public.ensembles as ensemble
  where ensemble.id = target_ensemble_id
  for update;
  if not found then
    raise exception 'ensemble_not_found' using errcode = 'P0002';
  end if;

  select membership.id into actor_membership_id
  from public.organization_memberships as membership
  where membership.user_id = actor_user_id
    and membership.status = 'active'
    and membership.role in ('owner', 'admin');

  update public.ensembles as ensemble
  set name = normalized_name,
      short_name = normalized_short_name
  where ensemble.id = target_ensemble_id;

  if previous_name is distinct from normalized_name
     or previous_short_name is distinct from normalized_short_name then
    perform private.append_organization_audit_event(
      actor_user_id,
      actor_membership_id,
      'ensemble.renamed',
      'ensemble',
      target_ensemble_id,
      pg_catalog.jsonb_build_object(
        'name_changed', previous_name is distinct from normalized_name,
        'short_name_changed', previous_short_name is distinct from normalized_short_name
      )
    );
  end if;

  return query
  select ensemble.id, ensemble.name,
    ensemble.short_name, ensemble.status, ensemble.sort_order
  from public.ensembles as ensemble
  where ensemble.id = target_ensemble_id;
end;
$$;

ALTER FUNCTION public.update_ensemble_metadata(target_ensemble_id uuid, target_name text, target_short_name text) OWNER TO phase6_5h1_ensemble_management_owner;

CREATE FUNCTION public.update_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid, target_name text, target_short_name text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  normalized_name text := pg_catalog.btrim(coalesce(target_name, ''));
  normalized_short_name text := nullif(
    pg_catalog.btrim(coalesce(target_short_name, '')),
    ''
  );
begin
  select * into actor
  from private.control_plane_actor(
    'voice_groups_management'
  );

  if not private.ensemble_is_active(
    target_ensemble_id
  ) then
    raise exception 'Voice groups require an active Ensemble in the organization'
      using errcode = '23514';
  end if;

  if pg_catalog.char_length(normalized_name) not between 1 and 80
     or pg_catalog.lower(normalized_name) = 'all'
     or normalized_name ~ '[[:cntrl:]]'
     or (
       normalized_short_name is not null
       and (
         pg_catalog.char_length(normalized_short_name) not between 1 and 20
         or normalized_short_name ~ '[[:cntrl:]]'
       )
     ) then
    raise exception 'Voice group metadata is invalid' using errcode = '23514';
  end if;

  update public.voice_groups as voice_group
  set name = normalized_name,
      short_name = normalized_short_name
  where voice_group.ensemble_id = target_ensemble_id
    and voice_group.id = target_voice_group_id;

  if not found then
    raise exception 'Ensemble Voice Group was not found' using errcode = 'P0002';
  end if;
end;
$$;

ALTER FUNCTION public.update_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid, target_name text, target_short_name text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.update_member_ensemble_participation(target_membership_id uuid, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean DEFAULT false, target_guest_access_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target public.organization_memberships%rowtype;
  applied jsonb;
begin
  select * into actor
  from private.control_plane_actor('role_administration');
  if target_role not in ('member', 'guest', 'admin') then
    raise exception 'Invalid member role' using errcode = '22023';
  end if;
  select membership.* into target
  from public.organization_memberships as membership
  where membership.id = target_membership_id
  for update;
  if not found then
    raise exception 'membership_not_found' using errcode = 'P0002';
  end if;
  if target.status <> 'active' or target.role = 'owner' then
    raise exception 'Only an active non-owner membership can be changed'
      using errcode = '22023';
  end if;
  if target.user_id = actor.user_id and target_role <> target.role then
    raise exception 'Administrators cannot change their own role'
      using errcode = '42501';
  end if;

  update public.organization_memberships as membership
  set role = target_role,

      guest_can_view_sheet_music = case when target_role = 'guest'
        then coalesce(target_guest_can_view_sheet_music, false) else false end,
      guest_access_expires_at = case when target_role = 'guest'
        then target_guest_access_expires_at else null end,
      approved_at = coalesce(membership.approved_at, pg_catalog.now()),
      approved_by = coalesce(membership.approved_by, actor.user_id)
  where membership.id = target.id;

  applied := private.replace_organization_member_ensemble_assignments(target.id, target_role, target_ensemble_assignments
  );

  perform private.append_organization_audit_event(actor.user_id, actor.membership_id,
    'organization.membership_participation_updated',
    'organization_membership', target.id,
    pg_catalog.jsonb_build_object(
      'previous_role', target.role,
      'role', target_role,
      'ensemble_assignments', applied
    )
  );
end;
$$;

ALTER FUNCTION public.update_member_ensemble_participation(target_membership_id uuid, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.update_member_status(target_membership_id uuid, target_transition text, target_reason text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  actor record;
  target_snapshot public.organization_memberships%rowtype;
  target public.organization_memberships%rowtype;
  candidate_invitation record;
  resolved_status text;
  resolved_audit_action text;
  matching_invitation_count bigint := 0;
  matching_invitation_id uuid;
begin
  select * into actor
  from private.control_plane_actor(
    'membership_administration'
  );

  if target_transition = 'reject' then
    select membership.* into target_snapshot
    from public.organization_memberships as membership
    where membership.id = target_membership_id;

    if not found then
      raise exception 'Membership was not found' using errcode = 'P0002';
    end if;

    for candidate_invitation in
      select invitation.id
      from public.choir_invitations as invitation
      where invitation.accepted_at is null
        and invitation.cancelled_at is null
        and (
          invitation.auth_user_id = target_snapshot.user_id
          or (
            target_snapshot.email_normalized is not null
            and invitation.email_normalized = target_snapshot.email_normalized
          )
        )
      order by invitation.id
      for update
    loop
      matching_invitation_count := matching_invitation_count + 1;
      matching_invitation_id := candidate_invitation.id;
    end loop;

  end if;

  select membership.* into target
  from public.organization_memberships as membership
  where membership.id = target_membership_id
  for update;

  if not found then
    raise exception 'Membership was not found' using errcode = 'P0002';
  end if;

  if target_transition = 'reject'
     and (
       target.user_id is distinct from target_snapshot.user_id
       or target.email_normalized is distinct from target_snapshot.email_normalized
     ) then
    raise exception 'Membership identity changed during invitation decision'
      using errcode = '40001';
  end if;

  if target.role = 'owner' then
    raise exception 'Owner status changes require the ownership path'
      using errcode = '42501';
  end if;

  if target.user_id = actor.user_id then
    raise exception 'Administrators cannot change their own membership status'
      using errcode = '42501';
  end if;

  select transition.next_status, transition.audit_action
  into resolved_status, resolved_audit_action
  from (values
    ('reject', 'pending', 'rejected', 'organization.membership_rejected'),
    ('withdraw', 'pending', 'inactive', 'organization.membership_withdrawn'),
    ('deactivate', 'active', 'inactive', 'organization.membership_deactivated'),
    ('reactivate', 'inactive', 'active', 'organization.membership_reactivated'),
    ('block', 'active', 'blocked', 'organization.membership_blocked'),
    ('unblock', 'blocked', 'inactive', 'organization.membership_unblocked')
  ) as transition(operation, prior_status, next_status, audit_action)
  where transition.operation = target_transition
    and transition.prior_status = target.status;

  if resolved_status is null then
    raise exception 'The requested membership lifecycle transition is not allowed'
      using errcode = '22023';
  end if;

  update public.organization_memberships
  set status = resolved_status,
      approved_at = case
        when resolved_status = 'active' then coalesce(approved_at, pg_catalog.now())
        else approved_at
      end,
      approved_by = case
        when resolved_status = 'active' then coalesce(approved_by, actor.user_id)
        else approved_by
      end,
      deactivated_at = case
        when resolved_status = 'inactive' then pg_catalog.now()
        else null
      end,
      deactivated_by = case
        when resolved_status = 'inactive' then actor.user_id
        else null
      end,
      deactivation_reason = case
        when resolved_status = 'inactive'
          then nullif(pg_catalog.btrim(target_reason), '')
        else null
      end,
      rejected_at = case
        when resolved_status in ('rejected', 'blocked') then pg_catalog.now()
        else null
      end,
      rejected_by = case
        when resolved_status in ('rejected', 'blocked') then actor.user_id
        else null
      end,
      reject_reason = case
        when resolved_status in ('rejected', 'blocked')
          then nullif(pg_catalog.btrim(target_reason), '')
        else null
      end
  where id = target_membership_id;

  -- Preserve the existing validation order: the lifecycle transition is
  -- validated first even though its invitation rows must be locked first.
  if target_transition = 'reject' and matching_invitation_count > 1 then
    raise exception 'invitation_lifecycle_conflict' using errcode = '23505';
  end if;

  if target_transition = 'reject' and matching_invitation_count = 1 then
    update public.choir_invitations as invitation
    set cancelled_at = pg_catalog.now()
    where invitation.id = matching_invitation_id
      and invitation.accepted_at is null
      and invitation.cancelled_at is null;

    if not found then
      raise exception 'Invitation state changed during membership rejection'
        using errcode = '40001';
    end if;

    perform private.append_organization_audit_event(
      actor.user_id,
      actor.membership_id,
      'organization.invitation_cancelled',
      'choir_invitation',
      matching_invitation_id,
      pg_catalog.jsonb_build_object(
        'failed_record', false,
        'membership_withdrawn', false,
        'cancelled_by_membership_rejection', true
      )
    );
  end if;

  perform private.append_organization_audit_event(
    actor.user_id,
    actor.membership_id,
    resolved_audit_action,
    'organization_membership',
    target_membership_id,
    pg_catalog.jsonb_build_object(
      'previous_status', target.status,
      'status', resolved_status,
      'reason_provided', nullif(pg_catalog.btrim(target_reason), '') is not null,
      'invitations_cancelled', matching_invitation_count
    )
  );
end;
$$;

ALTER FUNCTION public.update_member_status(target_membership_id uuid, target_transition text, target_reason text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.update_organization_admin_governance(target_admins_can_manage_admins boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  updated_value boolean;
begin
  if target_admins_can_manage_admins is null then
    raise exception 'Organization Admin governance value is required'
      using errcode = '22004';
  end if;

  -- Reuse the owner-only permission check without initiating a transfer.
  perform 1
  from private.control_plane_actor('owner_transfer');

  update public.choir as organization
  set admins_can_manage_admins = target_admins_can_manage_admins
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
    and organization.status = 'active'

  returning organization.admins_can_manage_admins into updated_value;

  if not found then
    raise exception 'organization_governance_owner_required'
      using errcode = '42501';
  end if;

  return updated_value;
end;
$$;

ALTER FUNCTION public.update_organization_admin_governance(target_admins_can_manage_admins boolean) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.update_organization_metadata(target_organization_name text, target_organization_short_name text DEFAULT NULL::text) RETURNS TABLE(organization_name text, organization_short_name text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  normalized_name text := pg_catalog.btrim(target_organization_name);
  normalized_short_name text := nullif(
    pg_catalog.btrim(target_organization_short_name),
    ''
  );
begin
  if not private.has_org_capability(
       'organization_settings_management'
     ) then
    raise exception using
      errcode = '42501',
      message = 'Organization settings management is not authorized';
  end if;

  if normalized_name is null
     or pg_catalog.char_length(normalized_name) not between 1 and 120
     or normalized_name ~ '[[:cntrl:]]' then
    raise exception using
      errcode = '22023',
      message = 'Organization name is invalid';
  end if;

  if normalized_short_name is not null
     and (
       pg_catalog.char_length(normalized_short_name) > 60
       or normalized_short_name ~ '[[:cntrl:]]'
     ) then
    raise exception using
      errcode = '22023',
      message = 'Organization short name is invalid';
  end if;

  update public.choir
  set name = normalized_name
  where id = '00000000-0000-0000-0000-000000000001'::uuid
    and status = 'active';

  if not found then
    raise exception using
      errcode = '42501',
      message = 'Active organization settings are unavailable';
  end if;

  -- The name has already been synchronized. Finish the optional presentation fields.
  update public.organization_settings
  set organization_short_name = normalized_short_name
  where id = '00000000-0000-0000-0000-000000000001'::uuid
    and is_active = true;

  if not found then
    raise exception using
      errcode = '42501',
      message = 'Active organization settings are unavailable';
  end if;

  return query
  select
    organization.name,
    settings.organization_short_name
  from public.choir as organization
  join public.organization_settings as settings
    on settings.id = organization.id
  where organization.id = '00000000-0000-0000-0000-000000000001'::uuid
    and organization.status = 'active'

    and settings.is_active = true;
end;
$$;

ALTER FUNCTION public.update_organization_metadata(target_organization_name text, target_organization_short_name text) OWNER TO phase6_settings_owner;

CREATE FUNCTION public.update_profile_display_name(target_membership_id uuid, target_display_name text) RETURNS TABLE(display_name text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  requester_id uuid := private.current_auth_user_id();
  normalized_display_name text := pg_catalog.btrim(target_display_name);
begin
  if requester_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if not private.organization_is_active() then
    raise exception 'Organization is not active' using errcode = '42501';
  end if;
  if normalized_display_name = ''
     or pg_catalog.char_length(normalized_display_name) > 120 then
    raise exception 'Display name is invalid' using errcode = '22023';
  end if;

  return query
  update public.organization_memberships as membership
  set display_name = normalized_display_name
  where membership.id = target_membership_id
    and membership.user_id = requester_id
    and private.membership_allows_access(
      membership.status,
      membership.role,
      membership.guest_access_expires_at,
      membership.onboarding_method,
      membership.account_setup_status
    )
  returning membership.display_name;

  if not found then
    raise exception 'membership_not_found' using errcode = 'P0002';
  end if;
end;
$$;

ALTER FUNCTION public.update_profile_display_name(target_membership_id uuid, target_display_name text) OWNER TO phase3_control_plane_owner;

CREATE FUNCTION public.verify_storage_historical_migration_read(target_source_entry_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  migration private.storage_historical_migrations%rowtype;
begin
  select candidate.* into migration
  from private.storage_historical_migrations as candidate
  where candidate.source_entry_id = target_source_entry_id
  for update;

  if migration.id is null or migration.state not in ('authoritative', 'verified')
     or not private.storage_binding_reference_exists(
       migration.target_bucket_id,
       migration.target_object_name,
       migration.resource_kind,
       migration.resource_id
     ) or not exists (
       select 1
       from private.storage_object_bindings as binding
       where binding.bucket_id = migration.target_bucket_id
         and binding.object_name = migration.target_object_name
         and binding.resource_kind = migration.resource_kind
         and binding.resource_id = migration.resource_id
         and binding.state = 'finalized'
         and binding.historical_migration_id = migration.id
         and binding.object_size_bytes = migration.expected_size_bytes
     ) then
    raise exception using errcode = '42501', message = 'Historical target read authority is not current';
  end if;

  update private.storage_historical_migrations as candidate
  set state = 'verified',
      read_verified_at = coalesce(candidate.read_verified_at, pg_catalog.clock_timestamp()),
      updated_at = pg_catalog.clock_timestamp()
  where candidate.id = migration.id;

  return pg_catalog.jsonb_build_object(
    'migration_id', migration.id,
    'state', 'verified',
    'result', case when migration.state = 'verified' then 'already_verified' else 'read_verified' end
  );
end;
$$;

ALTER FUNCTION public.verify_storage_historical_migration_read(target_source_entry_id text) OWNER TO phase3_storage_owner;

CREATE TABLE private.account_deletion_requests (
    user_id uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT account_deletion_requests_status_check CHECK ((status = 'pending'::text))
);

ALTER TABLE private.account_deletion_requests OWNER TO choirspace_identity_owner;

COMMENT ON TABLE private.account_deletion_requests IS 'Server-authoritative deletion-pending lock for self-service global account deletion. Holds a user id, a status, and two timestamps -- never an email, a display name, or an organization. Cascades away when the Auth identity is deleted; a failed deletion leaves the account locked for an operator.';

CREATE TABLE private.auth_identity_evaluation_queue (
    user_id uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    last_result_code text,
    eligible_after timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    claimed_at timestamp with time zone,
    claim_token uuid,
    CONSTRAINT auth_identity_evaluation_queue_attempt_count_check CHECK ((attempt_count >= 0)),
    CONSTRAINT auth_identity_evaluation_queue_claim_state_check CHECK (((status = 'claiming'::text) = ((claimed_at IS NOT NULL) AND (claim_token IS NOT NULL)))),
    CONSTRAINT auth_identity_evaluation_queue_result_code_check CHECK (((last_result_code IS NULL) OR (last_result_code ~ '^[a-z][a-z0-9_]{0,59}$'::text))),
    CONSTRAINT auth_identity_evaluation_queue_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'claiming'::text, 'deleted'::text, 'skipped'::text, 'failed'::text])))
);

ALTER TABLE private.auth_identity_evaluation_queue OWNER TO phase3_control_plane_owner;

COMMENT ON TABLE private.auth_identity_evaluation_queue IS 'Private queue of Auth identities for deletion review. Holds only identifiers, lifecycle state, timing and result codes.';

COMMENT ON COLUMN private.auth_identity_evaluation_queue.last_result_code IS 'Closed vocabulary matching ^[a-z][a-z0-9_]{0,59}$. No address, display name, or raw provider error can be stored here.';

COMMENT ON COLUMN private.auth_identity_evaluation_queue.eligible_after IS 'Stable timestamp before which this identity must not be evaluated for deletion. Written once per enqueue from private.auth_identity_deletion_grace_period().';

COMMENT ON COLUMN private.auth_identity_evaluation_queue.claim_token IS 'Random token issued to exactly one worker per claim. A result recorded with a stale token is ignored, which is what makes a reclaimed job safe.';

CREATE TABLE private.identity_audit_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_user_id uuid,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id uuid,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_audit_events_metadata_check CHECK ((jsonb_typeof(metadata) = 'object'::text))
);

ALTER TABLE private.identity_audit_events OWNER TO postgres;

CREATE TABLE private.storage_historical_migration_gate (
    singleton boolean DEFAULT true NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT storage_historical_migration_gate_singleton_check CHECK (singleton)
);

ALTER TABLE private.storage_historical_migration_gate OWNER TO phase3_storage_owner;

COMMENT ON TABLE private.storage_historical_migration_gate IS 'Disabled by default. A separately approved database operation must enable historical Storage preparation/forward transition; rollback remains available.';

CREATE TABLE private.storage_janitor_events (
    id bigint NOT NULL,
    occurred_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    bucket_id text NOT NULL,
    object_name text NOT NULL,
    storage_object_id uuid,
    resource_kind text,
    resource_id uuid,
    lifecycle_class text NOT NULL,
    cleanup_token uuid,
    cleanup_generation bigint,
    result text NOT NULL,
    bytes_reclaimed bigint,
    detail text,
    CONSTRAINT storage_janitor_event_bucket_check CHECK ((bucket_id = ANY (ARRAY['choir-files'::text, 'concert-recordings'::text]))),
    CONSTRAINT storage_janitor_event_bytes_check CHECK (((bytes_reclaimed IS NULL) OR (bytes_reclaimed >= 0))),
    CONSTRAINT storage_janitor_event_class_check CHECK ((lifecycle_class = ANY (ARRAY['lifecycle_known_cleanup'::text, 'stale_reservation'::text, 'unbound_orphan'::text]))),
    CONSTRAINT storage_janitor_event_detail_check CHECK (((detail IS NULL) OR (length(detail) <= 512))),
    CONSTRAINT storage_janitor_event_result_check CHECK ((result = ANY (ARRAY['prepared'::text, 'deleted'::text, 'already_missing'::text, 'delete_failed'::text, 'unbound_observed'::text, 'unbound_resolved'::text, 'integrity_anomaly'::text])))
);

ALTER TABLE private.storage_janitor_events OWNER TO phase3_storage_owner;

COMMENT ON TABLE private.storage_janitor_events IS 'Private operational audit evidence for exact Storage janitor identities, decisions, results, and reclaimed bytes.';

ALTER TABLE private.storage_janitor_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME private.storage_janitor_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE private.storage_janitor_orphan_observations (
    bucket_id text NOT NULL,
    object_name text NOT NULL,
    storage_object_id uuid NOT NULL,
    object_created_at timestamp with time zone NOT NULL,
    object_updated_at timestamp with time zone NOT NULL,
    object_size_bytes bigint,
    first_observed_at timestamp with time zone NOT NULL,
    last_observed_at timestamp with time zone NOT NULL,
    observation_count integer NOT NULL,
    status text DEFAULT 'quarantined'::text NOT NULL,
    resolution_reason text,
    CONSTRAINT storage_janitor_orphan_bucket_check CHECK ((bucket_id = ANY (ARRAY['choir-files'::text, 'concert-recordings'::text]))),
    CONSTRAINT storage_janitor_orphan_count_check CHECK ((observation_count > 0)),
    CONSTRAINT storage_janitor_orphan_size_check CHECK (((object_size_bytes IS NULL) OR (object_size_bytes >= 0))),
    CONSTRAINT storage_janitor_orphan_status_check CHECK ((((status = 'quarantined'::text) AND (resolution_reason IS NULL)) OR ((status = 'resolved'::text) AND (resolution_reason IS NOT NULL)))),
    CONSTRAINT storage_janitor_orphan_time_check CHECK ((last_observed_at >= first_observed_at))
);

ALTER TABLE private.storage_janitor_orphan_observations OWNER TO phase3_storage_owner;

COMMENT ON TABLE private.storage_janitor_orphan_observations IS 'Persistent quarantine evidence for exact unbound Storage object identities. It never authorizes automatic deletion.';

CREATE TABLE private.storage_object_bindings (
    bucket_id text NOT NULL,
    object_name text NOT NULL,
    resource_kind text NOT NULL,
    resource_id uuid,
    reservation_token uuid,
    reserved_by uuid,
    state text NOT NULL,
    expires_at timestamp with time zone,
    finalized_at timestamp with time zone,
    cleanup_token uuid,
    cleanup_generation bigint DEFAULT 0 NOT NULL,
    cleanup_requested_at timestamp with time zone,
    cleanup_authorized_by uuid,
    cleanup_authorized_generation bigint,
    cleanup_authorized_at timestamp with time zone,
    cleanup_authorization_expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    is_legacy boolean DEFAULT false NOT NULL,
    object_size_bytes bigint,
    historical_migration_id uuid,
    reserved_size_bytes bigint,
    CONSTRAINT storage_binding_path_identity CHECK ((is_legacy OR private.storage_binding_identity_is_consistent(bucket_id, object_name, resource_kind, resource_id))),
    CONSTRAINT storage_bindings_finalized_size_check CHECK ((is_legacy OR (state <> 'finalized'::text) OR (object_size_bytes IS NOT NULL))),
    CONSTRAINT storage_object_bindings_bucket_kind_check CHECK ((((bucket_id = 'choir-files'::text) AND (resource_kind = ANY (ARRAY['piece_file'::text, 'piece_reference_recording'::text, 'learning_resource_pdf'::text, 'learning_resource_musicxml'::text, 'learning_resource_audio'::text]))) OR ((bucket_id = 'concert-recordings'::text) AND (resource_kind = 'concert_recording'::text)))),
    CONSTRAINT storage_object_bindings_cleanup_state_check CHECK ((((state = 'cleanup'::text) AND (cleanup_token IS NOT NULL) AND (cleanup_generation > 0) AND (cleanup_requested_at IS NOT NULL) AND (((cleanup_authorized_by IS NULL) AND (cleanup_authorized_generation IS NULL) AND (cleanup_authorized_at IS NULL) AND (cleanup_authorization_expires_at IS NULL)) OR ((cleanup_authorized_by IS NOT NULL) AND (cleanup_authorized_generation IS NOT NULL) AND (cleanup_authorized_generation = cleanup_generation) AND (cleanup_authorized_generation > 0) AND (cleanup_authorized_at IS NOT NULL) AND (cleanup_authorized_at >= cleanup_requested_at) AND (cleanup_authorization_expires_at IS NOT NULL) AND (cleanup_authorization_expires_at = (cleanup_authorized_at + '00:15:00'::interval))))) OR ((state = ANY (ARRAY['released'::text, 'retired'::text])) AND (cleanup_generation >= 0) AND (((cleanup_generation = 0) AND (cleanup_token IS NULL) AND (cleanup_requested_at IS NULL)) OR ((cleanup_generation > 0) AND (cleanup_token IS NOT NULL) AND (cleanup_requested_at IS NOT NULL))) AND (cleanup_authorized_by IS NULL) AND (cleanup_authorized_generation IS NULL) AND (cleanup_authorized_at IS NULL) AND (cleanup_authorization_expires_at IS NULL)) OR ((state <> ALL (ARRAY['cleanup'::text, 'released'::text, 'retired'::text])) AND (cleanup_token IS NULL) AND (cleanup_generation = 0) AND (cleanup_requested_at IS NULL) AND (cleanup_authorized_by IS NULL) AND (cleanup_authorized_generation IS NULL) AND (cleanup_authorized_at IS NULL) AND (cleanup_authorization_expires_at IS NULL)))),
    CONSTRAINT storage_object_bindings_identity_check CHECK (((is_legacy AND (historical_migration_id IS NULL) AND (state = ANY (ARRAY['finalized'::text, 'cleanup'::text, 'retired'::text])) AND (resource_id IS NOT NULL) AND (reservation_token IS NULL) AND (reserved_by IS NULL)) OR ((NOT is_legacy) AND (historical_migration_id IS NULL) AND (reservation_token IS NOT NULL) AND (reserved_by IS NOT NULL) AND (expires_at IS NOT NULL)) OR ((NOT is_legacy) AND (historical_migration_id IS NOT NULL) AND (state = ANY (ARRAY['ready'::text, 'cleanup'::text, 'finalized'::text, 'retired'::text])) AND (resource_id IS NOT NULL) AND (reservation_token IS NULL) AND (reserved_by IS NULL) AND (expires_at IS NULL)))),
    CONSTRAINT storage_object_bindings_object_size_check CHECK (((object_size_bytes IS NULL) OR (object_size_bytes >= 0))),
    CONSTRAINT storage_object_bindings_reserved_size_check CHECK (((reserved_size_bytes IS NULL) OR (reserved_size_bytes > 0))),
    CONSTRAINT storage_object_bindings_resource_state_check CHECK ((((state = ANY (ARRAY['reserved'::text, 'released'::text, 'expired'::text])) AND (resource_id IS NULL)) OR ((state = ANY (ARRAY['ready'::text, 'claimed'::text, 'finalized'::text, 'retired'::text])) AND (resource_id IS NOT NULL)) OR (state = 'cleanup'::text))),
    CONSTRAINT storage_object_bindings_state_check CHECK ((state = ANY (ARRAY['reserved'::text, 'ready'::text, 'claimed'::text, 'cleanup'::text, 'finalized'::text, 'released'::text, 'expired'::text, 'retired'::text])))
);

ALTER TABLE private.storage_object_bindings OWNER TO phase3_storage_owner;

COMMENT ON COLUMN private.storage_object_bindings.object_size_bytes IS 'Storage byte count captured at finalization and verified when copying a managed object.';

COMMENT ON COLUMN private.storage_object_bindings.historical_migration_id IS 'Non-null only for canonical bindings prepared by the narrow Phase 5H historical migration control plane.';

COMMENT ON COLUMN private.storage_object_bindings.reserved_size_bytes IS 'Immutable exact proposed object bytes supplied at the trusted reservation boundary and verified against Storage metadata at finalization.';

CREATE TABLE public.bulk_member_operation_rows (
    operation_id uuid NOT NULL,
    row_id text NOT NULL,
    email_normalized text NOT NULL,
    status text NOT NULL,
    message text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bulk_member_operation_rows_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'processing'::text, 'invited'::text, 'membership_added'::text, 'resent'::text, 'failed'::text, 'uncertain'::text, 'already_member'::text, 'already_invited'::text, 'blocked'::text, 'invalid'::text, 'skipped'::text, 'ensemble_required'::text])))
);

ALTER TABLE public.bulk_member_operation_rows OWNER TO postgres;

CREATE TABLE public.bulk_member_operations (
    id uuid NOT NULL,
    actor_membership_id uuid NOT NULL,
    rows jsonb NOT NULL,
    lease_id uuid,
    lease_until timestamp with time zone DEFAULT '-infinity'::timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bulk_member_operations_rows_check CHECK (((jsonb_typeof(rows) = 'array'::text) AND ((jsonb_array_length(rows) >= 1) AND (jsonb_array_length(rows) <= 100))))
);

ALTER TABLE public.bulk_member_operations OWNER TO postgres;

CREATE TABLE public.calendar_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    event_type text DEFAULT 'other'::text NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone,
    location text,
    description text,
    visibility text DEFAULT 'members'::text NOT NULL,
    is_cancelled boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    archived_at timestamp with time zone,
    member_hidden_at timestamp with time zone,
    CONSTRAINT calendar_events_ends_after_start_check CHECK (((ends_at IS NULL) OR (ends_at >= starts_at))),
    CONSTRAINT calendar_events_event_type_check CHECK ((event_type = ANY (ARRAY['other'::text, 'workshop'::text, 'sectional'::text, 'social'::text, 'recording'::text, 'deadline'::text, 'meeting'::text, 'tour'::text, 'admin'::text]))),
    CONSTRAINT calendar_events_visibility_check CHECK ((visibility = ANY (ARRAY['members'::text, 'admins'::text])))
);

ALTER TABLE public.calendar_events OWNER TO postgres;

CREATE TABLE public.calendar_retention_policy (
    id boolean DEFAULT true NOT NULL,
    archive_before date,
    member_hide_before date,
    admin_delete_before date,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT calendar_retention_policy_order_check CHECK ((((archive_before IS NULL) OR (member_hide_before IS NULL) OR (member_hide_before <= archive_before)) AND ((member_hide_before IS NULL) OR (admin_delete_before IS NULL) OR (admin_delete_before <= member_hide_before)))),
    CONSTRAINT calendar_retention_policy_singleton_check CHECK (id)
);

ALTER TABLE public.calendar_retention_policy OWNER TO postgres;

CREATE TABLE public.calendar_subscription_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_membership_id uuid NOT NULL,
    token_hash text NOT NULL,
    token_ciphertext text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_rotated_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT calendar_subscription_tokens_ciphertext_check CHECK (((char_length(token_ciphertext) >= 80) AND (char_length(token_ciphertext) <= 2048) AND (token_ciphertext !~ '[[:space:]]'::text))),
    CONSTRAINT calendar_subscription_tokens_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))
);

ALTER TABLE public.calendar_subscription_tokens OWNER TO postgres;

COMMENT ON TABLE public.calendar_subscription_tokens IS 'One private bearer-token subscription per exact Organization Membership. Stores SHA-256 lookup material and AES-GCM ciphertext, never plaintext.';

CREATE TABLE public.choir (
    id uuid NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    admins_can_manage_admins boolean DEFAULT true NOT NULL,
    CONSTRAINT singleton_choir CHECK (((id = '00000000-0000-0000-0000-000000000001'::uuid) AND (slug = 'choirspace'::text) AND (status = 'active'::text))),
    CONSTRAINT organizations_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 120))),
    CONSTRAINT organizations_slug_check CHECK (((slug = lower(slug)) AND (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text) AND ((char_length(slug) >= 1) AND (char_length(slug) <= 80)))),
    CONSTRAINT organizations_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text, 'archived'::text, 'deleting'::text])))
);

ALTER TABLE public.choir OWNER TO postgres;

COMMENT ON TABLE public.choir IS 'Singleton for the choir name, governance and owner lock.';

COMMENT ON COLUMN public.choir.admins_can_manage_admins IS 'When true, active Admins may manage Admin authority in this organization. The active Owner is always allowed; ordinary member and guest administration is unaffected.';

CREATE TABLE public.choir_invitation_ensemble_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    invitation_id uuid NOT NULL,
    ensemble_id uuid NOT NULL,
    voice_group_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.choir_invitation_ensemble_assignments OWNER TO postgres;

COMMENT ON TABLE public.choir_invitation_ensemble_assignments IS 'Non-authoritative invitation intent: one exact active Ensemble and optional same-Ensemble Voice Group per invitation, materialized only during an authorized onboarding transition.';

CREATE TABLE public.concert_program_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    concert_id uuid NOT NULL,
    item_type text NOT NULL,
    piece_id uuid,
    title text,
    sort_order integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_encore boolean DEFAULT false NOT NULL,
    CONSTRAINT concert_program_items_encore_check CHECK (((NOT is_encore) OR (item_type = 'piece'::text))),
    CONSTRAINT concert_program_items_payload_check CHECK ((((item_type = 'piece'::text) AND (piece_id IS NOT NULL) AND (title IS NULL)) OR ((item_type = ANY (ARRAY['break'::text, 'song'::text])) AND (piece_id IS NULL) AND (NULLIF(btrim(title), ''::text) IS NOT NULL) AND (char_length(title) <= 120)))),
    CONSTRAINT concert_program_items_sort_order_check CHECK ((sort_order > 0)),
    CONSTRAINT concert_program_items_type_check CHECK ((item_type = ANY (ARRAY['piece'::text, 'break'::text, 'song'::text])))
);

ALTER TABLE public.concert_program_items OWNER TO postgres;

COMMENT ON TABLE public.concert_program_items IS 'Canonical ordered Concert Mode program. project_pieces remains a unique-Piece compatibility projection.';

COMMENT ON COLUMN public.concert_program_items.sort_order IS 'Explicit performance order; never derived from Piece title or creation time.';

COMMENT ON COLUMN public.concert_program_items.is_encore IS 'Encore designation for this performance appearance.';

CREATE TABLE public.ensemble_memberships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_membership_id uuid NOT NULL,
    ensemble_id uuid NOT NULL,
    voice_group_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.ensemble_memberships OWNER TO postgres;

COMMENT ON TABLE public.ensemble_memberships IS 'Canonical exact-Ensemble participant association. Voice Group is nullable and scoped to the same Ensemble.';

COMMENT ON COLUMN public.ensemble_memberships.organization_membership_id IS 'Canonical Organization membership identity. Hard deletion cascades this authorization-bearing association; inactive parent membership grants no access.';

COMMENT ON COLUMN public.ensemble_memberships.voice_group_id IS 'Optional Voice Group assignment inside this exact Ensemble; a person may have a different assignment in every Ensemble.';

CREATE TABLE public.ensemble_piece_file_audiences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ensemble_id uuid NOT NULL,
    ensemble_piece_id uuid NOT NULL,
    piece_id uuid NOT NULL,
    piece_file_id uuid NOT NULL,
    audience_scope text DEFAULT 'all'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ensemble_piece_file_audiences_audience_scope_check CHECK ((audience_scope = ANY (ARRAY['all'::text, 'selected'::text])))
);

ALTER TABLE public.ensemble_piece_file_audiences OWNER TO postgres;

COMMENT ON TABLE public.ensemble_piece_file_audiences IS 'Canonical exact-Ensemble Piece-file audience header; no legacy Piece-file audience fallback remains.';

CREATE TABLE public.ensemble_piece_file_voice_groups (
    ensemble_id uuid NOT NULL,
    audience_id uuid NOT NULL,
    voice_group_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.ensemble_piece_file_voice_groups OWNER TO postgres;

COMMENT ON TABLE public.ensemble_piece_file_voice_groups IS 'Selected same-Ensemble Voice Groups for an Ensemble Piece-file audience.';

CREATE TABLE public.ensemble_pieces (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ensemble_id uuid NOT NULL,
    piece_id uuid NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ensemble_pieces_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text])))
);

ALTER TABLE public.ensemble_pieces OWNER TO postgres;

COMMENT ON TABLE public.ensemble_pieces IS 'Exact Ensemble usage of an Organization-owned reusable Piece. Archiving this row never deletes the Piece or shared Piece assets.';

CREATE TABLE public.ensemble_practice_section_audiences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ensemble_id uuid NOT NULL,
    ensemble_piece_id uuid NOT NULL,
    piece_id uuid NOT NULL,
    practice_section_id uuid NOT NULL,
    audience_scope text DEFAULT 'all'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ensemble_practice_section_audiences_audience_scope_check CHECK ((audience_scope = ANY (ARRAY['all'::text, 'selected'::text])))
);

ALTER TABLE public.ensemble_practice_section_audiences OWNER TO postgres;

COMMENT ON TABLE public.ensemble_practice_section_audiences IS 'Per-Ensemble activation, order, and Voice Group audience for one reusable Piece-owned difficult passage.';

CREATE TABLE public.ensemble_practice_section_voice_groups (
    ensemble_id uuid NOT NULL,
    audience_id uuid NOT NULL,
    voice_group_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.ensemble_practice_section_voice_groups OWNER TO postgres;

COMMENT ON TABLE public.ensemble_practice_section_voice_groups IS 'Selected same-Ensemble Voice Groups for an Ensemble difficult-passage audience.';

CREATE TABLE public.ensembles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    short_name text,
    status text DEFAULT 'active'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ensembles_name_check CHECK (((name = btrim(name)) AND ((char_length(name) >= 1) AND (char_length(name) <= 120)) AND (name !~ '[[:cntrl:]]'::text))),
    CONSTRAINT ensembles_short_name_check CHECK (((short_name IS NULL) OR ((short_name = btrim(short_name)) AND ((char_length(short_name) >= 1) AND (char_length(short_name) <= 60)) AND (short_name !~ '[[:cntrl:]]'::text)))),
    CONSTRAINT ensembles_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text])))
);

ALTER TABLE public.ensembles OWNER TO postgres;

COMMENT ON TABLE public.ensembles IS 'Ensembles inside an Organization. Choirspace Production initial identity was deterministically backfilled by Phase 6.5I2 from the reviewed I1 manifest.';

COMMENT ON COLUMN public.ensembles.id IS 'Immutable Ensemble UUID and sole Ensemble identity.';

COMMENT ON COLUMN public.ensembles.name IS 'Mutable normalized display name. It is neither unique nor an authorization or routing key.';

COMMENT ON COLUMN public.ensembles.short_name IS 'Optional normalized display abbreviation; blank input is stored as null.';

COMMENT ON COLUMN public.ensembles.status IS 'An ensemble can be active or archived. Archiving leaves its history intact.';

CREATE TABLE public.guided_practice_settings (
    ensemble_id uuid NOT NULL,
    settings jsonb NOT NULL,
    CONSTRAINT guided_practice_settings_settings_check CHECK (((jsonb_typeof(settings) = 'object'::text) AND (octet_length((settings)::text) <= 65536)))
);

ALTER TABLE public.guided_practice_settings OWNER TO postgres;

COMMENT ON TABLE public.guided_practice_settings IS 'Admin-managed Guided Practice defaults. Source references only narrow authorized content; they never grant access.';

CREATE TABLE public.learning_resources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    slug text NOT NULL,
    category text NOT NULL,
    description text,
    resource_type text DEFAULT 'pdf'::text,
    file_path text,
    external_url text,
    youtube_video_id text,
    difficulty text DEFAULT 'beginner'::text,
    estimated_minutes integer,
    sort_order integer,
    is_visible boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    musicxml_file_path text,
    audio_file_path text,
    musicxml_renderer text DEFAULT 'osmd'::text NOT NULL,
    default_tempo_bpm integer DEFAULT 100 NOT NULL,
    allow_transposition boolean DEFAULT false NOT NULL,
    min_transpose_semitones integer DEFAULT '-5'::integer NOT NULL,
    max_transpose_semitones integer DEFAULT 5 NOT NULL,
    default_transpose_semitones integer DEFAULT 0 NOT NULL,
    allow_looping boolean DEFAULT true NOT NULL,
    is_first_step boolean DEFAULT false NOT NULL,
    default_warmup_direction text DEFAULT 'up'::text NOT NULL,
    CONSTRAINT learning_resources_default_tempo_bpm_check CHECK (((default_tempo_bpm >= 40) AND (default_tempo_bpm <= 200))),
    CONSTRAINT learning_resources_default_warmup_direction_check CHECK ((default_warmup_direction = ANY (ARRAY['up'::text, 'down'::text]))),
    CONSTRAINT learning_resources_musicxml_renderer_check CHECK ((musicxml_renderer = ANY (ARRAY['osmd'::text, 'alphatab'::text]))),
    CONSTRAINT learning_resources_resource_type_check CHECK ((resource_type = ANY (ARRAY['pdf'::text, 'youtube'::text, 'pdf_youtube'::text, 'external_link'::text, 'article'::text, 'exercise'::text, 'musicxml_exercise'::text]))),
    CONSTRAINT learning_resources_transpose_range_check CHECK (((min_transpose_semitones <= default_transpose_semitones) AND (default_transpose_semitones <= max_transpose_semitones)))
);

ALTER TABLE public.learning_resources OWNER TO postgres;

CREATE TABLE public.measure_time_map_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    map_id uuid NOT NULL,
    play_index integer NOT NULL,
    internal_measure integer NOT NULL,
    external_measure text,
    occurrence integer DEFAULT 1 NOT NULL,
    start_seconds numeric,
    end_seconds numeric,
    duration_seconds numeric,
    needs_review boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT measure_time_map_entries_internal_measure_check CHECK ((internal_measure > 0)),
    CONSTRAINT measure_time_map_entries_occurrence_check CHECK ((occurrence > 0)),
    CONSTRAINT measure_time_map_entries_play_index_check CHECK ((play_index > 0))
);

ALTER TABLE public.measure_time_map_entries OWNER TO postgres;

CREATE TABLE public.measure_time_maps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_id uuid NOT NULL,
    audio_file_id uuid NOT NULL,
    source text DEFAULT 'sibelius_plugin'::text NOT NULL,
    playback_order_string text,
    entry_count integer DEFAULT 0 NOT NULL,
    has_review_items boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    imported_by uuid,
    imported_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    loop_end_trim_ms integer DEFAULT 100 NOT NULL,
    reference_bpm numeric,
    CONSTRAINT measure_time_maps_entry_count_check CHECK ((entry_count >= 0)),
    CONSTRAINT measure_time_maps_loop_end_trim_ms_check CHECK (((loop_end_trim_ms >= 0) AND (loop_end_trim_ms <= 300))),
    CONSTRAINT measure_time_maps_reference_bpm_check CHECK (((reference_bpm IS NULL) OR ((reference_bpm >= (40)::numeric) AND (reference_bpm <= (240)::numeric))))
);

ALTER TABLE public.measure_time_maps OWNER TO postgres;

CREATE TABLE public.musicxml_part_mappings (
    piece_file_id uuid NOT NULL,
    source_part_id text NOT NULL,
    source_revision text NOT NULL,
    voice_group_id uuid,
    role text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT musicxml_part_mappings_role_check CHECK ((role = ANY (ARRAY['voice'::text, 'accompaniment'::text, 'other'::text]))),
    CONSTRAINT musicxml_part_mappings_role_target_check CHECK ((((role = 'voice'::text) AND (voice_group_id IS NOT NULL)) OR ((role = ANY (ARRAY['accompaniment'::text, 'other'::text])) AND (voice_group_id IS NULL)))),
    CONSTRAINT musicxml_part_mappings_source_part_id_check CHECK (((char_length(btrim(source_part_id)) >= 1) AND (char_length(btrim(source_part_id)) <= 240)))
);

ALTER TABLE public.musicxml_part_mappings OWNER TO postgres;

COMMENT ON TABLE public.musicxml_part_mappings IS 'Optional exact-revision MusicXML source-part mapping to a canonical voice group or non-voice role.';

CREATE TABLE public.musicxml_playback_analyses (
    piece_file_id uuid NOT NULL,
    source_revision text NOT NULL,
    schema_version integer NOT NULL,
    compiler_version text NOT NULL,
    status text NOT NULL,
    playable boolean NOT NULL,
    reasons text[] DEFAULT '{}'::text[] NOT NULL,
    warnings text[] DEFAULT '{}'::text[] NOT NULL,
    detected_parts jsonb DEFAULT '[]'::jsonb NOT NULL,
    analysis_error_code text,
    analyzed_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT musicxml_playback_analyses_diagnostics_budget_check CHECK ((private.musicxml_diagnostics_within_budget(reasons) AND private.musicxml_diagnostics_within_budget(warnings) AND (octet_length(source_revision) <= 4096) AND (octet_length(compiler_version) <= 128) AND ((analysis_error_code IS NULL) OR (octet_length(analysis_error_code) <= 256)))),
    CONSTRAINT musicxml_playback_analyses_parts_array_check CHECK ((jsonb_typeof(detected_parts) = 'array'::text)),
    CONSTRAINT musicxml_playback_analyses_parts_budget_check CHECK (private.musicxml_parts_within_budget(detected_parts)),
    CONSTRAINT musicxml_playback_analyses_playable_status_check CHECK (((playable AND (status = ANY (ARRAY['ready'::text, 'ready_with_limitations'::text]))) OR ((NOT playable) AND (status = 'unavailable'::text)))),
    CONSTRAINT musicxml_playback_analyses_status_check CHECK ((status = ANY (ARRAY['ready'::text, 'ready_with_limitations'::text, 'unavailable'::text])))
);

ALTER TABLE public.musicxml_playback_analyses OWNER TO postgres;

COMMENT ON TABLE public.musicxml_playback_analyses IS 'Versioned product compatibility result for one exact MusicXML Piece-file revision.';

CREATE TABLE public.organization_audit_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_user_id uuid,
    actor_membership_id uuid,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id uuid,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT organization_audit_events_action_check CHECK (((char_length(btrim(action)) >= 1) AND (char_length(btrim(action)) <= 120))),
    CONSTRAINT organization_audit_events_metadata_object_check CHECK ((jsonb_typeof(metadata) = 'object'::text)),
    CONSTRAINT organization_audit_events_target_type_check CHECK (((char_length(btrim(target_type)) >= 1) AND (char_length(btrim(target_type)) <= 120)))
);

ALTER TABLE public.organization_audit_events OWNER TO postgres;

COMMENT ON TABLE public.organization_audit_events IS 'Append-only organization-scoped audit evidence. Direct authenticated writes are prohibited.';

COMMENT ON COLUMN public.organization_audit_events.actor_membership_id IS 'Historical membership identifier of the actor. Deliberately not a foreign key, like target_id beside it: the organization keeps its record of who acted after the membership row itself is removed. Validated against the organization when the event is written.';

CREATE TABLE public.organization_memberships (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    email_normalized text,
    display_name text,
    role text NOT NULL,
    status text NOT NULL,
    guest_can_view_sheet_music boolean DEFAULT false NOT NULL,
    guest_access_expires_at timestamp with time zone,
    approved_at timestamp with time zone,
    approved_by uuid,
    deactivated_at timestamp with time zone,
    deactivated_by uuid,
    deactivation_reason text,
    rejected_at timestamp with time zone,
    rejected_by uuid,
    reject_reason text,
    onboarding_method text NOT NULL,
    account_setup_status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT organization_memberships_account_setup_status_check CHECK ((account_setup_status = ANY (ARRAY['ready'::text, 'invited'::text, 'setup_required'::text, 'delivery_failed'::text]))),
    CONSTRAINT organization_memberships_email_normalized_check CHECK (((email_normalized IS NULL) OR (email_normalized = lower(btrim(email_normalized))))),
    CONSTRAINT organization_memberships_onboarding_method_check CHECK ((onboarding_method = ANY (ARRAY['self_signup'::text, 'admin_invite'::text, 'admin_created'::text]))),
    CONSTRAINT organization_memberships_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'member'::text, 'guest'::text]))),
    CONSTRAINT organization_memberships_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'inactive'::text, 'rejected'::text, 'blocked'::text])))
);

ALTER TABLE public.organization_memberships OWNER TO postgres;

COMMENT ON TABLE public.organization_memberships IS 'Canonical organization-scoped membership model. profiles remains a synchronized Phase 1A compatibility projection.';

CREATE TABLE public.organization_settings (
    id uuid DEFAULT '00000000-0000-0000-0000-000000000001'::uuid NOT NULL,
    organization_name text NOT NULL,
    organization_short_name text,
    logo_path text,
    locale text,
    timezone text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    CONSTRAINT singleton_settings CHECK (((id = '00000000-0000-0000-0000-000000000001'::uuid) AND is_active)),
    CONSTRAINT organization_settings_locale_check CHECK (((locale IS NULL) OR (char_length(locale) <= 35))),
    CONSTRAINT organization_settings_logo_path_check CHECK (((logo_path IS NULL) OR ((logo_path ~ '^organization/[0-9a-f-]{36}/logo-[0-9]+-[0-9a-f-]+\.(png|jpg|webp)$'::text) AND (split_part(logo_path, '/'::text, 2) = (id)::text)))),
    CONSTRAINT organization_settings_name_check CHECK (((char_length(TRIM(BOTH FROM organization_name)) >= 1) AND (char_length(TRIM(BOTH FROM organization_name)) <= 120))),
    CONSTRAINT organization_settings_short_name_check CHECK (((organization_short_name IS NULL) OR ((char_length(TRIM(BOTH FROM organization_short_name)) >= 1) AND (char_length(TRIM(BOTH FROM organization_short_name)) <= 60)))),
    CONSTRAINT organization_settings_timezone_check CHECK (((timezone IS NULL) OR (char_length(timezone) <= 100)))
);

ALTER TABLE public.organization_settings OWNER TO postgres;

CREATE TABLE public.pdf_annotation_layers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_file_id uuid,
    layer_type text NOT NULL,
    owner_user_id uuid,
    created_by_user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    learning_resource_id uuid,
    CONSTRAINT pdf_annotation_layers_layer_type_check CHECK ((layer_type = ANY (ARRAY['personal'::text, 'shared'::text]))),
    CONSTRAINT pdf_annotation_layers_owner_check CHECK ((((layer_type = 'personal'::text) AND (owner_user_id IS NOT NULL) AND (created_by_user_id = owner_user_id)) OR ((layer_type = 'shared'::text) AND (owner_user_id IS NULL)))),
    CONSTRAINT pdf_annotation_layers_target_check CHECK ((num_nonnulls(piece_file_id, learning_resource_id) = 1))
);

ALTER TABLE public.pdf_annotation_layers OWNER TO postgres;

COMMENT ON COLUMN public.pdf_annotation_layers.learning_resource_id IS 'Exclusive Learning Resource PDF target; exactly one of this column and piece_file_id is set.';

CREATE TABLE public.pdf_annotations (
    id uuid NOT NULL,
    user_id uuid,
    piece_file_id uuid,
    page_number integer NOT NULL,
    annotation_type text NOT NULL,
    geometry jsonb NOT NULL,
    style jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    layer_id uuid NOT NULL,
    learning_resource_id uuid,
    CONSTRAINT pdf_annotations_geometry_check CHECK (private.is_valid_pdf_annotation_geometry(geometry)),
    CONSTRAINT pdf_annotations_page_number_check CHECK (((page_number >= 1) AND (page_number <= 10000))),
    CONSTRAINT pdf_annotations_style_check CHECK (private.is_valid_pdf_annotation_style(annotation_type, style)),
    CONSTRAINT pdf_annotations_target_check CHECK ((num_nonnulls(piece_file_id, learning_resource_id) = 1)),
    CONSTRAINT pdf_annotations_timestamp_order_check CHECK ((updated_at >= created_at)),
    CONSTRAINT pdf_annotations_type_check CHECK ((annotation_type = ANY (ARRAY['pen'::text, 'highlight'::text])))
);

ALTER TABLE public.pdf_annotations OWNER TO postgres;

COMMENT ON TABLE public.pdf_annotations IS 'Private or shared immutable vector strokes bound to one authorized Piece File or Learning Resource PDF target.';

COMMENT ON COLUMN public.pdf_annotations.geometry IS 'Validated normalized page-relative segments (or legacy points) in [0,1]; never raw SVG or raster content.';

COMMENT ON COLUMN public.pdf_annotations.style IS 'Validated allowlisted color, normalized width, and opacity values.';

COMMENT ON COLUMN public.pdf_annotations.learning_resource_id IS 'Exclusive Learning Resource PDF target; exactly one of this column and piece_file_id is set.';

CREATE TABLE public.piece_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_id uuid,
    file_type text NOT NULL,
    title text NOT NULL,
    storage_path text NOT NULL,
    sort_order integer,
    created_at timestamp with time zone DEFAULT now(),
    is_sheet_music boolean DEFAULT false NOT NULL,
    is_musicxml_playback boolean DEFAULT false NOT NULL,
    musicxml_default_tempo_bpm integer DEFAULT 100 NOT NULL,
    musicxml_min_tempo_bpm integer DEFAULT 40 NOT NULL,
    musicxml_max_tempo_bpm integer DEFAULT 200 NOT NULL,
    is_musicxml_score_following boolean DEFAULT false NOT NULL,
    CONSTRAINT piece_files_file_type_check CHECK ((file_type = ANY (ARRAY['pdf'::text, 'audio'::text, 'musicxml'::text, 'text'::text, 'other'::text]))),
    CONSTRAINT piece_files_musicxml_playback_tempo_check CHECK (((musicxml_min_tempo_bpm >= 40) AND (musicxml_min_tempo_bpm <= 200) AND ((musicxml_max_tempo_bpm >= 40) AND (musicxml_max_tempo_bpm <= 200)) AND ((musicxml_default_tempo_bpm >= musicxml_min_tempo_bpm) AND (musicxml_default_tempo_bpm <= musicxml_max_tempo_bpm)))),
    CONSTRAINT piece_files_musicxml_playback_type_check CHECK (((is_musicxml_playback = false) OR (file_type = 'musicxml'::text))),
    CONSTRAINT piece_files_musicxml_score_following_usage_check CHECK (((NOT is_musicxml_score_following) OR ((file_type = 'musicxml'::text) AND is_sheet_music AND is_musicxml_playback))),
    CONSTRAINT piece_files_sheet_music_type_check CHECK (((is_sheet_music = false) OR (file_type = ANY (ARRAY['pdf'::text, 'musicxml'::text]))))
);

ALTER TABLE public.piece_files OWNER TO postgres;

COMMENT ON COLUMN public.piece_files.is_musicxml_score_following IS 'Admin opt-in to the combined MusicXML score-following player; existing Piece-file RLS controls writes and reads.';

CREATE TABLE public.piece_reference_recordings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_id uuid,
    title text NOT NULL,
    description text,
    recording_type text DEFAULT 'audio'::text NOT NULL,
    storage_path text,
    external_url text,
    youtube_video_id text,
    sort_order integer,
    is_published boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT piece_reference_recordings_recording_type_check CHECK ((recording_type = ANY (ARRAY['audio'::text, 'youtube'::text, 'external_link'::text]))),
    CONSTRAINT piece_reference_recordings_source_check CHECK ((((recording_type = 'audio'::text) AND (storage_path IS NOT NULL) AND (external_url IS NULL) AND (youtube_video_id IS NULL)) OR ((recording_type = 'youtube'::text) AND (storage_path IS NULL) AND (external_url IS NOT NULL) AND (youtube_video_id IS NOT NULL)) OR ((recording_type = 'external_link'::text) AND (storage_path IS NULL) AND (external_url IS NOT NULL) AND (youtube_video_id IS NULL))))
);

ALTER TABLE public.piece_reference_recordings OWNER TO postgres;

CREATE TABLE public.pieces (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    slug text NOT NULL,
    composer text,
    arranger text,
    project text,
    status text DEFAULT 'in_progress'::text,
    practice_note text,
    is_visible boolean DEFAULT true,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    category text DEFAULT 'Popular Songs'::text NOT NULL,
    CONSTRAINT pieces_category_check CHECK ((category = ANY (ARRAY['Canons'::text, 'Popular Songs'::text, 'Traditionals'::text]))),
    CONSTRAINT pieces_status_check CHECK (((status = ANY (ARRAY['in_progress'::text, 'ready'::text, 'archived'::text])) AND (status IS NOT NULL)))
);

ALTER TABLE public.pieces OWNER TO postgres;

CREATE TABLE public.playback_sets (
    id uuid DEFAULT extensions.gen_random_uuid() NOT NULL,
    piece_id uuid NOT NULL,
    ensemble_id uuid NOT NULL,
    mode text NOT NULL,
    name text NOT NULL,
    synchronization_status text DEFAULT 'unverified'::text NOT NULL,
    measure_map_id uuid,
    idempotency_key uuid NOT NULL,
    import_fingerprint text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT playback_sets_import_fingerprint_check CHECK ((import_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT playback_sets_mode_check CHECK ((mode = ANY (ARRAY['traditional'::text, 'mixer_ready'::text]))),
    CONSTRAINT playback_sets_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 160))),
    CONSTRAINT playback_sets_synchronization_status_check CHECK ((synchronization_status = ANY (ARRAY['unverified'::text, 'duration_validated'::text, 'invalid'::text])))
);

ALTER TABLE public.playback_sets OWNER TO postgres;

COMMENT ON TABLE public.playback_sets IS 'Explicit Piece/Ensemble playback groups. traditional sets contain independent finished practice mixes; mixer_ready sets contain synchronized isolated layers.';

COMMENT ON COLUMN public.playback_sets.synchronization_status IS 'duration_validated means only that browser-inspected durations were within tolerance; it is not sample-accurate validation.';

CREATE TABLE public.playback_tracks (
    id uuid DEFAULT extensions.gen_random_uuid() NOT NULL,
    piece_id uuid NOT NULL,
    ensemble_id uuid NOT NULL,
    playback_set_id uuid NOT NULL,
    piece_file_id uuid NOT NULL,
    role text NOT NULL,
    voice_group_id uuid,
    duration_seconds numeric(12,3) NOT NULL,
    original_filename text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT playback_tracks_duration_seconds_check CHECK ((duration_seconds > (0)::numeric)),
    CONSTRAINT playback_tracks_original_filename_check CHECK (((char_length(btrim(original_filename)) >= 1) AND (char_length(btrim(original_filename)) <= 255))),
    CONSTRAINT playback_tracks_position_check CHECK (("position" >= 0)),
    CONSTRAINT playback_tracks_role_check CHECK ((role = ANY (ARRAY['voice'::text, 'accompaniment'::text]))),
    CONSTRAINT playback_tracks_role_voice_group_check CHECK ((((role = 'voice'::text) AND (voice_group_id IS NOT NULL)) OR ((role = 'accompaniment'::text) AND (voice_group_id IS NULL))))
);

ALTER TABLE public.playback_tracks OWNER TO postgres;

COMMENT ON TABLE public.playback_tracks IS 'Canonical audio track role and Voice Group mapping. Filenames are retained for audit only and are never authoritative.';

CREATE TABLE public.practice_assignment_retention_policy (
    ensemble_id uuid NOT NULL,
    member_visible_days integer DEFAULT 30 NOT NULL,
    completed_visible_days integer DEFAULT 0 NOT NULL,
    guided_practice_days integer DEFAULT 7 NOT NULL,
    delete_after_days integer,
    CONSTRAINT practice_assignment_retention_delete_window_check CHECK (((delete_after_days IS NULL) OR (((delete_after_days >= 1) AND (delete_after_days <= 3650)) AND (delete_after_days >= member_visible_days)))),
    CONSTRAINT practice_assignment_retention_policy_check CHECK (((completed_visible_days >= 0) AND (completed_visible_days <= member_visible_days))),
    CONSTRAINT practice_assignment_retention_policy_check1 CHECK (((guided_practice_days >= 0) AND (guided_practice_days <= member_visible_days))),
    CONSTRAINT practice_assignment_retention_policy_member_visible_days_check CHECK (((member_visible_days >= 0) AND (member_visible_days <= 3650)))
);

ALTER TABLE public.practice_assignment_retention_policy OWNER TO postgres;

COMMENT ON TABLE public.practice_assignment_retention_policy IS 'Days after the assignment deadline; exact Ensemble policy. Missing rows use 30/0/7. No deadline means no expiry. Admin history is retained.';

CREATE TABLE public.practice_assignment_voice_groups (
    practice_assignment_id uuid NOT NULL,
    voice_group_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    ensemble_id uuid NOT NULL
);

ALTER TABLE public.practice_assignment_voice_groups OWNER TO postgres;

COMMENT ON COLUMN public.practice_assignment_voice_groups.ensemble_id IS 'Derived exact Assignment Ensemble used for same-Ensemble Voice Group integrity. Legacy NULL rows are translated in Phase 6.5I.';

CREATE TABLE public.practice_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_id uuid,
    rehearsal_id uuid,
    title text NOT NULL,
    description text,
    due_at timestamp with time zone,
    sort_order integer DEFAULT 0,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    audience_scope text DEFAULT 'all'::text NOT NULL,
    ensemble_id uuid NOT NULL,
    source_rehearsal_id uuid,
    practice_section_id uuid,
    CONSTRAINT practice_assignments_audience_scope_check CHECK ((audience_scope = ANY (ARRAY['all'::text, 'selected'::text]))),
    CONSTRAINT practice_assignments_section_requires_piece_check CHECK (((practice_section_id IS NULL) OR (piece_id IS NOT NULL)))
);

ALTER TABLE public.practice_assignments OWNER TO postgres;

COMMENT ON COLUMN public.practice_assignments.ensemble_id IS 'Exact Ensemble owner. NULL is temporary pre-Ensemble migration state only; new runtime writes require an active exact Ensemble.';

COMMENT ON COLUMN public.practice_assignments.source_rehearsal_id IS 'Optional rehearsal that produced this assignment during guided wrap-up. rehearsal_id remains the optional target rehearsal.';

COMMENT ON COLUMN public.practice_assignments.practice_section_id IS 'Optional Piece-owned measured passage opened as the Assignment playback loop.';

CREATE TABLE public.practice_sections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_id uuid,
    title text NOT NULL,
    description text,
    start_measure numeric(8,1),
    end_measure numeric(8,1),
    audio_file_id uuid,
    audio_start_seconds numeric,
    audio_end_seconds numeric,
    default_tempo_percent integer DEFAULT 100,
    sort_order integer DEFAULT 0,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    musicxml_file_id uuid,
    musicxml_renderer text DEFAULT 'osmd'::text NOT NULL,
    musicxml_default_tempo_bpm integer DEFAULT 100 NOT NULL,
    source_ensemble_id uuid,
    source_rehearsal_id uuid,
    is_standalone boolean DEFAULT true NOT NULL,
    created_for_assignment_id uuid,
    playback_set_id uuid,
    CONSTRAINT practice_sections_finite_measures_check CHECK ((((start_measure IS NULL) OR ((start_measure)::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text]))) AND ((end_measure IS NULL) OR ((end_measure)::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text]))))),
    CONSTRAINT practice_sections_measure_half_step_check CHECK ((((start_measure IS NULL) OR ((start_measure > (0)::numeric) AND ((start_measure * (2)::numeric) = trunc((start_measure * (2)::numeric))))) AND ((end_measure IS NULL) OR ((end_measure > (0)::numeric) AND ((end_measure * (2)::numeric) = trunc((end_measure * (2)::numeric))))))),
    CONSTRAINT practice_sections_musicxml_renderer_check CHECK ((musicxml_renderer = ANY (ARRAY['osmd'::text, 'alphatab'::text]))),
    CONSTRAINT practice_sections_single_playback_target_check CHECK (((playback_set_id IS NULL) OR (audio_file_id IS NULL))),
    CONSTRAINT practice_sections_wrap_up_source_pair_check CHECK ((((source_ensemble_id IS NULL) AND (source_rehearsal_id IS NULL)) OR ((source_ensemble_id IS NOT NULL) AND (source_rehearsal_id IS NOT NULL))))
);

ALTER TABLE public.practice_sections OWNER TO postgres;

COMMENT ON TABLE public.practice_sections IS 'Organization-shared Piece resource. Participant targeting belongs to exact-Ensemble Practice Assignments.';

COMMENT ON COLUMN public.practice_sections.source_ensemble_id IS 'Exact Ensemble of source_rehearsal_id; NULL together with source_rehearsal_id for reusable pre-wrap-up Sections.';

COMMENT ON COLUMN public.practice_sections.source_rehearsal_id IS 'Optional rehearsal where this canonical Practice Section was first captured by guided wrap-up.';

COMMENT ON COLUMN public.practice_sections.is_standalone IS 'Discovery only: false hides an assignment range from standalone lists, never from its authorized assignment player.';

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    display_name text,
    role text DEFAULT 'member'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    status text DEFAULT 'pending'::text NOT NULL,
    approved_at timestamp with time zone,
    approved_by uuid,
    deactivated_at timestamp with time zone,
    deactivated_by uuid,
    deactivation_reason text,
    guest_can_view_sheet_music boolean DEFAULT false NOT NULL,
    guest_access_expires_at timestamp with time zone,
    email_normalized text,
    rejected_at timestamp with time zone,
    rejected_by uuid,
    reject_reason text,
    membership_id uuid DEFAULT gen_random_uuid() NOT NULL,
    onboarding_method text DEFAULT 'self_signup'::text NOT NULL,
    account_setup_status text DEFAULT 'ready'::text NOT NULL,
    CONSTRAINT profiles_account_setup_status_check CHECK ((account_setup_status = ANY (ARRAY['ready'::text, 'invited'::text, 'setup_required'::text, 'delivery_failed'::text]))),
    CONSTRAINT profiles_onboarding_method_check CHECK ((onboarding_method = ANY (ARRAY['self_signup'::text, 'admin_invite'::text, 'admin_created'::text]))),
    CONSTRAINT profiles_role_check CHECK ((role = ANY (ARRAY['member'::text, 'guest'::text, 'admin'::text]))),
    CONSTRAINT profiles_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'inactive'::text, 'rejected'::text, 'blocked'::text])))
);

ALTER TABLE public.profiles OWNER TO postgres;

CREATE TABLE public.project_ensembles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    ensemble_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.project_ensembles OWNER TO postgres;

COMMENT ON TABLE public.project_ensembles IS 'Participating Ensembles for an Organization-owned Project/Concert. One Project may have one or many rows.';

CREATE TABLE public.project_pieces (
    project_id uuid NOT NULL,
    piece_id uuid NOT NULL,
    sort_order integer DEFAULT 0
);

ALTER TABLE public.project_pieces OWNER TO postgres;

CREATE TABLE public.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    slug text NOT NULL,
    description text,
    is_published boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    starts_at timestamp with time zone,
    location text
);

ALTER TABLE public.projects OWNER TO postgres;

CREATE TABLE public.recordings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid,
    piece_id uuid,
    title text NOT NULL,
    description text,
    recording_date date,
    recording_type text DEFAULT 'audio'::text NOT NULL,
    storage_path text,
    external_url text,
    sort_order integer DEFAULT 0,
    is_published boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT recordings_recording_type_check CHECK ((recording_type = ANY (ARRAY['audio'::text, 'video'::text, 'external_link'::text]))),
    CONSTRAINT recordings_source_check CHECK ((((recording_type = ANY (ARRAY['audio'::text, 'video'::text])) AND (storage_path IS NOT NULL) AND (external_url IS NULL)) OR ((recording_type = 'external_link'::text) AND (external_url IS NOT NULL) AND (storage_path IS NULL))))
);

ALTER TABLE public.recordings OWNER TO postgres;

CREATE TABLE public.rehearsal_attendance (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rehearsal_id uuid,
    user_id uuid,
    attended boolean DEFAULT false NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    membership_id uuid,
    voice_group_label_snapshot text,
    anonymized_at timestamp with time zone,
    CONSTRAINT rehearsal_attendance_anonymized_state_check CHECK (((anonymized_at IS NULL) OR ((user_id IS NULL) AND (membership_id IS NULL) AND (note IS NULL)))),
    CONSTRAINT rehearsal_attendance_voice_snapshot_check CHECK (((voice_group_label_snapshot IS NULL) OR ((anonymized_at IS NOT NULL) AND ((char_length(btrim(voice_group_label_snapshot)) >= 1) AND (char_length(btrim(voice_group_label_snapshot)) <= 80)))))
);

ALTER TABLE public.rehearsal_attendance OWNER TO postgres;

COMMENT ON COLUMN public.rehearsal_attendance.membership_id IS 'Attendance membership assigned by the identity trigger from the account ID. The attendance record survives membership removal with this reference cleared.';

COMMENT ON COLUMN public.rehearsal_attendance.voice_group_label_snapshot IS 'Non-personal snapshot of the voice group label the member sang in, captured when the row was anonymized. A label, not an identifier: renaming or deleting the live voice group cannot rewrite or block history. Never contains an address, a display name, or an Auth user id.';

COMMENT ON COLUMN public.rehearsal_attendance.anonymized_at IS 'When this attendance row was deliberately de-identified by organization-local member removal. One-way: an anonymized row keeps its rehearsal, its attended status, and its voice snapshot, and can never be re-identified or edited.';

CREATE TABLE public.rehearsal_pieces (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rehearsal_id uuid,
    piece_id uuid,
    note text,
    sort_order integer DEFAULT 0,
    planned boolean DEFAULT true,
    actually_rehearsed boolean DEFAULT false,
    worked_on_note text
);

ALTER TABLE public.rehearsal_pieces OWNER TO postgres;

CREATE TABLE public.rehearsal_practice_sections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rehearsal_id uuid,
    practice_section_id uuid,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    ensemble_id uuid NOT NULL,
    target_voice_group_id uuid
);

ALTER TABLE public.rehearsal_practice_sections OWNER TO postgres;

COMMENT ON COLUMN public.rehearsal_practice_sections.target_voice_group_id IS 'Optional single exact-Ensemble Voice Group target for the rehearsal-context passage; NULL means everyone.';

CREATE TABLE public.rehearsal_private_notes (
    ensemble_id uuid NOT NULL,
    rehearsal_id uuid NOT NULL,
    notes text DEFAULT ''::text NOT NULL,
    CONSTRAINT rehearsal_private_notes_length_check CHECK ((char_length(notes) <= 4000))
);

ALTER TABLE public.rehearsal_private_notes OWNER TO postgres;

COMMENT ON TABLE public.rehearsal_private_notes IS 'Shared private leadership notes. Only callers who can manage this exact rehearsal may read or write; never include in member/offline projections.';

CREATE TABLE public.rehearsal_voice_groups (
    rehearsal_id uuid NOT NULL,
    voice_group_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    ensemble_id uuid NOT NULL
);

ALTER TABLE public.rehearsal_voice_groups OWNER TO postgres;

COMMENT ON COLUMN public.rehearsal_voice_groups.ensemble_id IS 'Derived exact Ensemble key used for composite Rehearsal/Voice Group integrity. Legacy NULL rows are backfilled with their parent in Phase 6.5I.';

CREATE TABLE public.rehearsals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    location text,
    description text,
    created_at timestamp with time zone DEFAULT now(),
    planned_notes text,
    archive_summary text,
    worked_on_notes text,
    correction_notes text,
    homework_notes text,
    archived_at timestamp with time zone,
    archive_updated_at timestamp with time zone,
    type text DEFAULT 'regular'::text NOT NULL,
    ends_at timestamp with time zone,
    member_hidden_at timestamp with time zone,
    is_cancelled boolean DEFAULT false NOT NULL,
    audience_scope text DEFAULT 'all'::text NOT NULL,
    ensemble_id uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT rehearsals_audience_scope_check CHECK ((audience_scope = ANY (ARRAY['all'::text, 'selected'::text]))),
    CONSTRAINT rehearsals_ends_after_start_check CHECK (((ends_at IS NULL) OR (ends_at > starts_at))),
    CONSTRAINT rehearsals_type_check CHECK ((type = ANY (ARRAY['regular'::text, 'extra'::text, 'dress'::text, 'sectional'::text])))
);

ALTER TABLE public.rehearsals OWNER TO postgres;

COMMENT ON COLUMN public.rehearsals.ensemble_id IS 'Exact Ensemble owner. Temporarily nullable only for pre-Ensemble rows awaiting the Phase 6.5I Production backfill; new runtime writes require a value.';

CREATE TABLE public.user_activity_summary (
    user_id uuid NOT NULL,
    last_meaningful_at timestamp with time zone,
    last_activity_type text,
    last_activity_label text,
    last_practice_at timestamp with time zone,
    last_learning_resource_at timestamp with time zone,
    last_planning_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_activity_summary_activity_type_check CHECK (((last_activity_type IS NULL) OR (last_activity_type = ANY (ARRAY['practice_piece_opened'::text, 'practice_notes_viewed'::text, 'assignment_opened'::text, 'assignment_completed'::text, 'sheet_music_opened'::text, 'interactive_score_opened'::text, 'reference_recording_played'::text, 'calendar_viewed'::text, 'rehearsal_detail_viewed'::text, 'concert_detail_viewed'::text]))))
);

ALTER TABLE public.user_activity_summary OWNER TO postgres;

CREATE TABLE public.user_piece_activity (
    user_id uuid NOT NULL,
    piece_id uuid NOT NULL,
    first_opened_at timestamp with time zone DEFAULT now(),
    last_opened_at timestamp with time zone DEFAULT now(),
    opened_count integer DEFAULT 1,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);

ALTER TABLE public.user_piece_activity OWNER TO postgres;

CREATE TABLE public.user_resource_activity (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    resource_type text NOT NULL,
    resource_id uuid NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    activity_type text NOT NULL,
    seen_count integer DEFAULT 1 NOT NULL,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_resource_activity_activity_type_check CHECK ((activity_type = ANY (ARRAY['practice_piece_opened'::text, 'practice_notes_viewed'::text, 'assignment_opened'::text, 'assignment_completed'::text, 'sheet_music_opened'::text, 'interactive_score_opened'::text, 'reference_recording_played'::text, 'rehearsal_detail_viewed'::text, 'concert_detail_viewed'::text]))),
    CONSTRAINT user_resource_activity_resource_type_check CHECK ((resource_type = ANY (ARRAY['piece'::text, 'sheet_music'::text, 'interactive_score'::text, 'audio_reference'::text, 'rehearsal'::text, 'concert'::text, 'rehearsal_notes'::text, 'practice_notes'::text, 'practice_assignment'::text]))),
    CONSTRAINT user_resource_activity_seen_count_check CHECK ((seen_count >= 1))
);

ALTER TABLE public.user_resource_activity OWNER TO postgres;

CREATE TABLE public.voice_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    short_name text,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    ensemble_id uuid NOT NULL,
    CONSTRAINT voice_groups_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80) AND (lower(btrim(name)) <> 'all'::text))),
    CONSTRAINT voice_groups_short_name_check CHECK (((short_name IS NULL) OR ((char_length(btrim(short_name)) >= 1) AND (char_length(btrim(short_name)) <= 20))))
);

ALTER TABLE public.voice_groups OWNER TO postgres;

COMMENT ON TABLE public.voice_groups IS 'Organization-scoped configurable voice groups. All members is an audience scope, never a row.';

COMMENT ON COLUMN public.voice_groups.ensemble_id IS 'Final parent Ensemble UUID. NULL is temporary pre-Ensemble legacy/unbackfilled state only, never a permanent Organization-wide/shared Voice Group.';

ALTER TABLE ONLY private.account_deletion_requests
    ADD CONSTRAINT account_deletion_requests_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY private.auth_identity_evaluation_queue
    ADD CONSTRAINT auth_identity_evaluation_queue_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY private.identity_audit_events
    ADD CONSTRAINT identity_audit_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY private.storage_historical_migration_gate
    ADD CONSTRAINT storage_historical_migration_gate_pkey PRIMARY KEY (singleton);

ALTER TABLE ONLY private.storage_historical_migrations
    ADD CONSTRAINT storage_historical_migrations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY private.storage_historical_migrations
    ADD CONSTRAINT storage_historical_migrations_source_bucket_id_source_objec_key UNIQUE (source_bucket_id, source_object_name);

ALTER TABLE ONLY private.storage_historical_migrations
    ADD CONSTRAINT storage_historical_migrations_source_entry_id_key UNIQUE (source_entry_id);

ALTER TABLE ONLY private.storage_historical_migrations
    ADD CONSTRAINT storage_historical_migrations_target_bucket_id_target_objec_key UNIQUE (target_bucket_id, target_object_name);

ALTER TABLE ONLY private.storage_janitor_events
    ADD CONSTRAINT storage_janitor_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY private.storage_janitor_orphan_observations
    ADD CONSTRAINT storage_janitor_orphan_observations_pkey PRIMARY KEY (bucket_id, object_name);

ALTER TABLE ONLY private.storage_object_bindings
    ADD CONSTRAINT storage_object_bindings_pkey PRIMARY KEY (bucket_id, object_name);

ALTER TABLE ONLY public.bulk_member_operation_rows
    ADD CONSTRAINT bulk_member_operation_rows_pkey PRIMARY KEY (operation_id, row_id);

ALTER TABLE ONLY public.bulk_member_operations
    ADD CONSTRAINT bulk_member_operations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.calendar_retention_policy
    ADD CONSTRAINT calendar_retention_policy_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.calendar_subscription_tokens
    ADD CONSTRAINT calendar_subscription_tokens_organization_membership_key UNIQUE (organization_membership_id);

ALTER TABLE ONLY public.calendar_subscription_tokens
    ADD CONSTRAINT calendar_subscription_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.calendar_subscription_tokens
    ADD CONSTRAINT calendar_subscription_tokens_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY public.choir_invitation_ensemble_assignments
    ADD CONSTRAINT choir_invitation_ensemble_assignments_invitation_ensemble_key UNIQUE (invitation_id, ensemble_id);

ALTER TABLE ONLY public.choir_invitation_ensemble_assignments
    ADD CONSTRAINT choir_invitation_ensemble_assignments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.choir_invitations
    ADD CONSTRAINT choir_invitations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.concert_program_items
    ADD CONSTRAINT concert_program_items_concert_order_key UNIQUE (concert_id, sort_order);

ALTER TABLE ONLY public.concert_program_items
    ADD CONSTRAINT concert_program_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ensemble_memberships
    ADD CONSTRAINT ensemble_memberships_organization_ensemble_membership_key UNIQUE (ensemble_id, organization_membership_id);

ALTER TABLE ONLY public.ensemble_memberships
    ADD CONSTRAINT ensemble_memberships_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ensemble_piece_file_audiences
    ADD CONSTRAINT ensemble_piece_file_audiences_ensemble_piece_file_key UNIQUE (ensemble_piece_id, piece_file_id);

ALTER TABLE ONLY public.ensemble_piece_file_audiences
    ADD CONSTRAINT ensemble_piece_file_audiences_organization_ensemble_id_key UNIQUE (ensemble_id, id);

ALTER TABLE ONLY public.ensemble_piece_file_audiences
    ADD CONSTRAINT ensemble_piece_file_audiences_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ensemble_piece_file_voice_groups
    ADD CONSTRAINT ensemble_piece_file_voice_groups_pkey PRIMARY KEY (audience_id, voice_group_id);

ALTER TABLE ONLY public.ensemble_pieces
    ADD CONSTRAINT ensemble_pieces_organization_ensemble_id_key UNIQUE (ensemble_id, id);

ALTER TABLE ONLY public.ensemble_pieces
    ADD CONSTRAINT ensemble_pieces_organization_ensemble_id_piece_key UNIQUE (ensemble_id, id, piece_id);

ALTER TABLE ONLY public.ensemble_pieces
    ADD CONSTRAINT ensemble_pieces_organization_ensemble_piece_key UNIQUE (ensemble_id, piece_id);

ALTER TABLE ONLY public.ensemble_pieces
    ADD CONSTRAINT ensemble_pieces_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ensemble_practice_section_audiences
    ADD CONSTRAINT ensemble_practice_section_audiences_ensemble_id_key UNIQUE (ensemble_id, id);

ALTER TABLE ONLY public.ensemble_practice_section_audiences
    ADD CONSTRAINT ensemble_practice_section_audiences_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ensemble_practice_section_audiences
    ADD CONSTRAINT ensemble_practice_section_audiences_section_key UNIQUE (ensemble_piece_id, practice_section_id);

ALTER TABLE ONLY public.ensemble_practice_section_voice_groups
    ADD CONSTRAINT ensemble_practice_section_voice_groups_pkey PRIMARY KEY (audience_id, voice_group_id);

ALTER TABLE ONLY public.ensembles
    ADD CONSTRAINT ensembles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.guided_practice_settings
    ADD CONSTRAINT guided_practice_settings_pkey PRIMARY KEY (ensemble_id);

ALTER TABLE ONLY public.learning_resources
    ADD CONSTRAINT learning_resources_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.learning_resources
    ADD CONSTRAINT learning_resources_slug_key UNIQUE (slug);

ALTER TABLE ONLY public.measure_time_map_entries
    ADD CONSTRAINT measure_time_map_entries_map_id_play_index_key UNIQUE (map_id, play_index);

ALTER TABLE ONLY public.measure_time_map_entries
    ADD CONSTRAINT measure_time_map_entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.measure_time_maps
    ADD CONSTRAINT measure_time_maps_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.musicxml_part_mappings
    ADD CONSTRAINT musicxml_part_mappings_pkey PRIMARY KEY (piece_file_id, source_part_id);

ALTER TABLE ONLY public.musicxml_playback_analyses
    ADD CONSTRAINT musicxml_playback_analyses_pkey PRIMARY KEY (piece_file_id);

ALTER TABLE ONLY public.organization_audit_events
    ADD CONSTRAINT organization_audit_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.organization_memberships
    ADD CONSTRAINT organization_memberships_organization_user_key UNIQUE (user_id);

ALTER TABLE ONLY public.organization_memberships
    ADD CONSTRAINT organization_memberships_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.organization_settings
    ADD CONSTRAINT organization_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.choir
    ADD CONSTRAINT organizations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.choir
    ADD CONSTRAINT organizations_slug_key UNIQUE (slug);

ALTER TABLE ONLY public.pdf_annotation_layers
    ADD CONSTRAINT pdf_annotation_layers_learning_target_key UNIQUE (learning_resource_id, id);

ALTER TABLE ONLY public.pdf_annotation_layers
    ADD CONSTRAINT pdf_annotation_layers_piece_file_id_id_key UNIQUE (piece_file_id, id);

ALTER TABLE ONLY public.pdf_annotation_layers
    ADD CONSTRAINT pdf_annotation_layers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pdf_annotations
    ADD CONSTRAINT pdf_annotations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.piece_files
    ADD CONSTRAINT piece_files_organization_piece_id_key UNIQUE (piece_id, id);

ALTER TABLE ONLY public.piece_files
    ADD CONSTRAINT piece_files_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.piece_files
    ADD CONSTRAINT piece_files_revision_key UNIQUE (id, storage_path);

ALTER TABLE ONLY public.piece_reference_recordings
    ADD CONSTRAINT piece_reference_recordings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pieces
    ADD CONSTRAINT pieces_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pieces
    ADD CONSTRAINT pieces_slug_key UNIQUE (slug);

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_idempotency_key UNIQUE (piece_id, idempotency_key);

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_organization_ensemble_id_key UNIQUE (ensemble_id, id);

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_organization_piece_ensemble_id_key UNIQUE (piece_id, ensemble_id, id);

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_organization_piece_id_key UNIQUE (piece_id, id);

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.playback_tracks
    ADD CONSTRAINT playback_tracks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.playback_tracks
    ADD CONSTRAINT playback_tracks_set_file_key UNIQUE (playback_set_id, piece_file_id);

ALTER TABLE ONLY public.practice_assignment_retention_policy
    ADD CONSTRAINT practice_assignment_retention_policy_pkey PRIMARY KEY (ensemble_id);

ALTER TABLE ONLY public.practice_assignment_voice_groups
    ADD CONSTRAINT practice_assignment_voice_groups_pkey PRIMARY KEY (practice_assignment_id, voice_group_id);

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_organization_ensemble_id_key UNIQUE (ensemble_id, id);

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.practice_sections
    ADD CONSTRAINT practice_sections_organization_piece_id_key UNIQUE (piece_id, id);

ALTER TABLE ONLY public.practice_sections
    ADD CONSTRAINT practice_sections_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_organization_user_key UNIQUE (id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (membership_id);

ALTER TABLE ONLY public.project_ensembles
    ADD CONSTRAINT project_ensembles_organization_project_ensemble_key UNIQUE (project_id, ensemble_id);

ALTER TABLE ONLY public.project_ensembles
    ADD CONSTRAINT project_ensembles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.project_pieces
    ADD CONSTRAINT project_pieces_pkey PRIMARY KEY (project_id, piece_id);

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_slug_key UNIQUE (slug);

ALTER TABLE ONLY public.recordings
    ADD CONSTRAINT recordings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.rehearsal_attendance
    ADD CONSTRAINT rehearsal_attendance_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.rehearsal_attendance
    ADD CONSTRAINT rehearsal_attendance_rehearsal_id_user_id_key UNIQUE (rehearsal_id, user_id);

ALTER TABLE ONLY public.rehearsal_pieces
    ADD CONSTRAINT rehearsal_pieces_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.rehearsal_pieces
    ADD CONSTRAINT rehearsal_pieces_rehearsal_id_piece_id_key UNIQUE (rehearsal_id, piece_id);

ALTER TABLE ONLY public.rehearsal_practice_sections
    ADD CONSTRAINT rehearsal_practice_sections_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.rehearsal_practice_sections
    ADD CONSTRAINT rehearsal_practice_sections_rehearsal_id_practice_section_i_key UNIQUE (rehearsal_id, practice_section_id);

ALTER TABLE ONLY public.rehearsal_private_notes
    ADD CONSTRAINT rehearsal_private_notes_pkey PRIMARY KEY (ensemble_id, rehearsal_id);

ALTER TABLE ONLY public.rehearsal_voice_groups
    ADD CONSTRAINT rehearsal_voice_groups_pkey PRIMARY KEY (rehearsal_id, voice_group_id);

ALTER TABLE ONLY public.rehearsals
    ADD CONSTRAINT rehearsals_organization_ensemble_id_key UNIQUE (ensemble_id, id);

ALTER TABLE ONLY public.rehearsals
    ADD CONSTRAINT rehearsals_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.user_activity_summary
    ADD CONSTRAINT user_activity_summary_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.user_piece_activity
    ADD CONSTRAINT user_piece_activity_pkey PRIMARY KEY (user_id, piece_id);

ALTER TABLE ONLY public.user_resource_activity
    ADD CONSTRAINT user_resource_activity_organization_user_resource_key UNIQUE (user_id, resource_type, resource_id);

ALTER TABLE ONLY public.user_resource_activity
    ADD CONSTRAINT user_resource_activity_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.voice_groups
    ADD CONSTRAINT voice_groups_organization_ensemble_id_key UNIQUE (ensemble_id, id);

ALTER TABLE ONLY public.voice_groups
    ADD CONSTRAINT voice_groups_pkey PRIMARY KEY (id);

CREATE INDEX account_deletion_requests_requested_idx ON private.account_deletion_requests USING btree (requested_at);

CREATE INDEX auth_identity_evaluation_queue_claimable_idx ON private.auth_identity_evaluation_queue USING btree (eligible_after, requested_at) WHERE (status = 'pending'::text);

CREATE INDEX auth_identity_evaluation_queue_claimed_idx ON private.auth_identity_evaluation_queue USING btree (claimed_at) WHERE (status = 'claiming'::text);

CREATE INDEX identity_audit_actor_idx ON private.identity_audit_events USING btree (actor_user_id);

CREATE INDEX identity_audit_target_idx ON private.identity_audit_events USING btree (target_id, created_at DESC);

CREATE INDEX storage_historical_migrations_run_batch_idx ON private.storage_historical_migrations USING btree (run_id, batch_id, source_entry_id);

CREATE INDEX storage_janitor_events_time_idx ON private.storage_janitor_events USING btree (occurred_at DESC, id DESC);

CREATE INDEX storage_janitor_orphan_observations_active_idx ON private.storage_janitor_orphan_observations USING btree (status, first_observed_at, bucket_id, object_name);

CREATE UNIQUE INDEX storage_object_bindings_historical_migration_idx ON private.storage_object_bindings USING btree (historical_migration_id) WHERE (historical_migration_id IS NOT NULL);

CREATE INDEX assignment_groups_ensemble_voice_group_idx ON public.practice_assignment_voice_groups USING btree (ensemble_id, voice_group_id);

CREATE INDEX assignments_ensemble_piece_idx ON public.practice_assignments USING btree (ensemble_id, piece_id);

CREATE UNIQUE INDEX bulk_member_delivery_inflight_idx ON public.bulk_member_operation_rows USING btree (email_normalized) WHERE (status = 'processing'::text);

CREATE INDEX bulk_member_operations_actor_idx ON public.bulk_member_operations USING btree (actor_membership_id, created_at DESC);

CREATE INDEX bulk_member_operations_membership_idx ON public.bulk_member_operations USING btree (actor_membership_id);

CREATE INDEX bulk_member_rows_organization_operation_idx ON public.bulk_member_operation_rows USING btree (operation_id);

CREATE INDEX calendar_events_archived_at_idx ON public.calendar_events USING btree (archived_at);

CREATE INDEX calendar_events_event_type_idx ON public.calendar_events USING btree (event_type);

CREATE INDEX calendar_events_member_hidden_at_idx ON public.calendar_events USING btree (member_hidden_at);

CREATE INDEX calendar_events_organization_archived_starts_at_idx ON public.calendar_events USING btree (archived_at, starts_at, id);

CREATE INDEX calendar_events_organization_member_hidden_starts_at_idx ON public.calendar_events USING btree (member_hidden_at, starts_at, id);

CREATE INDEX calendar_events_organization_starts_at_idx ON public.calendar_events USING btree (starts_at, id);

CREATE INDEX calendar_events_organization_type_starts_at_idx ON public.calendar_events USING btree (event_type, starts_at, id);

CREATE INDEX calendar_events_organization_visibility_starts_at_idx ON public.calendar_events USING btree (visibility, starts_at, id);

CREATE INDEX calendar_events_visibility_idx ON public.calendar_events USING btree (visibility);

CREATE INDEX calendar_subscription_tokens_active_hash_idx ON public.calendar_subscription_tokens USING btree (token_hash) WHERE (revoked_at IS NULL);

CREATE INDEX choir_invitation_ensemble_assignments_organization_ensemble_idx ON public.choir_invitation_ensemble_assignments USING btree (ensemble_id);

CREATE INDEX choir_invitation_ensemble_assignments_voice_group_idx ON public.choir_invitation_ensemble_assignments USING btree (ensemble_id, voice_group_id) WHERE (voice_group_id IS NOT NULL);

CREATE UNIQUE INDEX choir_invitations_active_email_key ON public.choir_invitations USING btree (email_normalized) WHERE ((accepted_at IS NULL) AND (cancelled_at IS NULL));

CREATE INDEX choir_invitations_auth_user_id_idx ON public.choir_invitations USING btree (auth_user_id) WHERE (auth_user_id IS NOT NULL);

CREATE INDEX choir_invitations_invited_by_recent_idx ON public.choir_invitations USING btree (invited_by, invited_at DESC);

CREATE INDEX choir_invitations_organization_state_idx ON public.choir_invitations USING btree (accepted_at, cancelled_at, expires_at, invited_at DESC);

CREATE INDEX choir_invitations_redaction_candidate_idx ON public.choir_invitations USING btree (cancelled_at) WHERE ((cancelled_at IS NOT NULL) AND (pii_redacted_at IS NULL));

CREATE INDEX concert_program_items_concert_idx ON public.concert_program_items USING btree (concert_id, sort_order, id);

CREATE INDEX concert_program_items_piece_idx ON public.concert_program_items USING btree (piece_id) WHERE (piece_id IS NOT NULL);

CREATE INDEX ensemble_memberships_organization_membership_ensemble_idx ON public.ensemble_memberships USING btree (organization_membership_id, ensemble_id);

CREATE INDEX ensemble_memberships_voice_group_idx ON public.ensemble_memberships USING btree (ensemble_id, voice_group_id) WHERE (voice_group_id IS NOT NULL);

CREATE INDEX ensemble_piece_file_audiences_ensemble_piece_fk_idx ON public.ensemble_piece_file_audiences USING btree (ensemble_id, ensemble_piece_id, piece_id);

CREATE INDEX ensemble_piece_file_audiences_lookup_idx ON public.ensemble_piece_file_audiences USING btree (ensemble_id, piece_id, piece_file_id, audience_scope);

CREATE INDEX ensemble_piece_file_audiences_piece_file_fk_idx ON public.ensemble_piece_file_audiences USING btree (piece_id, piece_file_id);

CREATE INDEX ensemble_piece_file_voice_groups_audience_fk_idx ON public.ensemble_piece_file_voice_groups USING btree (ensemble_id, audience_id);

CREATE INDEX ensemble_piece_file_voice_groups_lookup_idx ON public.ensemble_piece_file_voice_groups USING btree (ensemble_id, voice_group_id, audience_id);

CREATE INDEX ensemble_pieces_active_order_idx ON public.ensemble_pieces USING btree (ensemble_id, status, sort_order, piece_id);

CREATE INDEX ensemble_pieces_piece_usage_idx ON public.ensemble_pieces USING btree (piece_id, status, ensemble_id);

CREATE INDEX ensemble_practice_section_audiences_ensemble_piece_fk_idx ON public.ensemble_practice_section_audiences USING btree (ensemble_id, ensemble_piece_id, piece_id);

CREATE INDEX ensemble_practice_section_audiences_lookup_idx ON public.ensemble_practice_section_audiences USING btree (ensemble_id, piece_id, is_active, sort_order, practice_section_id);

CREATE INDEX ensemble_practice_section_audiences_section_fk_idx ON public.ensemble_practice_section_audiences USING btree (piece_id, practice_section_id);

CREATE INDEX ensemble_practice_section_voice_groups_audience_fk_idx ON public.ensemble_practice_section_voice_groups USING btree (ensemble_id, audience_id);

CREATE INDEX ensemble_practice_section_voice_groups_lookup_idx ON public.ensemble_practice_section_voice_groups USING btree (ensemble_id, voice_group_id, audience_id);

CREATE INDEX ensembles_organization_status_order_idx ON public.ensembles USING btree (status, sort_order, lower(name), id);

CREATE INDEX learning_resources_audio_file_path_idx ON public.learning_resources USING btree (audio_file_path);

CREATE INDEX learning_resources_file_path_idx ON public.learning_resources USING btree (file_path);

CREATE INDEX learning_resources_musicxml_file_path_idx ON public.learning_resources USING btree (musicxml_file_path);

CREATE INDEX learning_resources_organization_visible_category_order_idx ON public.learning_resources USING btree (is_visible, category, sort_order, title, id);

CREATE INDEX learning_resources_organization_visible_first_step_idx ON public.learning_resources USING btree (is_visible, is_first_step, sort_order, title, id);

CREATE INDEX learning_resources_visible_category_sort_idx ON public.learning_resources USING btree (is_visible, category, sort_order, title);

CREATE INDEX measure_time_map_entries_map_id_idx ON public.measure_time_map_entries USING btree (map_id);

CREATE INDEX measure_time_map_entries_organization_map_play_idx ON public.measure_time_map_entries USING btree (map_id, play_index, id);

CREATE INDEX measure_time_maps_audio_file_id_idx ON public.measure_time_maps USING btree (audio_file_id);

CREATE INDEX measure_time_maps_imported_by_idx ON public.measure_time_maps USING btree (imported_by);

CREATE UNIQUE INDEX measure_time_maps_one_active_audio_file_idx ON public.measure_time_maps USING btree (piece_id, audio_file_id) WHERE (is_active = true);

CREATE INDEX measure_time_maps_organization_piece_active_idx ON public.measure_time_maps USING btree (piece_id, is_active, imported_at DESC, id);

CREATE INDEX measure_time_maps_organization_piece_audio_idx ON public.measure_time_maps USING btree (piece_id, audio_file_id, is_active, id);

CREATE UNIQUE INDEX measure_time_maps_organization_piece_id_idx ON public.measure_time_maps USING btree (piece_id, id);

CREATE INDEX musicxml_part_mappings_file_revision_idx ON public.musicxml_part_mappings USING btree (piece_file_id, source_revision);

CREATE INDEX musicxml_part_mappings_voice_group_idx ON public.musicxml_part_mappings USING btree (voice_group_id) WHERE (voice_group_id IS NOT NULL);

CREATE INDEX musicxml_playback_analyses_file_revision_idx ON public.musicxml_playback_analyses USING btree (piece_file_id, source_revision);

CREATE INDEX organization_audit_events_actor_membership_idx ON public.organization_audit_events USING btree (actor_membership_id) WHERE (actor_membership_id IS NOT NULL);

CREATE INDEX organization_audit_events_actor_user_id_idx ON public.organization_audit_events USING btree (actor_user_id) WHERE (actor_user_id IS NOT NULL);

CREATE INDEX organization_audit_events_organization_occurred_idx ON public.organization_audit_events USING btree (occurred_at DESC, id);

CREATE INDEX organization_memberships_approved_by_idx ON public.organization_memberships USING btree (approved_by) WHERE (approved_by IS NOT NULL);

CREATE INDEX organization_memberships_deactivated_by_idx ON public.organization_memberships USING btree (deactivated_by) WHERE (deactivated_by IS NOT NULL);

CREATE UNIQUE INDEX organization_memberships_organization_email_key ON public.organization_memberships USING btree (email_normalized) WHERE (email_normalized IS NOT NULL);

CREATE INDEX organization_memberships_organization_status_role_idx ON public.organization_memberships USING btree (status, role);

CREATE INDEX organization_memberships_rejected_by_idx ON public.organization_memberships USING btree (rejected_by) WHERE (rejected_by IS NOT NULL);

CREATE INDEX organization_memberships_user_organization_status_idx ON public.organization_memberships USING btree (user_id, status);

CREATE UNIQUE INDEX pdf_annotation_layers_learning_personal_key ON public.pdf_annotation_layers USING btree (learning_resource_id, owner_user_id) WHERE ((layer_type = 'personal'::text) AND (learning_resource_id IS NOT NULL));

CREATE UNIQUE INDEX pdf_annotation_layers_learning_shared_key ON public.pdf_annotation_layers USING btree (learning_resource_id) WHERE ((layer_type = 'shared'::text) AND (learning_resource_id IS NOT NULL));

CREATE INDEX pdf_annotation_layers_owner_idx ON public.pdf_annotation_layers USING btree (owner_user_id);

CREATE UNIQUE INDEX pdf_annotation_layers_personal_key ON public.pdf_annotation_layers USING btree (piece_file_id, owner_user_id) WHERE (layer_type = 'personal'::text);

CREATE UNIQUE INDEX pdf_annotation_layers_shared_key ON public.pdf_annotation_layers USING btree (piece_file_id) WHERE (layer_type = 'shared'::text);

CREATE INDEX pdf_annotations_layer_page_idx ON public.pdf_annotations USING btree (layer_id, page_number, created_at, id);

CREATE INDEX pdf_annotations_organization_file_layer_idx ON public.pdf_annotations USING btree (piece_file_id, layer_id);

CREATE INDEX pdf_annotations_organization_learning_resource_idx ON public.pdf_annotations USING btree (learning_resource_id, layer_id) WHERE (learning_resource_id IS NOT NULL);

CREATE INDEX pdf_annotations_organization_piece_file_idx ON public.pdf_annotations USING btree (piece_file_id);

CREATE INDEX pdf_annotations_organization_user_file_idx ON public.pdf_annotations USING btree (user_id, piece_file_id);

CREATE INDEX pdf_annotations_user_file_page_idx ON public.pdf_annotations USING btree (user_id, piece_file_id, page_number, created_at, id);

CREATE INDEX piece_files_file_type_idx ON public.piece_files USING btree (file_type);

CREATE INDEX piece_files_organization_piece_type_order_idx ON public.piece_files USING btree (piece_id, file_type, sort_order, title, id);

CREATE INDEX piece_files_organization_storage_path_idx ON public.piece_files USING btree (storage_path);

CREATE INDEX piece_files_piece_id_sort_idx ON public.piece_files USING btree (piece_id, sort_order, title);

CREATE INDEX piece_files_piece_id_type_sort_idx ON public.piece_files USING btree (piece_id, file_type, sort_order);

CREATE INDEX piece_ref_recordings_piece_published_order_idx ON public.piece_reference_recordings USING btree (piece_id, is_published, sort_order, title, id);

CREATE INDEX piece_reference_recordings_organization_storage_path_idx ON public.piece_reference_recordings USING btree (storage_path) WHERE (storage_path IS NOT NULL);

CREATE INDEX piece_reference_recordings_piece_id_idx ON public.piece_reference_recordings USING btree (piece_id);

CREATE INDEX piece_reference_recordings_piece_published_sort_idx ON public.piece_reference_recordings USING btree (piece_id, is_published, sort_order, title);

CREATE INDEX piece_reference_recordings_published_idx ON public.piece_reference_recordings USING btree (is_published);

CREATE INDEX pieces_category_sort_idx ON public.pieces USING btree (category, sort_order, title);

CREATE INDEX pieces_organization_category_visible_order_idx ON public.pieces USING btree (category, is_visible, sort_order, title, id);

CREATE INDEX pieces_organization_visible_status_order_idx ON public.pieces USING btree (is_visible, status, sort_order, title, id);

CREATE INDEX pieces_visible_sort_idx ON public.pieces USING btree (is_visible, sort_order, title);

CREATE INDEX pieces_visible_status_sort_idx ON public.pieces USING btree (is_visible, status, sort_order, title);

CREATE INDEX playback_sets_ensemble_piece_idx ON public.playback_sets USING btree (ensemble_id, piece_id);

CREATE INDEX playback_sets_piece_measure_map_idx ON public.playback_sets USING btree (piece_id, measure_map_id);

CREATE INDEX playback_sets_piece_mode_idx ON public.playback_sets USING btree (piece_id, mode, created_at DESC);

CREATE INDEX playback_tracks_ensemble_voice_group_idx ON public.playback_tracks USING btree (ensemble_id, voice_group_id);

CREATE UNIQUE INDEX playback_tracks_one_accompaniment_per_set_idx ON public.playback_tracks USING btree (playback_set_id) WHERE (role = 'accompaniment'::text);

CREATE INDEX playback_tracks_organization_piece_ensemble_playback_set_idx ON public.playback_tracks USING btree (piece_id, ensemble_id, playback_set_id);

CREATE INDEX playback_tracks_piece_file_idx ON public.playback_tracks USING btree (piece_id, piece_file_id);

CREATE INDEX playback_tracks_set_position_idx ON public.playback_tracks USING btree (playback_set_id, "position");

CREATE INDEX playback_tracks_set_voice_group_idx ON public.playback_tracks USING btree (playback_set_id, voice_group_id) WHERE (role = 'voice'::text);

CREATE INDEX practice_assignment_voice_groups_ensemble_lookup_idx ON public.practice_assignment_voice_groups USING btree (ensemble_id, practice_assignment_id, voice_group_id) WHERE (ensemble_id IS NOT NULL);

CREATE INDEX practice_assignment_voice_groups_voice_group_idx ON public.practice_assignment_voice_groups USING btree (voice_group_id, practice_assignment_id);

CREATE INDEX practice_assignments_active_idx ON public.practice_assignments USING btree (is_active);

CREATE INDEX practice_assignments_organization_active_due_idx ON public.practice_assignments USING btree (is_active, due_at, sort_order, title, id);

CREATE INDEX practice_assignments_organization_audience_active_idx ON public.practice_assignments USING btree (audience_scope, is_active, due_at);

CREATE INDEX practice_assignments_organization_ensemble_active_due_idx ON public.practice_assignments USING btree (ensemble_id, is_active, due_at, sort_order, title, id) WHERE (ensemble_id IS NOT NULL);

CREATE INDEX practice_assignments_organization_ensemble_rehearsal_idx ON public.practice_assignments USING btree (ensemble_id, rehearsal_id) WHERE (rehearsal_id IS NOT NULL);

CREATE INDEX practice_assignments_organization_piece_idx ON public.practice_assignments USING btree (piece_id, id);

CREATE INDEX practice_assignments_organization_piece_section_idx ON public.practice_assignments USING btree (piece_id, practice_section_id) WHERE (practice_section_id IS NOT NULL);

CREATE INDEX practice_assignments_organization_rehearsal_idx ON public.practice_assignments USING btree (rehearsal_id, id);

CREATE INDEX practice_assignments_retention_due_idx ON public.practice_assignments USING btree (ensemble_id, due_at, id) WHERE (due_at IS NOT NULL);

CREATE INDEX practice_assignments_wrap_up_source_idx ON public.practice_assignments USING btree (ensemble_id, source_rehearsal_id, sort_order, id) WHERE (source_rehearsal_id IS NOT NULL);

CREATE INDEX practice_sections_active_measure_idx ON public.practice_sections USING btree (is_active, start_measure, title, created_at, id);

CREATE UNIQUE INDEX practice_sections_assignment_owner_idx ON public.practice_sections USING btree (created_for_assignment_id) WHERE (created_for_assignment_id IS NOT NULL);

CREATE INDEX practice_sections_organization_audio_file_idx ON public.practice_sections USING btree (audio_file_id, piece_id);

CREATE INDEX practice_sections_organization_musicxml_file_idx ON public.practice_sections USING btree (musicxml_file_id, piece_id);

CREATE INDEX practice_sections_organization_piece_audio_file_idx ON public.practice_sections USING btree (piece_id, audio_file_id) WHERE (audio_file_id IS NOT NULL);

CREATE INDEX practice_sections_organization_piece_measure_idx ON public.practice_sections USING btree (piece_id, start_measure, sort_order, title, id);

CREATE INDEX practice_sections_organization_piece_musicxml_file_idx ON public.practice_sections USING btree (piece_id, musicxml_file_id) WHERE (musicxml_file_id IS NOT NULL);

CREATE INDEX practice_sections_piece_id_sort_idx ON public.practice_sections USING btree (piece_id, sort_order, created_at);

CREATE INDEX practice_sections_playback_set_idx ON public.practice_sections USING btree (piece_id, playback_set_id) WHERE (playback_set_id IS NOT NULL);

CREATE INDEX practice_sections_wrap_up_source_idx ON public.practice_sections USING btree (source_ensemble_id, source_rehearsal_id, sort_order, id) WHERE (source_rehearsal_id IS NOT NULL);

CREATE INDEX profiles_approved_by_idx ON public.profiles USING btree (approved_by);

CREATE INDEX profiles_deactivated_by_idx ON public.profiles USING btree (deactivated_by);

CREATE INDEX profiles_guest_access_expires_at_idx ON public.profiles USING btree (guest_access_expires_at) WHERE (role = 'guest'::text);

CREATE UNIQUE INDEX profiles_organization_email_normalized_key ON public.profiles USING btree (email_normalized) WHERE (email_normalized IS NOT NULL);

CREATE INDEX profiles_rejected_by_idx ON public.profiles USING btree (rejected_by);

CREATE INDEX profiles_role_display_name_idx ON public.profiles USING btree (role, display_name);

CREATE INDEX profiles_role_idx ON public.profiles USING btree (role);

CREATE INDEX profiles_status_idx ON public.profiles USING btree (status);

CREATE INDEX project_ensembles_ensemble_project_idx ON public.project_ensembles USING btree (ensemble_id, project_id);

CREATE INDEX project_pieces_organization_piece_idx ON public.project_pieces USING btree (piece_id, project_id);

CREATE INDEX project_pieces_organization_project_order_idx ON public.project_pieces USING btree (project_id, sort_order, piece_id);

CREATE INDEX project_pieces_project_id_sort_idx ON public.project_pieces USING btree (project_id, sort_order);

CREATE INDEX projects_organization_published_starts_at_idx ON public.projects USING btree (is_published, starts_at, title, id);

CREATE INDEX recordings_organization_piece_published_date_idx ON public.recordings USING btree (piece_id, is_published, recording_date DESC NULLS LAST, title, id);

CREATE INDEX recordings_organization_project_published_date_idx ON public.recordings USING btree (project_id, is_published, recording_date DESC NULLS LAST, title, id);

CREATE INDEX recordings_organization_storage_path_idx ON public.recordings USING btree (storage_path) WHERE (storage_path IS NOT NULL);

CREATE INDEX recordings_piece_id_idx ON public.recordings USING btree (piece_id);

CREATE INDEX recordings_project_id_idx ON public.recordings USING btree (project_id);

CREATE INDEX recordings_published_piece_sort_date_idx ON public.recordings USING btree (is_published, piece_id, sort_order, recording_date DESC);

CREATE INDEX recordings_published_project_sort_date_idx ON public.recordings USING btree (is_published, project_id, sort_order, recording_date DESC);

CREATE INDEX recordings_recording_date_idx ON public.recordings USING btree (recording_date);

CREATE INDEX rehearsal_attendance_organization_membership_idx ON public.rehearsal_attendance USING btree (membership_id) WHERE (membership_id IS NOT NULL);

CREATE INDEX rehearsal_attendance_organization_user_idx ON public.rehearsal_attendance USING btree (user_id, rehearsal_id);

CREATE INDEX rehearsal_attendance_rehearsal_id_idx ON public.rehearsal_attendance USING btree (rehearsal_id);

CREATE INDEX rehearsal_attendance_user_id_idx ON public.rehearsal_attendance USING btree (user_id);

CREATE INDEX rehearsal_groups_ensemble_voice_group_idx ON public.rehearsal_voice_groups USING btree (ensemble_id, voice_group_id);

CREATE INDEX rehearsal_pieces_organization_piece_idx ON public.rehearsal_pieces USING btree (piece_id, rehearsal_id);

CREATE INDEX rehearsal_pieces_organization_rehearsal_order_idx ON public.rehearsal_pieces USING btree (rehearsal_id, sort_order, piece_id);

CREATE INDEX rehearsal_pieces_rehearsal_id_sort_idx ON public.rehearsal_pieces USING btree (rehearsal_id, sort_order);

CREATE INDEX rehearsal_practice_sections_audience_idx ON public.rehearsal_practice_sections USING btree (ensemble_id, target_voice_group_id, rehearsal_id, sort_order);

CREATE INDEX rehearsal_practice_sections_organization_rehearsal_order_idx ON public.rehearsal_practice_sections USING btree (rehearsal_id, sort_order, practice_section_id);

CREATE INDEX rehearsal_practice_sections_organization_section_idx ON public.rehearsal_practice_sections USING btree (practice_section_id, rehearsal_id);

CREATE INDEX rehearsal_practice_sections_practice_section_id_idx ON public.rehearsal_practice_sections USING btree (practice_section_id);

CREATE INDEX rehearsal_practice_sections_rehearsal_id_sort_idx ON public.rehearsal_practice_sections USING btree (rehearsal_id, sort_order);

CREATE INDEX rehearsal_sections_ensemble_rehearsal_idx ON public.rehearsal_practice_sections USING btree (ensemble_id, rehearsal_id);

CREATE INDEX rehearsal_voice_groups_organization_ensemble_idx ON public.rehearsal_voice_groups USING btree (ensemble_id, rehearsal_id);

CREATE INDEX rehearsal_voice_groups_organization_rehearsal_idx ON public.rehearsal_voice_groups USING btree (rehearsal_id);

CREATE INDEX rehearsal_voice_groups_voice_group_idx ON public.rehearsal_voice_groups USING btree (voice_group_id, rehearsal_id);

CREATE INDEX rehearsals_is_cancelled_idx ON public.rehearsals USING btree (is_cancelled) WHERE is_cancelled;

CREATE INDEX rehearsals_member_hidden_at_idx ON public.rehearsals USING btree (member_hidden_at);

CREATE INDEX rehearsals_organization_archived_starts_at_idx ON public.rehearsals USING btree (archived_at, starts_at DESC, id);

CREATE INDEX rehearsals_organization_audience_starts_idx ON public.rehearsals USING btree (audience_scope, starts_at);

CREATE INDEX rehearsals_organization_ensemble_starts_idx ON public.rehearsals USING btree (ensemble_id, starts_at, id) WHERE (ensemble_id IS NOT NULL);

CREATE INDEX rehearsals_starts_at_idx ON public.rehearsals USING btree (starts_at);

CREATE INDEX user_activity_summary_last_meaningful_at_idx ON public.user_activity_summary USING btree (last_meaningful_at DESC);

CREATE INDEX user_activity_summary_organization_last_meaningful_idx ON public.user_activity_summary USING btree (last_meaningful_at DESC, user_id);

CREATE INDEX user_piece_activity_organization_piece_idx ON public.user_piece_activity USING btree (piece_id, user_id);

CREATE INDEX user_piece_activity_organization_user_recent_idx ON public.user_piece_activity USING btree (user_id, last_opened_at DESC, piece_id);

CREATE INDEX user_piece_activity_user_id_idx ON public.user_piece_activity USING btree (user_id);

CREATE INDEX user_resource_activity_organization_resource_idx ON public.user_resource_activity USING btree (resource_type, resource_id, user_id);

CREATE INDEX user_resource_activity_organization_user_recent_idx ON public.user_resource_activity USING btree (user_id, last_seen_at DESC, id);

CREATE INDEX user_resource_activity_user_last_seen_at_idx ON public.user_resource_activity USING btree (user_id, last_seen_at DESC);

CREATE UNIQUE INDEX voice_groups_ensemble_name_ci_idx ON public.voice_groups USING btree (ensemble_id, lower(btrim(name))) WHERE (ensemble_id IS NOT NULL);

CREATE UNIQUE INDEX voice_groups_legacy_organization_name_ci_idx ON public.voice_groups USING btree (lower(btrim(name))) WHERE (ensemble_id IS NULL);

CREATE INDEX voice_groups_organization_active_order_idx ON public.voice_groups USING btree (is_active, sort_order, lower(name), id);

CREATE INDEX voice_groups_organization_ensemble_active_order_idx ON public.voice_groups USING btree (ensemble_id, is_active, sort_order, lower(name), id);

CREATE TRIGGER auth_users_complete_password_setup AFTER UPDATE OF encrypted_password ON auth.users FOR EACH ROW WHEN ((((old.encrypted_password)::text IS DISTINCT FROM (new.encrypted_password)::text) AND ((COALESCE(new.encrypted_password, ''::character varying))::text <> ''::text))) EXECUTE FUNCTION private.complete_setup_after_password_change();

CREATE TRIGGER auth_users_mark_password_setup BEFORE INSERT OR UPDATE OF encrypted_password, raw_app_meta_data ON auth.users FOR EACH ROW EXECUTE FUNCTION private.mark_password_setup_completed();

CREATE TRIGGER auth_users_reject_deletion_pending_email_change BEFORE UPDATE OF email ON auth.users FOR EACH ROW EXECUTE FUNCTION private.reject_deletion_pending_auth_email_change();

CREATE TRIGGER auth_users_serialize_relationship_email_change BEFORE UPDATE OF email ON auth.users FOR EACH STATEMENT EXECUTE FUNCTION private.serialize_auth_email_relationship_scope_change();

CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE TRIGGER bind_pdf_annotation_layer BEFORE INSERT ON public.pdf_annotations FOR EACH ROW EXECUTE FUNCTION private.bind_pdf_annotation_layer();

CREATE TRIGGER choir_invitation_assignments_require_active_voice_group BEFORE INSERT OR UPDATE OF ensemble_id, voice_group_id ON public.choir_invitation_ensemble_assignments FOR EACH ROW EXECUTE FUNCTION private.ensure_active_voice_group_reference();

CREATE TRIGGER choir_invitations_admin_governance BEFORE INSERT OR DELETE OR UPDATE ON public.choir_invitations FOR EACH ROW EXECUTE FUNCTION private.guard_delegated_admin_invitation_management();

CREATE TRIGGER choir_invitations_reject_deletion_pending_identity BEFORE INSERT OR UPDATE OF auth_user_id, email_normalized, pii_redacted_at ON public.choir_invitations FOR EACH ROW EXECUTE FUNCTION private.reject_deletion_pending_identity_relation();

CREATE TRIGGER choir_invitations_serialize_scope_increase BEFORE INSERT OR UPDATE OF auth_user_id, email_normalized, pii_redacted_at ON public.choir_invitations FOR EACH STATEMENT EXECUTE FUNCTION private.serialize_member_invitation_scope_increase();

CREATE TRIGGER cleanup_assignment_practice_range AFTER DELETE ON public.practice_assignments FOR EACH ROW EXECUTE FUNCTION private.cleanup_assignment_practice_range();

CREATE TRIGGER ensemble_memberships_guard_identity BEFORE UPDATE ON public.ensemble_memberships FOR EACH ROW EXECUTE FUNCTION private.guard_ensemble_membership_identity();

CREATE TRIGGER ensemble_memberships_require_active_voice_group BEFORE INSERT OR UPDATE OF ensemble_id, voice_group_id ON public.ensemble_memberships FOR EACH ROW EXECUTE FUNCTION private.ensure_active_voice_group_reference();

CREATE TRIGGER ensemble_piece_file_audiences_guard_identity BEFORE UPDATE ON public.ensemble_piece_file_audiences FOR EACH ROW EXECUTE FUNCTION private.guard_ensemble_piece_file_audience_identity();

CREATE TRIGGER ensemble_pieces_guard_identity BEFORE UPDATE ON public.ensemble_pieces FOR EACH ROW EXECUTE FUNCTION private.guard_ensemble_piece_identity();

CREATE TRIGGER ensembles_guard_identity BEFORE UPDATE ON public.ensembles FOR EACH ROW EXECUTE FUNCTION private.guard_ensemble_identity();

CREATE TRIGGER ensembles_normalize_metadata BEFORE INSERT OR UPDATE ON public.ensembles FOR EACH ROW EXECUTE FUNCTION private.normalize_ensemble_metadata();

CREATE TRIGGER invalidate_musicxml_file_revision BEFORE UPDATE OF storage_path ON public.piece_files FOR EACH ROW EXECUTE FUNCTION private.invalidate_musicxml_file_revision();

CREATE TRIGGER learning_resources_claim_audio_storage_binding BEFORE INSERT OR UPDATE OF audio_file_path ON public.learning_resources FOR EACH ROW EXECUTE FUNCTION private.claim_storage_object_binding('choir-files', 'audio_file_path', 'learning_resource_audio');

CREATE TRIGGER learning_resources_claim_musicxml_storage_binding BEFORE INSERT OR UPDATE OF musicxml_file_path ON public.learning_resources FOR EACH ROW EXECUTE FUNCTION private.claim_storage_object_binding('choir-files', 'musicxml_file_path', 'learning_resource_musicxml');

CREATE TRIGGER learning_resources_claim_pdf_storage_binding BEFORE INSERT OR UPDATE OF file_path ON public.learning_resources FOR EACH ROW EXECUTE FUNCTION private.claim_storage_object_binding('choir-files', 'file_path', 'learning_resource_pdf');

CREATE TRIGGER learning_resources_release_audio_storage_binding AFTER DELETE OR UPDATE OF audio_file_path ON public.learning_resources FOR EACH ROW EXECUTE FUNCTION private.transition_removed_storage_object_binding('choir-files', 'audio_file_path', 'learning_resource_audio');

CREATE TRIGGER learning_resources_release_musicxml_storage_binding AFTER DELETE OR UPDATE OF musicxml_file_path ON public.learning_resources FOR EACH ROW EXECUTE FUNCTION private.transition_removed_storage_object_binding('choir-files', 'musicxml_file_path', 'learning_resource_musicxml');

CREATE TRIGGER learning_resources_release_pdf_storage_binding AFTER DELETE OR UPDATE OF file_path ON public.learning_resources FOR EACH ROW EXECUTE FUNCTION private.transition_removed_storage_object_binding('choir-files', 'file_path', 'learning_resource_pdf');

CREATE TRIGGER organization_audit_events_append_only BEFORE DELETE OR UPDATE ON public.organization_audit_events FOR EACH ROW EXECUTE FUNCTION private.reject_organization_audit_mutation();

CREATE TRIGGER organization_memberships_admin_governance AFTER INSERT OR DELETE OR UPDATE ON public.organization_memberships FOR EACH ROW EXECUTE FUNCTION private.guard_delegated_admin_membership_management();

CREATE TRIGGER organization_memberships_guard_identity BEFORE UPDATE ON public.organization_memberships FOR EACH ROW EXECUTE FUNCTION private.guard_membership_identity();

CREATE TRIGGER organization_memberships_reject_deletion_pending_identity BEFORE INSERT ON public.organization_memberships FOR EACH ROW EXECUTE FUNCTION private.reject_deletion_pending_identity_relation();

CREATE CONSTRAINT TRIGGER organization_memberships_require_active_owner AFTER INSERT OR DELETE OR UPDATE ON public.organization_memberships DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.enforce_active_organization_owner();

CREATE CONSTRAINT TRIGGER organization_memberships_require_anonymized_attendance AFTER DELETE ON public.organization_memberships DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION private.reject_membership_delete_with_live_attendance();

CREATE TRIGGER organization_memberships_require_password_setup BEFORE INSERT OR UPDATE OF status, account_setup_status, onboarding_method ON public.organization_memberships FOR EACH ROW EXECUTE FUNCTION private.require_password_for_onboarded_membership();

CREATE TRIGGER organization_memberships_serialize_scope_increase BEFORE INSERT ON public.organization_memberships FOR EACH STATEMENT EXECUTE FUNCTION private.serialize_member_invitation_scope_increase();

CREATE TRIGGER organization_memberships_sync_profile AFTER INSERT OR DELETE OR UPDATE ON public.organization_memberships FOR EACH ROW EXECUTE FUNCTION private.sync_membership_to_profile();

CREATE TRIGGER organization_memberships_write_audit AFTER INSERT OR DELETE OR UPDATE ON public.organization_memberships FOR EACH ROW EXECUTE FUNCTION private.audit_organization_membership_change();

CREATE TRIGGER organization_settings_guard_compatibility BEFORE UPDATE ON public.organization_settings FOR EACH ROW EXECUTE FUNCTION private.guard_organization_settings_compatibility();

CREATE TRIGGER organization_settings_write_audit AFTER UPDATE ON public.organization_settings FOR EACH ROW EXECUTE FUNCTION private.audit_organization_settings_update();

CREATE TRIGGER organizations_audit_admin_governance AFTER UPDATE OF admins_can_manage_admins ON public.choir FOR EACH ROW EXECUTE FUNCTION private.audit_organization_admin_governance_update();

CREATE TRIGGER organizations_guard_admin_governance BEFORE UPDATE OF admins_can_manage_admins ON public.choir FOR EACH ROW EXECUTE FUNCTION private.guard_organization_admin_governance_update();

CREATE TRIGGER organizations_sync_settings AFTER UPDATE OF name, status ON public.choir FOR EACH ROW EXECUTE FUNCTION private.sync_organization_to_settings();

CREATE TRIGGER piece_files_claim_storage_binding BEFORE INSERT OR UPDATE OF storage_path ON public.piece_files FOR EACH ROW EXECUTE FUNCTION private.claim_storage_object_binding('choir-files', 'storage_path', 'piece_file');

CREATE TRIGGER piece_files_release_storage_binding AFTER DELETE OR UPDATE OF storage_path ON public.piece_files FOR EACH ROW EXECUTE FUNCTION private.transition_removed_storage_object_binding('choir-files', 'storage_path', 'piece_file');

CREATE TRIGGER piece_reference_recordings_claim_storage_binding BEFORE INSERT OR UPDATE OF storage_path ON public.piece_reference_recordings FOR EACH ROW EXECUTE FUNCTION private.claim_storage_object_binding('choir-files', 'storage_path', 'piece_reference_recording');

CREATE TRIGGER piece_reference_recordings_release_storage_binding AFTER DELETE OR UPDATE OF storage_path ON public.piece_reference_recordings FOR EACH ROW EXECUTE FUNCTION private.transition_removed_storage_object_binding('choir-files', 'storage_path', 'piece_reference_recording');

CREATE TRIGGER practice_assignment_voice_groups_require_active_group BEFORE INSERT OR UPDATE ON public.practice_assignment_voice_groups FOR EACH ROW EXECUTE FUNCTION private.ensure_active_voice_group_reference();

CREATE TRIGGER practice_assignments_guard_identity BEFORE UPDATE ON public.practice_assignments FOR EACH ROW EXECUTE FUNCTION private.guard_practice_assignment_identity();

CREATE TRIGGER recordings_claim_storage_binding BEFORE INSERT OR UPDATE OF storage_path ON public.recordings FOR EACH ROW EXECUTE FUNCTION private.claim_storage_object_binding('concert-recordings', 'storage_path', 'concert_recording');

CREATE TRIGGER recordings_release_storage_binding AFTER DELETE OR UPDATE OF storage_path ON public.recordings FOR EACH ROW EXECUTE FUNCTION private.transition_removed_storage_object_binding('concert-recordings', 'storage_path', 'concert_recording');

CREATE TRIGGER rehearsal_attendance_reject_identity_change BEFORE INSERT OR UPDATE ON public.rehearsal_attendance FOR EACH ROW EXECUTE FUNCTION private.reject_rehearsal_attendance_identity_change();

CREATE TRIGGER rehearsal_voice_groups_require_active_group BEFORE INSERT OR UPDATE ON public.rehearsal_voice_groups FOR EACH ROW EXECUTE FUNCTION private.ensure_active_voice_group_reference();

CREATE TRIGGER rehearsals_guard_identity BEFORE UPDATE ON public.rehearsals FOR EACH ROW EXECUTE FUNCTION private.guard_rehearsal_identity();

CREATE TRIGGER seed_ensemble_piece_file_audiences_on_association AFTER INSERT OR UPDATE OF status ON public.ensemble_pieces FOR EACH ROW EXECUTE FUNCTION private.seed_ensemble_piece_file_audiences();

CREATE TRIGGER seed_ensemble_piece_file_audiences_on_file AFTER INSERT ON public.piece_files FOR EACH ROW EXECUTE FUNCTION private.seed_ensemble_piece_file_audiences();

CREATE TRIGGER seed_ensemble_practice_section_audiences_on_association AFTER INSERT OR UPDATE OF status ON public.ensemble_pieces FOR EACH ROW EXECUTE FUNCTION private.seed_ensemble_practice_section_audiences();

CREATE TRIGGER seed_ensemble_practice_section_audiences_on_section AFTER INSERT ON public.practice_sections FOR EACH ROW EXECUTE FUNCTION private.seed_ensemble_practice_section_audiences();

CREATE TRIGGER set_profile_email_normalized BEFORE INSERT OR UPDATE OF id, email_normalized ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_profile_email_normalized();

CREATE TRIGGER sync_practice_section_audience_metadata_on_section AFTER UPDATE OF is_active, sort_order ON public.practice_sections FOR EACH ROW EXECUTE FUNCTION private.sync_practice_section_audience_metadata();

CREATE TRIGGER sync_rehearsal_practice_section_audience_on_link AFTER INSERT OR DELETE OR UPDATE ON public.rehearsal_practice_sections FOR EACH ROW EXECUTE FUNCTION private.sync_rehearsal_practice_section_audience();

CREATE TRIGGER touch_calendar_events_updated_at BEFORE UPDATE ON public.calendar_events FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_calendar_retention_policy_updated_at BEFORE UPDATE ON public.calendar_retention_policy FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_calendar_subscription_tokens_updated_at BEFORE UPDATE ON public.calendar_subscription_tokens FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_choir_invitations_updated_at BEFORE UPDATE ON public.choir_invitations FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_concert_program_items_updated_at BEFORE UPDATE ON public.concert_program_items FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_ensemble_memberships_updated_at BEFORE UPDATE ON public.ensemble_memberships FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_ensemble_piece_file_audiences_updated_at BEFORE UPDATE ON public.ensemble_piece_file_audiences FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_ensemble_pieces_updated_at BEFORE UPDATE ON public.ensemble_pieces FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_ensemble_practice_section_audiences_updated_at BEFORE UPDATE ON public.ensemble_practice_section_audiences FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_ensembles_updated_at BEFORE UPDATE ON public.ensembles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_learning_resources_updated_at BEFORE UPDATE ON public.learning_resources FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_musicxml_part_mappings_updated_at BEFORE UPDATE ON public.musicxml_part_mappings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_musicxml_playback_analyses_updated_at BEFORE UPDATE ON public.musicxml_playback_analyses FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_organization_memberships_updated_at BEFORE UPDATE ON public.organization_memberships FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_organization_settings_updated_at BEFORE UPDATE ON public.organization_settings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_organizations_updated_at BEFORE UPDATE ON public.choir FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_piece_reference_recordings_updated_at BEFORE UPDATE ON public.piece_reference_recordings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_pieces_updated_at BEFORE UPDATE ON public.pieces FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_playback_sets_updated_at BEFORE UPDATE ON public.playback_sets FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_practice_assignments_updated_at BEFORE UPDATE ON public.practice_assignments FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_practice_sections_updated_at BEFORE UPDATE ON public.practice_sections FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_projects_updated_at BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_recordings_updated_at BEFORE UPDATE ON public.recordings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_rehearsal_attendance_updated_at BEFORE UPDATE ON public.rehearsal_attendance FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_rehearsals_updated_at BEFORE UPDATE ON public.rehearsals FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER touch_voice_groups_updated_at BEFORE UPDATE ON public.voice_groups FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE CONSTRAINT TRIGGER validate_ensemble_piece_file_audience_link AFTER INSERT OR DELETE OR UPDATE ON public.ensemble_piece_file_voice_groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_ensemble_piece_file_audience();

CREATE CONSTRAINT TRIGGER validate_ensemble_piece_file_audience_row AFTER INSERT OR UPDATE OF audience_scope ON public.ensemble_piece_file_audiences DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_ensemble_piece_file_audience();

CREATE CONSTRAINT TRIGGER validate_ensemble_practice_section_audience_link AFTER INSERT OR DELETE OR UPDATE ON public.ensemble_practice_section_voice_groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_ensemble_practice_section_audience();

CREATE CONSTRAINT TRIGGER validate_ensemble_practice_section_audience_row AFTER INSERT OR UPDATE OF audience_scope ON public.ensemble_practice_section_audiences DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_ensemble_practice_section_audience();

CREATE CONSTRAINT TRIGGER validate_practice_assignment_audience_link AFTER INSERT OR DELETE OR UPDATE ON public.practice_assignment_voice_groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_practice_assignment_audience();

CREATE CONSTRAINT TRIGGER validate_practice_assignment_audience_row AFTER INSERT OR DELETE OR UPDATE OF audience_scope ON public.practice_assignments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_practice_assignment_audience();

CREATE TRIGGER validate_practice_assignment_relationships_on_write BEFORE INSERT OR UPDATE OF ensemble_id, piece_id, rehearsal_id ON public.practice_assignments FOR EACH ROW EXECUTE FUNCTION private.validate_practice_assignment_relationships();

CREATE CONSTRAINT TRIGGER validate_rehearsal_audience_on_rehearsal AFTER INSERT OR UPDATE ON public.rehearsals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_rehearsal_audience();

CREATE CONSTRAINT TRIGGER validate_rehearsal_audience_on_voice_group AFTER INSERT OR DELETE OR UPDATE ON public.rehearsal_voice_groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_rehearsal_audience();

CREATE TRIGGER validate_rehearsal_piece_usage_on_write BEFORE INSERT OR UPDATE OF rehearsal_id, piece_id ON public.rehearsal_pieces FOR EACH ROW EXECUTE FUNCTION private.validate_rehearsal_piece_usage();

CREATE TRIGGER prevent_phase3_managed_storage_object_move BEFORE UPDATE OF bucket_id, name ON storage.objects FOR EACH ROW EXECUTE FUNCTION private.prevent_managed_storage_object_move();

ALTER TABLE ONLY private.account_deletion_requests
    ADD CONSTRAINT account_deletion_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY private.auth_identity_evaluation_queue
    ADD CONSTRAINT auth_identity_evaluation_queue_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY private.identity_audit_events
    ADD CONSTRAINT identity_audit_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY private.storage_object_bindings
    ADD CONSTRAINT storage_object_bindings_historical_migration_id_fkey FOREIGN KEY (historical_migration_id) REFERENCES private.storage_historical_migrations(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.bulk_member_operation_rows
    ADD CONSTRAINT bulk_member_operation_rows_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.bulk_member_operations(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.bulk_member_operations
    ADD CONSTRAINT bulk_member_operations_actor_membership_id_fkey FOREIGN KEY (actor_membership_id) REFERENCES public.organization_memberships(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.calendar_subscription_tokens
    ADD CONSTRAINT calendar_subscription_tokens_membership_fkey FOREIGN KEY (organization_membership_id) REFERENCES public.organization_memberships(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.choir_invitation_ensemble_assignments
    ADD CONSTRAINT choir_invitation_ensemble_assignments_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.choir_invitation_ensemble_assignments
    ADD CONSTRAINT choir_invitation_ensemble_assignments_invitation_fkey FOREIGN KEY (invitation_id) REFERENCES public.choir_invitations(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.choir_invitation_ensemble_assignments
    ADD CONSTRAINT choir_invitation_ensemble_assignments_voice_group_fkey FOREIGN KEY (ensemble_id, voice_group_id) REFERENCES public.voice_groups(ensemble_id, id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.choir_invitations
    ADD CONSTRAINT choir_invitations_auth_user_id_fkey FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.choir_invitations
    ADD CONSTRAINT choir_invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.concert_program_items
    ADD CONSTRAINT concert_program_items_concert_fkey FOREIGN KEY (concert_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.concert_program_items
    ADD CONSTRAINT concert_program_items_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.ensemble_memberships
    ADD CONSTRAINT ensemble_memberships_organization_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.ensemble_memberships
    ADD CONSTRAINT ensemble_memberships_organization_ensemble_voice_group_fkey FOREIGN KEY (ensemble_id, voice_group_id) REFERENCES public.voice_groups(ensemble_id, id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.ensemble_memberships
    ADD CONSTRAINT ensemble_memberships_organization_membership_fkey FOREIGN KEY (organization_membership_id) REFERENCES public.organization_memberships(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ensemble_piece_file_audiences
    ADD CONSTRAINT ensemble_piece_file_audiences_ensemble_piece_fkey FOREIGN KEY (ensemble_id, ensemble_piece_id, piece_id) REFERENCES public.ensemble_pieces(ensemble_id, id, piece_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ensemble_piece_file_audiences
    ADD CONSTRAINT ensemble_piece_file_audiences_piece_file_fkey FOREIGN KEY (piece_id, piece_file_id) REFERENCES public.piece_files(piece_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ensemble_piece_file_voice_groups
    ADD CONSTRAINT ensemble_piece_file_voice_groups_audience_fkey FOREIGN KEY (ensemble_id, audience_id) REFERENCES public.ensemble_piece_file_audiences(ensemble_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ensemble_piece_file_voice_groups
    ADD CONSTRAINT ensemble_piece_file_voice_groups_voice_group_fkey FOREIGN KEY (ensemble_id, voice_group_id) REFERENCES public.voice_groups(ensemble_id, id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.ensemble_pieces
    ADD CONSTRAINT ensemble_pieces_organization_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.ensemble_pieces
    ADD CONSTRAINT ensemble_pieces_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.ensemble_practice_section_audiences
    ADD CONSTRAINT ensemble_practice_section_audiences_ensemble_piece_fkey FOREIGN KEY (ensemble_id, ensemble_piece_id, piece_id) REFERENCES public.ensemble_pieces(ensemble_id, id, piece_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ensemble_practice_section_audiences
    ADD CONSTRAINT ensemble_practice_section_audiences_section_fkey FOREIGN KEY (piece_id, practice_section_id) REFERENCES public.practice_sections(piece_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ensemble_practice_section_voice_groups
    ADD CONSTRAINT ensemble_practice_section_voice_groups_audience_fkey FOREIGN KEY (ensemble_id, audience_id) REFERENCES public.ensemble_practice_section_audiences(ensemble_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ensemble_practice_section_voice_groups
    ADD CONSTRAINT ensemble_practice_section_voice_groups_voice_group_fkey FOREIGN KEY (ensemble_id, voice_group_id) REFERENCES public.voice_groups(ensemble_id, id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.guided_practice_settings
    ADD CONSTRAINT guided_practice_settings_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.measure_time_map_entries
    ADD CONSTRAINT measure_time_map_entries_organization_map_fkey FOREIGN KEY (map_id) REFERENCES public.measure_time_maps(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.measure_time_maps
    ADD CONSTRAINT measure_time_maps_imported_by_fkey FOREIGN KEY (imported_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.measure_time_maps
    ADD CONSTRAINT measure_time_maps_organization_piece_audio_file_fkey FOREIGN KEY (piece_id, audio_file_id) REFERENCES public.piece_files(piece_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.measure_time_maps
    ADD CONSTRAINT measure_time_maps_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.musicxml_part_mappings
    ADD CONSTRAINT musicxml_part_mappings_file_revision_fkey FOREIGN KEY (piece_file_id, source_revision) REFERENCES public.piece_files(id, storage_path) ON DELETE CASCADE;

ALTER TABLE ONLY public.musicxml_part_mappings
    ADD CONSTRAINT musicxml_part_mappings_voice_group_fkey FOREIGN KEY (voice_group_id) REFERENCES public.voice_groups(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.musicxml_playback_analyses
    ADD CONSTRAINT musicxml_playback_analyses_file_revision_fkey FOREIGN KEY (piece_file_id, source_revision) REFERENCES public.piece_files(id, storage_path) ON DELETE CASCADE;

ALTER TABLE ONLY public.organization_audit_events
    ADD CONSTRAINT organization_audit_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.organization_memberships
    ADD CONSTRAINT organization_memberships_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.organization_memberships
    ADD CONSTRAINT organization_memberships_deactivated_by_fkey FOREIGN KEY (deactivated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.organization_memberships
    ADD CONSTRAINT organization_memberships_rejected_by_fkey FOREIGN KEY (rejected_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.organization_memberships
    ADD CONSTRAINT organization_memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);

ALTER TABLE ONLY public.organization_settings
    ADD CONSTRAINT organization_settings_organization_fkey FOREIGN KEY (id) REFERENCES public.choir(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.pdf_annotation_layers
    ADD CONSTRAINT pdf_annotation_layers_file_fkey FOREIGN KEY (piece_file_id) REFERENCES public.piece_files(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pdf_annotation_layers
    ADD CONSTRAINT pdf_annotation_layers_learning_resource_fkey FOREIGN KEY (learning_resource_id) REFERENCES public.learning_resources(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pdf_annotation_layers
    ADD CONSTRAINT pdf_annotation_layers_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pdf_annotations
    ADD CONSTRAINT pdf_annotations_layer_fkey FOREIGN KEY (piece_file_id, layer_id) REFERENCES public.pdf_annotation_layers(piece_file_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pdf_annotations
    ADD CONSTRAINT pdf_annotations_learning_layer_fkey FOREIGN KEY (learning_resource_id, layer_id) REFERENCES public.pdf_annotation_layers(learning_resource_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pdf_annotations
    ADD CONSTRAINT pdf_annotations_learning_resource_fkey FOREIGN KEY (learning_resource_id) REFERENCES public.learning_resources(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pdf_annotations
    ADD CONSTRAINT pdf_annotations_piece_file_fkey FOREIGN KEY (piece_file_id) REFERENCES public.piece_files(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pdf_annotations
    ADD CONSTRAINT pdf_annotations_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.piece_files
    ADD CONSTRAINT piece_files_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.piece_reference_recordings
    ADD CONSTRAINT piece_reference_recordings_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_ensemble_piece_fkey FOREIGN KEY (ensemble_id, piece_id) REFERENCES public.ensemble_pieces(ensemble_id, piece_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_measure_map_fkey FOREIGN KEY (piece_id, measure_map_id) REFERENCES public.measure_time_maps(piece_id, id) ON DELETE SET NULL (measure_map_id);

ALTER TABLE ONLY public.playback_sets
    ADD CONSTRAINT playback_sets_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.playback_tracks
    ADD CONSTRAINT playback_tracks_organization_set_fkey FOREIGN KEY (piece_id, ensemble_id, playback_set_id) REFERENCES public.playback_sets(piece_id, ensemble_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.playback_tracks
    ADD CONSTRAINT playback_tracks_piece_file_fkey FOREIGN KEY (piece_id, piece_file_id) REFERENCES public.piece_files(piece_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.playback_tracks
    ADD CONSTRAINT playback_tracks_voice_group_fkey FOREIGN KEY (ensemble_id, voice_group_id) REFERENCES public.voice_groups(ensemble_id, id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.practice_assignment_retention_policy
    ADD CONSTRAINT practice_assignment_retention_policy_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.practice_assignment_voice_groups
    ADD CONSTRAINT practice_assignment_voice_groups_assignment_fkey FOREIGN KEY (practice_assignment_id) REFERENCES public.practice_assignments(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.practice_assignment_voice_groups
    ADD CONSTRAINT practice_assignment_voice_groups_ensemble_assignment_fkey FOREIGN KEY (ensemble_id, practice_assignment_id) REFERENCES public.practice_assignments(ensemble_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.practice_assignment_voice_groups
    ADD CONSTRAINT practice_assignment_voice_groups_ensemble_voice_group_fkey FOREIGN KEY (ensemble_id, voice_group_id) REFERENCES public.voice_groups(ensemble_id, id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.practice_assignment_voice_groups
    ADD CONSTRAINT practice_assignment_voice_groups_voice_group_fkey FOREIGN KEY (voice_group_id) REFERENCES public.voice_groups(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_organization_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_organization_ensemble_piece_fkey FOREIGN KEY (ensemble_id, piece_id) REFERENCES public.ensemble_pieces(ensemble_id, piece_id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_organization_ensemble_rehearsal_fkey FOREIGN KEY (ensemble_id, rehearsal_id) REFERENCES public.rehearsals(ensemble_id, id) ON DELETE SET NULL (rehearsal_id);

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_organization_ensemble_source_rehearsal_fke FOREIGN KEY (ensemble_id, source_rehearsal_id) REFERENCES public.rehearsals(ensemble_id, id) ON DELETE SET NULL (source_rehearsal_id);

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_organization_piece_section_fkey FOREIGN KEY (piece_id, practice_section_id) REFERENCES public.practice_sections(piece_id, id) ON DELETE SET NULL (practice_section_id);

ALTER TABLE ONLY public.practice_assignments
    ADD CONSTRAINT practice_assignments_organization_rehearsal_fkey FOREIGN KEY (rehearsal_id) REFERENCES public.rehearsals(id) ON DELETE SET NULL (rehearsal_id);

ALTER TABLE ONLY public.practice_sections
    ADD CONSTRAINT practice_sections_assignment_owner_fkey FOREIGN KEY (created_for_assignment_id) REFERENCES public.practice_assignments(id) ON DELETE SET NULL (created_for_assignment_id);

ALTER TABLE ONLY public.practice_sections
    ADD CONSTRAINT practice_sections_organization_piece_audio_file_fkey FOREIGN KEY (piece_id, audio_file_id) REFERENCES public.piece_files(piece_id, id) ON DELETE SET NULL (audio_file_id);

ALTER TABLE ONLY public.practice_sections
    ADD CONSTRAINT practice_sections_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.practice_sections
    ADD CONSTRAINT practice_sections_organization_piece_musicxml_file_fkey FOREIGN KEY (piece_id, musicxml_file_id) REFERENCES public.piece_files(piece_id, id) ON DELETE SET NULL (musicxml_file_id);

ALTER TABLE ONLY public.practice_sections
    ADD CONSTRAINT practice_sections_organization_source_rehearsal_fkey FOREIGN KEY (source_ensemble_id, source_rehearsal_id) REFERENCES public.rehearsals(ensemble_id, id) ON DELETE SET NULL (source_ensemble_id, source_rehearsal_id);

ALTER TABLE ONLY public.practice_sections
    ADD CONSTRAINT practice_sections_playback_set_fkey FOREIGN KEY (piece_id, playback_set_id) REFERENCES public.playback_sets(piece_id, id) ON DELETE SET NULL (playback_set_id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_deactivated_by_fkey FOREIGN KEY (deactivated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_rejected_by_fkey FOREIGN KEY (rejected_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.project_ensembles
    ADD CONSTRAINT project_ensembles_organization_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.project_ensembles
    ADD CONSTRAINT project_ensembles_organization_project_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_pieces
    ADD CONSTRAINT project_pieces_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_pieces
    ADD CONSTRAINT project_pieces_organization_project_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.recordings
    ADD CONSTRAINT recordings_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE SET NULL (piece_id);

ALTER TABLE ONLY public.recordings
    ADD CONSTRAINT recordings_organization_project_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL (project_id);

ALTER TABLE ONLY public.rehearsal_attendance
    ADD CONSTRAINT rehearsal_attendance_organization_membership_fkey FOREIGN KEY (membership_id) REFERENCES public.organization_memberships(id) ON DELETE SET NULL (membership_id);

ALTER TABLE ONLY public.rehearsal_attendance
    ADD CONSTRAINT rehearsal_attendance_organization_rehearsal_fkey FOREIGN KEY (rehearsal_id) REFERENCES public.rehearsals(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_attendance
    ADD CONSTRAINT rehearsal_attendance_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.rehearsal_pieces
    ADD CONSTRAINT rehearsal_pieces_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_pieces
    ADD CONSTRAINT rehearsal_pieces_organization_rehearsal_fkey FOREIGN KEY (rehearsal_id) REFERENCES public.rehearsals(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_practice_sections
    ADD CONSTRAINT rehearsal_practice_sections_exact_rehearsal_fkey FOREIGN KEY (ensemble_id, rehearsal_id) REFERENCES public.rehearsals(ensemble_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_practice_sections
    ADD CONSTRAINT rehearsal_practice_sections_organization_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.rehearsal_practice_sections
    ADD CONSTRAINT rehearsal_practice_sections_organization_rehearsal_fkey FOREIGN KEY (rehearsal_id) REFERENCES public.rehearsals(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_practice_sections
    ADD CONSTRAINT rehearsal_practice_sections_organization_section_fkey FOREIGN KEY (practice_section_id) REFERENCES public.practice_sections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_practice_sections
    ADD CONSTRAINT rehearsal_practice_sections_target_voice_group_fkey FOREIGN KEY (ensemble_id, target_voice_group_id) REFERENCES public.voice_groups(ensemble_id, id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.rehearsal_private_notes
    ADD CONSTRAINT rehearsal_private_notes_rehearsal_fkey FOREIGN KEY (ensemble_id, rehearsal_id) REFERENCES public.rehearsals(ensemble_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_voice_groups
    ADD CONSTRAINT rehearsal_voice_groups_organization_ensemble_rehearsal_fkey FOREIGN KEY (ensemble_id, rehearsal_id) REFERENCES public.rehearsals(ensemble_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_voice_groups
    ADD CONSTRAINT rehearsal_voice_groups_organization_ensemble_voice_group_fkey FOREIGN KEY (ensemble_id, voice_group_id) REFERENCES public.voice_groups(ensemble_id, id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.rehearsal_voice_groups
    ADD CONSTRAINT rehearsal_voice_groups_rehearsal_fkey FOREIGN KEY (rehearsal_id) REFERENCES public.rehearsals(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.rehearsal_voice_groups
    ADD CONSTRAINT rehearsal_voice_groups_voice_group_fkey FOREIGN KEY (voice_group_id) REFERENCES public.voice_groups(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.rehearsals
    ADD CONSTRAINT rehearsals_organization_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.user_activity_summary
    ADD CONSTRAINT user_activity_summary_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.user_piece_activity
    ADD CONSTRAINT user_piece_activity_organization_piece_fkey FOREIGN KEY (piece_id) REFERENCES public.pieces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.user_piece_activity
    ADD CONSTRAINT user_piece_activity_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.user_resource_activity
    ADD CONSTRAINT user_resource_activity_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.voice_groups
    ADD CONSTRAINT voice_groups_organization_ensemble_fkey FOREIGN KEY (ensemble_id) REFERENCES public.ensembles(id) ON DELETE RESTRICT;

ALTER TABLE private.identity_audit_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE private.storage_historical_migration_gate ENABLE ROW LEVEL SECURITY;

ALTER TABLE private.storage_historical_migrations ENABLE ROW LEVEL SECURITY;

ALTER TABLE private.storage_janitor_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE private.storage_janitor_orphan_observations ENABLE ROW LEVEL SECURITY;

ALTER TABLE private.storage_object_bindings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Active members read organization settings" ON public.organization_settings FOR SELECT TO authenticated USING ((( SELECT private.organization_is_active() AS organization_is_active) AND ( SELECT private.has_org_role(ARRAY['owner'::text, 'admin'::text, 'member'::text, 'guest'::text]) AS has_org_role)));

CREATE POLICY "Active members read the choir" ON public.choir FOR SELECT TO authenticated USING ((( SELECT private.organization_is_active() AS organization_is_active) AND ( SELECT private.has_active_membership() AS has_active_membership)));

CREATE POLICY "Admins create Ensemble Guided Practice settings" ON public.guided_practice_settings FOR INSERT TO authenticated WITH CHECK ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) AND (EXISTS ( SELECT 1
   FROM public.ensembles e
  WHERE (true AND (e.id = guided_practice_settings.ensemble_id) AND (e.status = 'active'::text))))));

CREATE POLICY "Admins create Ensemble assignment retention policy" ON public.practice_assignment_retention_policy FOR INSERT TO authenticated WITH CHECK ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) AND (EXISTS ( SELECT 1
   FROM public.ensembles e
  WHERE (true AND (e.id = practice_assignment_retention_policy.ensemble_id) AND (e.status = 'active'::text))))));

CREATE POLICY "Admins update Ensemble Guided Practice settings" ON public.guided_practice_settings FOR UPDATE TO authenticated USING (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability)) WITH CHECK ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) AND (EXISTS ( SELECT 1
   FROM public.ensembles e
  WHERE (true AND (e.id = guided_practice_settings.ensemble_id) AND (e.status = 'active'::text))))));

CREATE POLICY "Admins update Ensemble assignment retention policy" ON public.practice_assignment_retention_policy FOR UPDATE TO authenticated USING (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability)) WITH CHECK ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) AND (EXISTS ( SELECT 1
   FROM public.ensembles e
  WHERE (true AND (e.id = practice_assignment_retention_policy.ensemble_id) AND (e.status = 'active'::text))))));

CREATE POLICY "Batch 4 delete calendar events" ON public.calendar_events FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete calendar retention policy" ON public.calendar_retention_policy FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete learning resources" ON public.learning_resources FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete measure maps" ON public.measure_time_maps FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete piece files" ON public.piece_files FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete piece reference recordings" ON public.piece_reference_recordings FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete pieces" ON public.pieces FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete project pieces" ON public.project_pieces FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete projects" ON public.projects FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 delete recordings" ON public.recordings FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert calendar events" ON public.calendar_events FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert calendar retention policy" ON public.calendar_retention_policy FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert learning resources" ON public.learning_resources FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert measure maps" ON public.measure_time_maps FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert piece files" ON public.piece_files FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert piece reference recordings" ON public.piece_reference_recordings FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert pieces" ON public.pieces FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert project pieces" ON public.project_pieces FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert projects" ON public.projects FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 insert recordings" ON public.recordings FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 read calendar events" ON public.calendar_events FOR SELECT TO authenticated USING ((private.has_org_capability('content_management'::text) OR (private.has_org_capability('content_read'::text) AND (visibility = 'members'::text) AND (member_hidden_at IS NULL))));

CREATE POLICY "Batch 4 read calendar retention policy" ON public.calendar_retention_policy FOR SELECT TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 read learning resources" ON public.learning_resources FOR SELECT TO authenticated USING ((private.has_org_capability('content_management'::text) OR (private.has_org_capability('content_read'::text) AND (is_visible = true))));

CREATE POLICY "Batch 4 update calendar events" ON public.calendar_events FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update calendar retention policy" ON public.calendar_retention_policy FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update learning resources" ON public.learning_resources FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update measure maps" ON public.measure_time_maps FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update piece files" ON public.piece_files FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update piece reference recordings" ON public.piece_reference_recordings FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update pieces" ON public.pieces FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update project pieces" ON public.project_pieces FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update projects" ON public.projects FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 4 update recordings" ON public.recordings FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 5 delete measure time map entries" ON public.measure_time_map_entries FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Batch 5 insert measure time map entries" ON public.measure_time_map_entries FOR INSERT TO authenticated WITH CHECK ((private.has_org_capability('content_management'::text) AND (EXISTS ( SELECT 1
   FROM public.measure_time_maps map
  WHERE (true AND (map.id = measure_time_map_entries.map_id))))));

CREATE POLICY "Batch 5 read measure time map entries" ON public.measure_time_map_entries FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((EXISTS ( SELECT 1
   FROM private.current_user_content_access() current_user_content_access(allowed))) AND (map_id IN ( SELECT map.id
   FROM (public.measure_time_maps map
     JOIN public.pieces piece ON ((true AND (piece.id = map.piece_id))))
  WHERE ((map.is_active = true) AND (piece.is_visible = true)))))));

CREATE POLICY "Batch 5 read user activity summaries" ON public.user_activity_summary FOR SELECT TO authenticated USING ((private.has_org_role(ARRAY['owner'::text, 'admin'::text]) OR ((user_id = ( SELECT auth.uid() AS uid)) AND private.has_org_role(ARRAY['owner'::text, 'admin'::text, 'member'::text]))));

CREATE POLICY "Batch 5 read user piece activity" ON public.user_piece_activity FOR SELECT TO authenticated USING ((private.has_org_role(ARRAY['owner'::text, 'admin'::text]) OR ((user_id = ( SELECT auth.uid() AS uid)) AND private.has_org_role(ARRAY['owner'::text, 'admin'::text, 'member'::text]))));

CREATE POLICY "Batch 5 read user resource activity" ON public.user_resource_activity FOR SELECT TO authenticated USING ((private.has_org_role(ARRAY['owner'::text, 'admin'::text]) OR ((user_id = ( SELECT auth.uid() AS uid)) AND private.has_org_role(ARRAY['owner'::text, 'admin'::text, 'member'::text]))));

CREATE POLICY "Batch 5 update measure time map entries" ON public.measure_time_map_entries FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK ((private.has_org_capability('content_management'::text) AND (EXISTS ( SELECT 1
   FROM public.measure_time_maps map
  WHERE (true AND (map.id = measure_time_map_entries.map_id))))));

CREATE POLICY "Batch 8 read profiles by canonical membership" ON public.profiles FOR SELECT TO authenticated USING ((((id = ( SELECT auth.uid() AS uid)) AND private.organization_is_active() AND private.has_active_membership()) OR private.has_org_capability('member_directory_read'::text)));

CREATE POLICY "Create Concert programs" ON public.concert_program_items FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Create authorized annotation layers" ON public.pdf_annotation_layers FOR INSERT TO authenticated WITH CHECK (((created_by_user_id = ( SELECT auth.uid() AS uid)) AND private.can_read_pdf_annotation_target(piece_file_id, learning_resource_id) AND (((layer_type = 'personal'::text) AND (owner_user_id = ( SELECT auth.uid() AS uid))) OR ((layer_type = 'shared'::text) AND private.can_edit_shared_annotations(piece_file_id, learning_resource_id)))));

CREATE POLICY "Create authorized layered PDF annotations" ON public.pdf_annotations FOR INSERT TO authenticated WITH CHECK (private.can_write_pdf_annotation_layer(layer_id));

CREATE POLICY "Delete Concert programs" ON public.concert_program_items FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "Delete authorized annotation layers" ON public.pdf_annotation_layers FOR DELETE TO authenticated USING ((private.can_read_pdf_annotation_target(piece_file_id, learning_resource_id) AND (((layer_type = 'personal'::text) AND (owner_user_id = ( SELECT auth.uid() AS uid))) OR ((layer_type = 'shared'::text) AND private.can_edit_shared_annotations(piece_file_id, learning_resource_id)))));

CREATE POLICY "Delete authorized layered PDF annotations" ON public.pdf_annotations FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.pdf_annotation_layers l
  WHERE ((l.id = pdf_annotations.layer_id) AND (((l.layer_type = 'personal'::text) AND (l.owner_user_id = ( SELECT auth.uid() AS uid))) OR ((l.layer_type = 'shared'::text) AND private.can_edit_shared_annotations(l.piece_file_id)))))));

CREATE POLICY "I3B managers delete reusable Practice Sections" ON public.practice_sections FOR DELETE TO authenticated USING (private.has_org_capability('content_management'::text));

CREATE POLICY "I3B managers insert reusable Practice Sections" ON public.practice_sections FOR INSERT TO authenticated WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "I3B managers update reusable Practice Sections" ON public.practice_sections FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

CREATE POLICY "Managers and matching recipients read invitations" ON public.choir_invitations FOR SELECT TO authenticated USING ((( SELECT private.has_org_capability('membership_administration'::text) AS has_org_capability) OR ((auth_user_id = ( SELECT auth.uid() AS uid)) AND (email_normalized = lower(btrim(COALESCE((( SELECT auth.jwt() AS jwt) ->> 'email'::text), ''::text)))) AND (cancelled_at IS NULL) AND ((accepted_at IS NOT NULL) OR (expires_at IS NULL) OR (expires_at > now())))));

CREATE POLICY "Managers delete MusicXML part mappings" ON public.musicxml_part_mappings FOR DELETE TO authenticated USING (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability));

CREATE POLICY "Managers delete MusicXML playback analyses" ON public.musicxml_playback_analyses FOR DELETE TO authenticated USING (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability));

CREATE POLICY "Managers insert MusicXML part mappings" ON public.musicxml_part_mappings FOR INSERT TO authenticated WITH CHECK (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability));

CREATE POLICY "Managers insert MusicXML playback analyses" ON public.musicxml_playback_analyses FOR INSERT TO authenticated WITH CHECK (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability));

CREATE POLICY "Managers or subjects read ensemble memberships" ON public.ensemble_memberships FOR SELECT TO authenticated USING ((( SELECT private.has_org_capability('membership_administration'::text) AS has_org_capability) OR ((organization_membership_id = ( SELECT private.current_membership_id() AS current_membership_id)) AND ( SELECT private.has_ensemble_membership(ensemble_memberships.ensemble_id) AS has_ensemble_membership))));

CREATE POLICY "Managers update MusicXML part mappings" ON public.musicxml_part_mappings FOR UPDATE TO authenticated USING (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability)) WITH CHECK (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability));

CREATE POLICY "Managers update MusicXML playback analyses" ON public.musicxml_playback_analyses FOR UPDATE TO authenticated USING (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability)) WITH CHECK (( SELECT private.has_org_capability('content_management'::text) AS has_org_capability));

CREATE POLICY "Members read authorized organization memberships" ON public.organization_memberships FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.has_org_capability('member_directory_read'::text) AS has_org_capability)));

CREATE POLICY "Members read visible MusicXML part mappings" ON public.musicxml_part_mappings FOR SELECT TO authenticated USING ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) OR (EXISTS ( SELECT
   FROM public.piece_files file
  WHERE (file.id = musicxml_part_mappings.piece_file_id)))));

CREATE POLICY "Members read visible MusicXML playback analyses" ON public.musicxml_playback_analyses FOR SELECT TO authenticated USING ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) OR (EXISTS ( SELECT
   FROM public.piece_files file
  WHERE (file.id = musicxml_playback_analyses.piece_file_id)))));

CREATE POLICY "Organization authority or association reads ensembles" ON public.ensembles FOR SELECT TO authenticated USING ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) OR ( SELECT private.has_ensemble_membership(ensembles.id) AS has_ensemble_membership)));

CREATE POLICY "Organization managers read audit events" ON public.organization_audit_events FOR SELECT TO authenticated USING (( SELECT private.has_org_capability('audit_read'::text) AS has_org_capability));

CREATE POLICY "Organization managers read invitation Ensemble intent" ON public.choir_invitation_ensemble_assignments FOR SELECT TO authenticated USING (( SELECT private.has_org_capability('member_directory_read'::text) AS has_org_capability));

CREATE POLICY "Organization managers update settings" ON public.organization_settings FOR UPDATE TO authenticated USING (( SELECT private.has_org_capability('organization_settings_management'::text) AS has_org_capability)) WITH CHECK (( SELECT private.has_org_capability('organization_settings_management'::text) AS has_org_capability));

CREATE POLICY "Phase 6.5E delete rehearsal attendance" ON public.rehearsal_attendance FOR DELETE TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E delete rehearsal audiences" ON public.rehearsal_voice_groups FOR DELETE TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E delete rehearsal pieces" ON public.rehearsal_pieces FOR DELETE TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E delete rehearsal practice sections" ON public.rehearsal_practice_sections FOR DELETE TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E delete rehearsals" ON public.rehearsals FOR DELETE TO authenticated USING ((id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E insert rehearsal attendance" ON public.rehearsal_attendance FOR INSERT TO authenticated WITH CHECK (((rehearsal_id, user_id) IN ( SELECT manageable.rehearsal_id,
    manageable.user_id
   FROM private.current_user_manageable_rehearsal_attendance_targets() manageable(rehearsal_id, user_id))));

CREATE POLICY "Phase 6.5E insert rehearsal audiences" ON public.rehearsal_voice_groups FOR INSERT TO authenticated WITH CHECK (((ensemble_id IS NOT NULL) AND ((rehearsal_id, ensemble_id) IN ( SELECT manageable.rehearsal_id,
    manageable.ensemble_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))) AND ((ensemble_id, voice_group_id) IN ( SELECT voice_group.ensemble_id,
    voice_group.id
   FROM public.voice_groups voice_group))));

CREATE POLICY "Phase 6.5E insert rehearsal pieces" ON public.rehearsal_pieces FOR INSERT TO authenticated WITH CHECK ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E insert rehearsal practice sections" ON public.rehearsal_practice_sections FOR INSERT TO authenticated WITH CHECK ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E insert rehearsals" ON public.rehearsals FOR INSERT TO authenticated WITH CHECK (((ensemble_id IS NOT NULL) AND (ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id)))));

CREATE POLICY "Phase 6.5E read rehearsal attendance" ON public.rehearsal_attendance FOR SELECT TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E read rehearsal audiences" ON public.rehearsal_voice_groups FOR SELECT TO authenticated USING ((rehearsal_id IN ( SELECT readable.rehearsal_id
   FROM private.current_user_readable_rehearsals() readable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E read rehearsal practice sections" ON public.rehearsal_practice_sections FOR SELECT TO authenticated USING ((((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))) AND (practice_section_id IN ( SELECT manageable.practice_section_id
   FROM private.current_user_managed_active_practice_sections() manageable(practice_section_id)))) OR ((rehearsal_id, practice_section_id) IN ( SELECT readable.rehearsal_id,
    readable.practice_section_id
   FROM private.current_user_readable_rehearsal_practice_sections() readable(rehearsal_id, practice_section_id)))));

CREATE POLICY "Phase 6.5E read rehearsals" ON public.rehearsals FOR SELECT TO authenticated USING (((ensemble_id IS NOT NULL) AND ((ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id))) OR (id IN ( SELECT readable.rehearsal_id
   FROM private.current_user_readable_rehearsals() readable(rehearsal_id, ensemble_id))))));

CREATE POLICY "Phase 6.5E update rehearsal attendance" ON public.rehearsal_attendance FOR UPDATE TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id)))) WITH CHECK (((rehearsal_id, user_id) IN ( SELECT manageable.rehearsal_id,
    manageable.user_id
   FROM private.current_user_manageable_rehearsal_attendance_targets() manageable(rehearsal_id, user_id))));

CREATE POLICY "Phase 6.5E update rehearsal audiences" ON public.rehearsal_voice_groups FOR UPDATE TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id)))) WITH CHECK (((ensemble_id IS NOT NULL) AND (rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id)))));

CREATE POLICY "Phase 6.5E update rehearsal pieces" ON public.rehearsal_pieces FOR UPDATE TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id)))) WITH CHECK ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E update rehearsal practice sections" ON public.rehearsal_practice_sections FOR UPDATE TO authenticated USING ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id)))) WITH CHECK ((rehearsal_id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5E update rehearsals" ON public.rehearsals FOR UPDATE TO authenticated USING ((id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id)))) WITH CHECK ((id IN ( SELECT manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY "Phase 6.5F read Ensemble-authorized Piece files" ON public.piece_files FOR SELECT TO authenticated USING ((id IN ( SELECT readable.piece_file_id
   FROM private.current_user_readable_piece_files() readable(piece_file_id))));

CREATE POLICY "Phase 6.5F read Organization repertoire" ON public.pieces FOR SELECT TO authenticated USING ((ARRAY['manage'::text, ('piece:'::text || (id)::text)] && ( SELECT readable.authorization_keys
   FROM private.current_user_readable_pieces() readable(authorization_keys))));

CREATE POLICY "Phase 6.5F read associated Concert recordings" ON public.recordings FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((is_published = true) AND (project_id IN ( SELECT readable.project_id
   FROM private.current_user_readable_projects() readable(project_id))) AND ((piece_id IS NULL) OR (piece_id IN ( SELECT readable.piece_id
   FROM private.current_user_readable_piece_keys() readable(piece_id)))))));

CREATE POLICY "Phase 6.5F read associated Project programs" ON public.project_pieces FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((project_id IN ( SELECT readable.project_id
   FROM private.current_user_readable_projects() readable(project_id))) AND (piece_id IN ( SELECT readable.piece_id
   FROM private.current_user_readable_piece_keys() readable(piece_id))))));

CREATE POLICY "Phase 6.5F read associated Projects" ON public.projects FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR (id IN ( SELECT readable.project_id
   FROM private.current_user_readable_projects() readable(project_id)))));

CREATE POLICY "Phase 6.5F read exact-Ensemble rehearsal pieces" ON public.rehearsal_pieces FOR SELECT TO authenticated USING (((rehearsal_id IN ( SELECT readable.rehearsal_id
   FROM private.current_user_readable_rehearsals() readable(rehearsal_id, ensemble_id))) AND ((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((rehearsal_id, piece_id) IN ( SELECT readable.rehearsal_id,
    readable.piece_id
   FROM private.current_user_readable_rehearsal_piece_keys() readable(rehearsal_id, piece_id))))));

CREATE POLICY "Phase 6.5F read shared Piece measure maps" ON public.measure_time_maps FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((is_active = true) AND (piece_id IN ( SELECT readable.piece_id
   FROM private.current_user_readable_piece_keys() readable(piece_id))) AND ((piece_id, audio_file_id) IN ( SELECT readable.piece_id,
    readable.piece_file_id
   FROM private.current_user_readable_piece_file_keys() readable(piece_id, piece_file_id))))));

CREATE POLICY "Phase 6.5F read shared Piece reference recordings" ON public.piece_reference_recordings FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((is_published = true) AND (piece_id IN ( SELECT readable.piece_id
   FROM private.current_user_readable_piece_keys() readable(piece_id))))));

CREATE POLICY "Phase 6.5G delete exact-Ensemble Assignment audiences" ON public.practice_assignment_voice_groups FOR DELETE TO authenticated USING ((ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id))));

CREATE POLICY "Phase 6.5G delete exact-Ensemble Practice Assignments" ON public.practice_assignments FOR DELETE TO authenticated USING ((ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id))));

CREATE POLICY "Phase 6.5G insert exact-Ensemble Assignment audiences" ON public.practice_assignment_voice_groups FOR INSERT TO authenticated WITH CHECK (((ensemble_id IS NOT NULL) AND (ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id)))));

CREATE POLICY "Phase 6.5G insert exact-Ensemble Practice Assignments" ON public.practice_assignments FOR INSERT TO authenticated WITH CHECK (((ensemble_id IS NOT NULL) AND (ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id)))));

CREATE POLICY "Phase 6.5G read exact-Ensemble Assignment audiences" ON public.practice_assignment_voice_groups FOR SELECT TO authenticated USING (((ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id))) OR ((ensemble_id, practice_assignment_id) IN ( SELECT readable.ensemble_id,
    readable.practice_assignment_id
   FROM private.current_user_readable_practice_assignments() readable(ensemble_id, practice_assignment_id)))));

CREATE POLICY "Phase 6.5G read exact-Ensemble Practice Assignments" ON public.practice_assignments FOR SELECT TO authenticated USING (((ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id))) OR ((ensemble_id, id) IN ( SELECT readable.ensemble_id,
    readable.practice_assignment_id
   FROM private.current_user_readable_practice_assignments() readable(ensemble_id, practice_assignment_id)))));

CREATE POLICY "Phase 6.5G read reusable Practice Sections" ON public.practice_sections FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR (id IN ( SELECT readable.practice_section_id
   FROM private.current_user_readable_shared_practice_sections() readable(practice_section_id)))));

CREATE POLICY "Phase 6.5G update exact-Ensemble Assignment audiences" ON public.practice_assignment_voice_groups FOR UPDATE TO authenticated USING ((ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id)))) WITH CHECK (((ensemble_id IS NOT NULL) AND (ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id)))));

CREATE POLICY "Phase 6.5G update exact-Ensemble Practice Assignments" ON public.practice_assignments FOR UPDATE TO authenticated USING ((ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id)))) WITH CHECK (((ensemble_id IS NOT NULL) AND (ensemble_id IN ( SELECT manageable.ensemble_id
   FROM private.current_user_managed_active_ensembles() manageable(ensemble_id)))));

CREATE POLICY "Read authorized Concert programs" ON public.concert_program_items FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((concert_id IN ( SELECT readable.project_id
   FROM private.current_user_readable_projects() readable(project_id))) AND ((item_type = ANY (ARRAY['break'::text, 'song'::text])) OR (piece_id IN ( SELECT readable.piece_id
   FROM private.current_user_readable_piece_keys() readable(piece_id)))))));

CREATE POLICY "Read authorized Ensemble Piece-file audiences" ON public.ensemble_piece_file_audiences FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((ensemble_id, piece_id, piece_file_id) IN ( SELECT readable.ensemble_id,
    readable.piece_id,
    readable.piece_file_id
   FROM private.current_user_readable_ensemble_piece_files() readable(ensemble_id, piece_id, piece_file_id)))));

CREATE POLICY "Read authorized Ensemble difficult-passage audiences" ON public.ensemble_practice_section_audiences FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((is_active = true) AND ((ensemble_id, ensemble_piece_id, piece_id) IN ( SELECT readable.ensemble_id,
    readable.ensemble_piece_id,
    readable.piece_id
   FROM private.current_user_readable_ensemble_pieces() readable(ensemble_id, ensemble_piece_id, piece_id, member_role, voice_group_id, guest_can_view_sheet_music)
  WHERE (readable.member_role = 'member'::text))) AND ((audience_scope = 'all'::text) OR ((ensemble_id, id) IN ( SELECT link.ensemble_id,
    link.audience_id
   FROM public.ensemble_practice_section_voice_groups link))))));

CREATE POLICY "Read authorized Ensemble repertoire" ON public.ensemble_pieces FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((ensemble_id, piece_id) IN ( SELECT readable.ensemble_id,
    readable.piece_id
   FROM private.current_user_readable_ensemble_pieces() readable(ensemble_id, ensemble_piece_id, piece_id, member_role, voice_group_id, guest_can_view_sheet_music)))));

CREATE POLICY "Read authorized Ensemble voice groups" ON public.voice_groups FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((ensemble_id IS NOT NULL) AND ((ensemble_id, id) IN ( SELECT readable.ensemble_id,
    readable.voice_group_id
   FROM private.current_user_readable_voice_groups() readable(ensemble_id, voice_group_id))))));

CREATE POLICY "Read authorized Project Ensembles" ON public.project_ensembles FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR (project_id IN ( SELECT readable.project_id
   FROM private.current_user_readable_projects() readable(project_id)))));

CREATE POLICY "Read authorized annotation layers" ON public.pdf_annotation_layers FOR SELECT TO authenticated USING ((private.can_read_pdf_annotation_target(piece_file_id, learning_resource_id) AND ((layer_type = 'shared'::text) OR (owner_user_id = ( SELECT auth.uid() AS uid)))));

CREATE POLICY "Read authorized layered PDF annotations" ON public.pdf_annotations FOR SELECT TO authenticated USING (
CASE
    WHEN (layer_id IN ( SELECT layer.id
       FROM public.pdf_annotation_layers layer)) THEN true
    WHEN (user_id = ( SELECT auth.uid() AS uid)) THEN private.can_read_pdf_annotation_layer(layer_id)
    ELSE false
END);

CREATE POLICY "Read authorized playback sets" ON public.playback_sets FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((mode = 'traditional'::text) AND (piece_id IN ( SELECT readable.piece_id
   FROM private.current_user_readable_piece_keys() readable(piece_id)))) OR ((mode = 'mixer_ready'::text) AND (piece_id IN ( SELECT readable.piece_id
   FROM private.current_user_readable_piece_keys() readable(piece_id))) AND (ensemble_id IN ( SELECT participant.ensemble_id
   FROM private.current_user_participant_ensembles() participant(ensemble_id, member_role, voice_group_id, guest_can_view_sheet_music)
  WHERE (participant.member_role = 'member'::text))))));

CREATE POLICY "Read authorized playback tracks" ON public.playback_tracks FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR (id IN ( SELECT readable.playback_track_id
   FROM private.current_user_readable_playback_tracks() readable(playback_track_id)))));

CREATE POLICY "Read own Ensemble Guided Practice settings" ON public.guided_practice_settings FOR SELECT TO authenticated USING ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) OR ( SELECT private.has_ensemble_membership(guided_practice_settings.ensemble_id) AS has_ensemble_membership)));

CREATE POLICY "Read own Ensemble Piece-file Voice Group audience" ON public.ensemble_piece_file_voice_groups FOR SELECT TO authenticated USING ((private.has_org_capability('content_management'::text) OR (private.has_exact_ensemble_access(ensemble_id) AND (voice_group_id = private.current_ensemble_voice_group_id(ensemble_id))) OR (EXISTS ( SELECT 1
   FROM (public.ensemble_piece_file_audiences audience
     JOIN public.piece_files file ON ((true AND (file.piece_id = audience.piece_id) AND (file.id = audience.piece_file_id))))
  WHERE (true AND (audience.ensemble_id = ensemble_piece_file_voice_groups.ensemble_id) AND (audience.id = ensemble_piece_file_voice_groups.audience_id) AND ((file.file_type = 'audio'::text) OR ((file.file_type = 'musicxml'::text) AND file.is_musicxml_playback)))))));

CREATE POLICY "Read own Ensemble assignment retention policy" ON public.practice_assignment_retention_policy FOR SELECT TO authenticated USING ((( SELECT private.has_org_capability('content_management'::text) AS has_org_capability) OR ( SELECT private.has_ensemble_membership(practice_assignment_retention_policy.ensemble_id) AS has_ensemble_membership)));

CREATE POLICY "Read own Ensemble difficult-passage Voice Group audience" ON public.ensemble_practice_section_voice_groups FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM private.current_user_management_access() current_user_management_access(allowed))) OR ((ensemble_id, voice_group_id) IN ( SELECT readable.ensemble_id,
    readable.voice_group_id
   FROM private.current_user_readable_ensemble_pieces() readable(ensemble_id, ensemble_piece_id, piece_id, member_role, voice_group_id, guest_can_view_sheet_music)
  WHERE (readable.member_role = 'member'::text)))));

CREATE POLICY "Update Concert programs" ON public.concert_program_items FOR UPDATE TO authenticated USING (private.has_org_capability('content_management'::text)) WITH CHECK (private.has_org_capability('content_management'::text));

ALTER TABLE public.bulk_member_operation_rows ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.bulk_member_operations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.calendar_retention_policy ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.calendar_subscription_tokens ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.choir ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.choir_invitation_ensemble_assignments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.choir_invitations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.concert_program_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ensemble_memberships ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ensemble_piece_file_audiences ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ensemble_piece_file_voice_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ensemble_pieces ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ensemble_practice_section_audiences ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ensemble_practice_section_voice_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ensembles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.guided_practice_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.learning_resources ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.measure_time_map_entries ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.measure_time_maps ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.musicxml_part_mappings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.musicxml_playback_analyses ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.organization_audit_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.organization_memberships ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pdf_annotation_layers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pdf_annotations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.piece_files ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.piece_reference_recordings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pieces ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.playback_sets ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.playback_tracks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.practice_assignment_retention_policy ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.practice_assignment_voice_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.practice_assignments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.practice_sections ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.project_ensembles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.project_pieces ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.recordings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rehearsal_attendance ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rehearsal_pieces ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rehearsal_practice_sections ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rehearsal_private_notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY rehearsal_private_notes_insert ON public.rehearsal_private_notes FOR INSERT TO authenticated WITH CHECK (((ensemble_id, rehearsal_id) IN ( SELECT manageable.ensemble_id,
    manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY rehearsal_private_notes_select ON public.rehearsal_private_notes FOR SELECT TO authenticated USING (((ensemble_id, rehearsal_id) IN ( SELECT manageable.ensemble_id,
    manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

CREATE POLICY rehearsal_private_notes_update ON public.rehearsal_private_notes FOR UPDATE TO authenticated USING (((ensemble_id, rehearsal_id) IN ( SELECT manageable.ensemble_id,
    manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id)))) WITH CHECK (((ensemble_id, rehearsal_id) IN ( SELECT manageable.ensemble_id,
    manageable.rehearsal_id
   FROM private.current_user_manageable_rehearsals() manageable(rehearsal_id, ensemble_id))));

ALTER TABLE public.rehearsal_voice_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rehearsals ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_activity_summary ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_piece_activity ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_resource_activity ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.voice_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Batch 8 delete managed objects" ON storage.objects FOR DELETE TO authenticated USING (private.can_delete_storage_object(bucket_id, name));

CREATE POLICY "Batch 8 delete organization branding objects" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'organization-branding'::text) AND (name ~ '^organization/00000000-0000-0000-0000-000000000001/[a-z0-9][a-z0-9._-]*$'::text) AND private.has_org_capability('organization_settings_management'::text)));

CREATE POLICY "Batch 8 insert organization branding objects" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'organization-branding'::text) AND (name ~ '^organization/00000000-0000-0000-0000-000000000001/[a-z0-9][a-z0-9._-]*$'::text) AND private.has_org_capability('organization_settings_management'::text)));

CREATE POLICY "Batch 8 insert reserved managed objects" ON storage.objects FOR INSERT TO authenticated WITH CHECK (private.can_insert_storage_object(bucket_id, name));

CREATE POLICY "Batch 8 manage organization branding objects" ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'organization-branding'::text) AND (name ~ '^organization/00000000-0000-0000-0000-000000000001/[a-z0-9][a-z0-9._-]*$'::text) AND private.has_org_capability('organization_settings_management'::text))) WITH CHECK (((bucket_id = 'organization-branding'::text) AND (name ~ '^organization/00000000-0000-0000-0000-000000000001/[a-z0-9][a-z0-9._-]*$'::text) AND private.has_org_capability('organization_settings_management'::text)));

CREATE POLICY "Read authorized exact Storage objects" ON storage.objects FOR SELECT TO authenticated USING ((( SELECT storage.allow_any_operation(ARRAY['object.get_authenticated_info'::text, 'storage.object.delete_many'::text, 'storage.object.get_authenticated'::text, 'storage.object.sign'::text, 'storage.object.sign_many'::text, 'storage.object.upload'::text, 'storage.object.upload_update'::text]) AS allow_any_operation) AND private.can_read_storage_object_candidate(bucket_id, name, metadata, ( SELECT caller.scopes
   FROM private.current_storage_read_scopes() caller(scopes)))));

-- These internal queues have no direct API grants.
ALTER TABLE private.auth_identity_evaluation_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.account_deletion_requests ENABLE ROW LEVEL SECURITY;

-- Grant each API role only its reviewed operations. Service-role access to
-- settings, for example, is limited to the public branding columns.
REVOKE ALL ON FUNCTION private.account_deletion_lock_exists(target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.account_deletion_lock_exists(target_user_id uuid) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.account_deletion_lock_exists_for_relation(target_user_id uuid, target_email_normalized text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.account_deletion_lock_exists_for_relation(target_user_id uuid, target_email_normalized text) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.account_has_chosen_password(target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.account_has_chosen_password(target_user_id uuid) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.activity_resource_exists(target_resource_type text, target_resource_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.admin_management_governance_allows_actor() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.anonymize_organization_member_attendance(target_membership_id uuid, target_user_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.append_auth_identity_audit_event(target_action text, target_id uuid, target_metadata jsonb, target_actor_user_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.append_auth_identity_deletion_health_event(target_metadata jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.append_organization_audit_event(target_actor_user_id uuid, target_actor_membership_id uuid, target_action text, target_type text, target_id uuid, target_metadata jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.append_organization_audit_event(target_actor_user_id uuid, target_actor_membership_id uuid, target_action text, target_type text, target_id uuid, target_metadata jsonb) TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION private.append_organization_audit_event(target_actor_user_id uuid, target_actor_membership_id uuid, target_action text, target_type text, target_id uuid, target_metadata jsonb) TO phase6_5h1_ensemble_management_owner;
REVOKE ALL ON FUNCTION private.assert_organization_accepts_onboarding() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.audit_metadata_has_forbidden_key(target_value jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.audit_metadata_has_forbidden_key(target_value jsonb) TO choirspace_identity_owner;
REVOKE ALL ON FUNCTION private.audit_organization_admin_governance_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.audit_organization_membership_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.audit_organization_settings_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.auth_identity_blocking_dependencies() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.auth_identity_deletion_blocker(target_user_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.auth_identity_deletion_claim_ttl() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.auth_identity_deletion_claim_ttl() TO postgres;
REVOKE ALL ON FUNCTION private.auth_identity_deletion_grace_period() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.auth_identity_deletion_grace_period() TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION private.auth_identity_deletion_grace_period() TO postgres;
REVOKE ALL ON FUNCTION private.auth_identity_deletion_max_attempts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.auth_identity_deletion_max_attempts() TO postgres;
REVOKE ALL ON FUNCTION private.auth_identity_deletion_queue_health() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.auth_identity_directory_fact(target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.auth_identity_directory_fact(target_user_id uuid) TO choirspace_identity_owner;
REVOKE ALL ON FUNCTION private.auth_identity_reconciliation_candidates(identity_cutoff timestamp with time zone, scan_limit integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.auth_identity_reconciliation_candidates(identity_cutoff timestamp with time zone, scan_limit integer) TO choirspace_identity_owner;
REVOKE ALL ON FUNCTION private.bind_pdf_annotation_layer() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.can_delete_storage_object(target_bucket_id text, target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_delete_storage_object(target_bucket_id text, target_object_name text) TO authenticated;
REVOKE ALL ON FUNCTION private.can_edit_shared_annotations(file_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_edit_shared_annotations(file_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_edit_shared_annotations(target_piece_file_id uuid, target_learning_resource_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_edit_shared_annotations(target_piece_file_id uuid, target_learning_resource_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_guest_view_sheet_music() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_guest_view_sheet_music() TO authenticated;
REVOKE ALL ON FUNCTION private.can_insert_storage_object(target_bucket_id text, target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_insert_storage_object(target_bucket_id text, target_object_name text) TO authenticated;
REVOKE ALL ON FUNCTION private.can_manage_active_rehearsal_ensemble(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_manage_active_rehearsal_ensemble(target_ensemble_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_manage_choir_file_storage_object(target_bucket_id text, target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_manage_choir_file_storage_object(target_bucket_id text, target_object_name text) TO authenticated;
REVOKE ALL ON FUNCTION private.can_manage_practice_ensemble(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_manage_practice_ensemble(target_ensemble_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_manage_rehearsal(target_rehearsal_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_manage_rehearsal(target_rehearsal_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_manage_rehearsal(target_rehearsal_id uuid) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.can_read_choir_file_storage_object(target_bucket_id text, target_object_name text, target_metadata jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_choir_file_storage_object(target_bucket_id text, target_object_name text, target_metadata jsonb) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_ensemble_piece_file(target_ensemble_id uuid, target_piece_id uuid, target_piece_file_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_ensemble_piece_file(target_ensemble_id uuid, target_piece_id uuid, target_piece_file_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_ensemble_practice_section(target_ensemble_id uuid, target_piece_id uuid, target_practice_section_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_ensemble_practice_section(target_ensemble_id uuid, target_piece_id uuid, target_practice_section_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_learning_resource_pdf(resource_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_learning_resource_pdf(resource_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_managed_storage_object(target_bucket_id text, target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_managed_storage_object(target_bucket_id text, target_object_name text) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_mixer_playback_set(target_piece_id uuid, target_ensemble_id uuid, target_playback_set_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_mixer_playback_set(target_piece_id uuid, target_ensemble_id uuid, target_playback_set_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_pdf_annotation_file(file_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_pdf_annotation_file(file_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_pdf_annotation_layer(target_layer_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_pdf_annotation_layer(target_layer_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_pdf_annotation_target(target_piece_file_id uuid, target_learning_resource_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_pdf_annotation_target(target_piece_file_id uuid, target_learning_resource_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_pending_storage_object(target_bucket_id text, target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_pending_storage_object(target_bucket_id text, target_object_name text) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_piece(target_piece_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_piece(target_piece_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_piece_file(target_piece_id uuid, target_piece_file_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_piece_file(target_piece_id uuid, target_piece_file_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_read_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) TO phase3_activity_owner;
REVOKE ALL ON FUNCTION private.can_read_project(target_project_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_project(target_project_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_rehearsal(target_rehearsal_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_rehearsal(target_rehearsal_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_rehearsal_practice_section(target_rehearsal_id uuid, target_practice_section_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_rehearsal_practice_section(target_rehearsal_id uuid, target_practice_section_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_shared_practice_section(target_section_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_shared_practice_section(target_section_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_read_storage_object_candidate(target_bucket_id text, target_object_name text, target_metadata jsonb, caller_scopes jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_storage_object_candidate(target_bucket_id text, target_object_name text, target_metadata jsonb, caller_scopes jsonb) TO authenticated;
REVOKE ALL ON FUNCTION private.can_update_storage_object(target_bucket_id text, target_object_name text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.can_upsert_rehearsal_attendance_target(target_rehearsal_id uuid, target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_upsert_rehearsal_attendance_target(target_rehearsal_id uuid, target_user_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_write_pdf_annotation_layer(target_layer_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_write_pdf_annotation_layer(target_layer_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.claim_auth_identity_deletion_batch(batch_limit integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.claim_storage_object_binding() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.classify_private_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.classify_private_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION private.classify_private_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) TO postgres;
REVOKE ALL ON FUNCTION private.cleanup_assignment_practice_range() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.cleanup_expired_practice_assignments() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.cleanup_user_resource_activity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.cleanup_user_resource_activity() TO postgres;
REVOKE ALL ON FUNCTION private.complete_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.complete_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.complete_setup_after_password_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.control_plane_actor(target_capability text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.create_storage_reservation(target_bucket_id text, target_object_name text, target_resource_kind text, target_reserved_size_bytes bigint, target_actor_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.current_active_membership() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.current_auth_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_auth_user_id() TO phase3_authorization_owner;
GRANT EXECUTE ON FUNCTION private.current_auth_user_id() TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION private.current_auth_user_id() TO phase3_activity_owner;
GRANT EXECUTE ON FUNCTION private.current_auth_user_id() TO phase3_storage_owner;
GRANT EXECUTE ON FUNCTION private.current_auth_user_id() TO choirspace_identity_owner;
GRANT EXECUTE ON FUNCTION private.current_auth_user_id() TO phase6_5h1_ensemble_management_owner;
REVOKE ALL ON FUNCTION private.current_ensemble_voice_group_id(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_ensemble_voice_group_id(target_ensemble_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.current_membership_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_membership_id() TO authenticated;
REVOKE ALL ON FUNCTION private.current_storage_read_scopes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_storage_read_scopes() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_authorized_pdf_piece_files() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_authorized_pdf_piece_files() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_content_access() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_content_access() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_manageable_rehearsal_attendance_targets() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_manageable_rehearsal_attendance_targets() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_manageable_rehearsals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_manageable_rehearsals() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_managed_active_ensembles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_managed_active_ensembles() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_managed_active_practice_sections() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_managed_active_practice_sections() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_management_access() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_management_access() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_participant_ensembles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_participant_ensembles() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_ensemble_piece_files() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_ensemble_piece_files() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_ensemble_pieces() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_ensemble_pieces() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_piece_file_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_piece_file_keys() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_piece_files() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_piece_files() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_piece_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_piece_keys() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_pieces() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_pieces() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_playback_tracks() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_playback_tracks() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_practice_assignments() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_practice_assignments() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_projects() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_projects() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_rehearsal_piece_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_rehearsal_piece_keys() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_rehearsal_practice_sections() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_rehearsal_practice_sections() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_rehearsals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_rehearsals() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_shared_practice_sections() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_shared_practice_sections() TO authenticated;
REVOKE ALL ON FUNCTION private.current_user_readable_voice_groups() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_readable_voice_groups() TO authenticated;
REVOKE ALL ON FUNCTION private.delete_organization_member_activity(target_user_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.delete_profile_projection(target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.delete_profile_projection(target_user_id uuid) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.enforce_active_organization_owner() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.enqueue_auth_identity_evaluation(target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.enqueue_auth_identity_evaluation(target_user_id uuid) TO choirspace_identity_owner;
REVOKE ALL ON FUNCTION private.enqueue_auth_identity_evaluation_if_absent(target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.enqueue_auth_identity_evaluation_if_absent(target_user_id uuid) TO choirspace_identity_owner;
REVOKE ALL ON FUNCTION private.enqueue_orphaned_auth_identity(target_user_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.ensemble_exists(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.ensemble_exists(target_ensemble_id uuid) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.ensemble_is_active(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.ensemble_is_active(target_ensemble_id uuid) TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION private.ensemble_is_active(target_ensemble_id uuid) TO postgres;
REVOKE ALL ON FUNCTION private.ensure_active_voice_group_reference() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.expire_guest_memberships() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.expire_guest_memberships() TO postgres;
REVOKE ALL ON FUNCTION private.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION private.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.guard_delegated_admin_invitation_management() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_delegated_admin_membership_management() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_ensemble_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_ensemble_membership_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_ensemble_piece_file_audience_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_ensemble_piece_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_membership_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_organization_admin_governance_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_organization_settings_compatibility() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_practice_assignment_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_rehearsal_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.has_active_membership() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_active_membership() TO authenticated;
REVOKE ALL ON FUNCTION private.has_ensemble_membership(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_ensemble_membership(target_ensemble_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_ensemble_membership(target_ensemble_id uuid) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.has_exact_ensemble_access(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_exact_ensemble_access(target_ensemble_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.has_finalized_storage_binding(target_bucket_id text, target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_finalized_storage_binding(target_bucket_id text, target_object_name text) TO authenticated;
REVOKE ALL ON FUNCTION private.has_org_capability(capability text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_org_capability(capability text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_org_capability(capability text) TO phase3_storage_owner;
GRANT EXECUTE ON FUNCTION private.has_org_capability(capability text) TO phase6_settings_owner;
GRANT EXECUTE ON FUNCTION private.has_org_capability(capability text) TO phase6_5h1_ensemble_management_owner;
REVOKE ALL ON FUNCTION private.has_org_role(allowed_roles text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_org_role(allowed_roles text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_org_role(allowed_roles text[]) TO phase3_activity_owner;
REVOKE ALL ON FUNCTION private.invalidate_musicxml_file_revision() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_active_guest() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_active_guest() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_active_guest() TO phase3_storage_owner;
REVOKE ALL ON FUNCTION private.is_expected_storage_binding_trigger(target_table_schema text, target_table_name text, target_column_name text, target_bucket_id text, target_resource_kind text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_piece_in_published_project(target_piece_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_piece_in_published_project(target_piece_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.is_safe_storage_object_name(target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_safe_storage_object_name(target_object_name text) TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION private.is_safe_storage_object_name(target_object_name text) TO postgres;
REVOKE ALL ON FUNCTION private.is_valid_new_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_valid_new_storage_object_name(target_bucket_id text, target_object_name text, target_resource_kind text) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.is_valid_pdf_annotation_geometry(candidate jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_valid_pdf_annotation_geometry(candidate jsonb) TO authenticated;
REVOKE ALL ON FUNCTION private.is_valid_pdf_annotation_style(annotation_kind text, candidate jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_valid_pdf_annotation_style(annotation_kind text, candidate jsonb) TO authenticated;
REVOKE ALL ON FUNCTION private.is_voice_audience_member(target_audience_scope text, target_kind text, target_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_voice_audience_member(target_audience_scope text, target_kind text, target_id uuid) TO phase3_activity_owner;
GRANT EXECUTE ON FUNCTION private.is_voice_audience_member(target_audience_scope text, target_kind text, target_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.lock_account_invitations() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.lock_member_invitation_for_invitation(target_invitation_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.lock_member_invitations() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.mark_password_setup_completed() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.membership_allows_access(target_status text, target_role text, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_account_setup_status text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.membership_allows_access(target_status text, target_role text, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_account_setup_status text) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.membership_guest_access_is_current(target_role text, target_guest_access_expires_at timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.membership_guest_access_is_current(target_role text, target_guest_access_expires_at timestamp with time zone) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.membership_represents_admin_authority(target_user_id uuid, target_email_normalized text, target_role text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.membership_setup_allows_access(target_onboarding_method text, target_account_setup_status text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.membership_setup_allows_access(target_onboarding_method text, target_account_setup_status text) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.musicxml_diagnostics_within_budget(items text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.musicxml_diagnostics_within_budget(items text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION private.musicxml_diagnostics_within_budget(items text[]) TO service_role;
REVOKE ALL ON FUNCTION private.musicxml_parts_within_budget(parts jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.musicxml_parts_within_budget(parts jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION private.musicxml_parts_within_budget(parts jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.normalize_ensemble_metadata() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.organization_is_active() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.organization_is_active() TO authenticated;
GRANT EXECUTE ON FUNCTION private.organization_is_active() TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.prevent_managed_storage_object_move() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.protected_historical_auth_dependencies() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.protected_historical_auth_dependencies() TO postgres;
GRANT EXECUTE ON FUNCTION private.protected_historical_auth_dependencies() TO choirspace_identity_owner;
REVOKE ALL ON FUNCTION private.reconcile_orphaned_auth_identities() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.reconcile_orphaned_auth_identities() TO postgres;
REVOKE ALL ON FUNCTION private.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.record_meaningful_activity(target_activity_type text, target_resource_type text, target_resource_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.record_meaningful_activity(target_activity_type text, target_resource_type text, target_resource_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.record_self_account_deletion_request(target_user_id uuid, target_metadata jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.record_self_account_deletion_request(target_user_id uuid, target_metadata jsonb) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.redact_cancelled_invitation_pii(retention_window interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.redact_cancelled_invitation_pii(retention_window interval) TO postgres;
REVOKE ALL ON FUNCTION private.redact_subject_organization_invitation_pii(target_user_id uuid, target_emails text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.refresh_rehearsal_practice_section_audience(target_practice_section_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.reject_deletion_pending_auth_email_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.reject_deletion_pending_identity_relation() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.reject_membership_delete_with_live_attendance() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.reject_organization_audit_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.reject_rehearsal_attendance_identity_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.replace_organization_member_ensemble_assignments(target_membership_id uuid, target_role text, target_assignments jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.require_password_for_onboarded_membership() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.resolve_onboarding_ensemble_assignments(target_role text, target_assignments jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.seed_ensemble_piece_file_audiences() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.seed_ensemble_practice_section_audiences() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.self_account_deletion_email(target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.self_account_deletion_email(target_user_id uuid) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.serialize_auth_email_relationship_scope_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.serialize_member_invitation_scope_increase() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.storage_binding_identity_is_consistent(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.storage_binding_identity_is_consistent(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) TO postgres;
REVOKE ALL ON FUNCTION private.storage_binding_reference_count(target_bucket_id text, target_object_name text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.storage_binding_reference_exists(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.storage_binding_resource_exists(target_resource_kind text, target_resource_id uuid) FROM PUBLIC;
GRANT SELECT,DELETE ON TABLE private.storage_historical_migrations TO postgres;
REVOKE ALL ON FUNCTION private.storage_historical_migration_switch_reference(migration private.storage_historical_migrations, expected_object_name text, replacement_object_name text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.storage_janitor_assert_parameters(target_batch_size integer, target_cleanup_delay interval, target_reservation_grace interval, target_unbound_minimum_age interval, target_reobservation_interval interval) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.storage_janitor_current_references() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.storage_janitor_current_references() TO service_role;
REVOKE ALL ON FUNCTION private.storage_object_parent_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.storage_object_parent_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION private.storage_object_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.storage_object_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) TO phase3_control_plane_owner;
GRANT EXECUTE ON FUNCTION private.storage_object_resource_id(target_bucket_id text, target_object_name text, target_resource_kind text) TO postgres;
REVOKE ALL ON FUNCTION private.storage_object_size_bytes(target_bucket_id text, target_object_name text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sync_membership_to_profile() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sync_organization_to_settings() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sync_practice_section_audience_metadata() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sync_rehearsal_practice_section_audience() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.transition_removed_storage_object_binding() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.validate_ensemble_piece_file_audience() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.validate_ensemble_practice_section_audience() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.validate_practice_assignment_audience() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.validate_practice_assignment_relationships() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.validate_rehearsal_audience() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.validate_rehearsal_piece_usage() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_member_invitation(target_invitation_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_member_invitation(target_invitation_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.add_member_initial_ensemble(target_membership_id uuid, target_ensemble_id uuid, target_voice_group_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_member_initial_ensemble(target_membership_id uuid, target_ensemble_id uuid, target_voice_group_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.apply_ensemble_onboarding_membership_state(target_invitation_id uuid, target_auth_user_id uuid, target_transition text, target_display_name text, target_account_setup_status text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_ensemble_onboarding_membership_state(target_invitation_id uuid, target_auth_user_id uuid, target_transition text, target_display_name text, target_account_setup_status text) TO authenticated;
REVOKE ALL ON FUNCTION public.approve_member_with_ensemble_assignments(target_membership_id uuid, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone, target_display_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_member_with_ensemble_assignments(target_membership_id uuid, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone, target_display_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.archive_ensemble(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.archive_ensemble(target_ensemble_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.archive_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.archive_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.assign_organization_membership_to_ensemble(target_ensemble_id uuid, target_organization_membership_id uuid, target_voice_group_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_organization_membership_to_ensemble(target_ensemble_id uuid, target_organization_membership_id uuid, target_voice_group_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.associate_piece_with_ensemble(target_ensemble_id uuid, target_piece_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.associate_piece_with_ensemble(target_ensemble_id uuid, target_piece_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.authorize_private_storage_read(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.authorize_private_storage_read(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.begin_storage_object_cleanup(target_bucket_id text, target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.begin_storage_object_cleanup(target_bucket_id text, target_object_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.begin_storage_object_upload_cleanup(target_bucket_id text, target_object_name text, target_reservation_token uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.begin_storage_object_upload_cleanup(target_bucket_id text, target_object_name text, target_reservation_token uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.cancel_member_invitation(target_invitation_id uuid, target_failed_record boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_member_invitation(target_invitation_id uuid, target_failed_record boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.claim_auth_identity_deletion_batch(batch_limit integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_auth_identity_deletion_batch(batch_limit integer) TO service_role;
REVOKE ALL ON FUNCTION public.complete_account_setup_state(target_membership_id uuid, target_display_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_account_setup_state(target_membership_id uuid, target_display_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.complete_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_practice_assignment(target_ensemble_id uuid, target_assignment_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.complete_recovered_account_setup_state() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_recovered_account_setup_state() TO authenticated;
REVOKE ALL ON FUNCTION public.create_ensemble(target_ensemble_id uuid, target_name text, target_short_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_ensemble(target_ensemble_id uuid, target_name text, target_short_name text) TO authenticated;
GRANT SELECT ON TABLE public.choir_invitations TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.choir_invitations TO service_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.choir_invitations TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.choir_invitations TO choirspace_identity_owner;
REVOKE ALL ON FUNCTION public.create_ensemble_aware_organization_invitation(target_invitation_id uuid, target_email_normalized text, target_display_name text, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_expires_at timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_ensemble_aware_organization_invitation(target_invitation_id uuid, target_email_normalized text, target_display_name text, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone, target_onboarding_method text, target_expires_at timestamp with time zone) TO authenticated;
REVOKE ALL ON FUNCTION public.create_ensemble_voice_group(target_ensemble_id uuid, target_name text, target_short_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_ensemble_voice_group(target_ensemble_id uuid, target_name text, target_short_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.create_piece_with_ensembles(target_title text, target_slug text, target_composer text, target_arranger text, target_category text, target_status text, target_practice_note text, target_is_visible boolean, target_project_ids uuid[], target_ensemble_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_piece_with_ensembles(target_title text, target_slug text, target_composer text, target_arranger text, target_category text, target_status text, target_practice_note text, target_is_visible boolean, target_project_ids uuid[], target_ensemble_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.create_rehearsal_batch_with_audience(target_ensemble_id uuid, target_starts_at timestamp with time zone[], target_ends_at timestamp with time zone[], target_type text, target_location text, target_planned_notes text, target_audience_scope text, target_voice_group_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_rehearsal_batch_with_audience(target_ensemble_id uuid, target_starts_at timestamp with time zone[], target_ends_at timestamp with time zone[], target_type text, target_location text, target_planned_notes text, target_audience_scope text, target_voice_group_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.current_account_deletion_state() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_account_deletion_state() TO authenticated;
REVOKE ALL ON FUNCTION public.current_user_has_password() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_has_password() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_has_password() TO phase3_control_plane_owner;
REVOKE ALL ON FUNCTION public.delete_calendar_retention_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_calendar_retention_items() TO authenticated;
REVOKE ALL ON FUNCTION public.delete_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.enqueue_orphaned_auth_identity(target_user_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enqueue_orphaned_auth_identity(target_user_id uuid) TO service_role;
REVOKE ALL ON FUNCTION public.ensure_ensemble_onboarding_membership(target_invitation_id uuid, target_auth_user_id uuid, target_email_normalized text, target_display_name text, target_onboarding_method text, target_allow_existing boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_ensemble_onboarding_membership(target_invitation_id uuid, target_auth_user_id uuid, target_email_normalized text, target_display_name text, target_onboarding_method text, target_allow_existing boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.expire_storage_object_upload(target_bucket_id text, target_object_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_storage_object_upload(target_bucket_id text, target_object_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.finalize_storage_object_upload(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid, target_reservation_token uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.finalize_storage_object_upload(target_bucket_id text, target_object_name text, target_resource_kind text, target_resource_id uuid, target_reservation_token uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.get_admin_engagement_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_engagement_overview() TO authenticated;
REVOKE ALL ON FUNCTION public.get_auth_identity_deletion_dry_run_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_auth_identity_deletion_dry_run_summary() TO service_role;
REVOKE ALL ON FUNCTION public.get_authorized_piece_file_sizes(target_piece_file_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_authorized_piece_file_sizes(target_piece_file_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.get_calendar_subscription_token(target_membership_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_calendar_subscription_token(target_membership_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_visible_ensemble_voice_group_members(target_ensemble_id uuid, target_voice_group_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.import_bulk_playback_set(target_piece_id uuid, target_ensemble_id uuid, target_mode text, target_name text, target_idempotency_key uuid, target_tracks jsonb, target_existing_measure_map_id uuid, target_measure_map jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.import_bulk_playback_set(target_piece_id uuid, target_ensemble_id uuid, target_mode text, target_name text, target_idempotency_key uuid, target_tracks jsonb, target_existing_measure_map_id uuid, target_measure_map jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.import_measure_time_maps(target_piece_id uuid, target_audio_file_ids uuid[], target_playback_order_string text, target_entries jsonb, target_loop_end_trim_ms integer, target_reference_bpm numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.import_measure_time_maps(target_piece_id uuid, target_audio_file_ids uuid[], target_playback_order_string text, target_entries jsonb, target_loop_end_trim_ms integer, target_reference_bpm numeric) TO authenticated;
REVOKE ALL ON FUNCTION public.prepare_storage_historical_migration(target_run_id uuid, target_source_entry_id text, target_batch_id text, target_source_bucket_id text, target_source_object_name text, target_target_bucket_id text, target_target_object_name text, target_resource_kind text, target_resource_id uuid, target_parent_resource_id uuid, target_expected_size_bytes bigint, target_source_checksum_sha256 text, target_target_checksum_sha256 text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.prepare_storage_historical_migration(target_run_id uuid, target_source_entry_id text, target_batch_id text, target_source_bucket_id text, target_source_object_name text, target_target_bucket_id text, target_target_object_name text, target_resource_kind text, target_resource_id uuid, target_parent_resource_id uuid, target_expected_size_bytes bigint, target_source_checksum_sha256 text, target_target_checksum_sha256 text) TO service_role;
REVOKE ALL ON FUNCTION public.reactivate_ensemble(target_ensemble_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reactivate_ensemble(target_ensemble_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.reactivate_member_with_ensemble_assignments(target_membership_id uuid, target_ensemble_assignments jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reactivate_member_with_ensemble_assignments(target_membership_id uuid, target_ensemble_assignments jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.read_calendar_subscription_feed(target_token_hash text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_calendar_subscription_feed(target_token_hash text) TO service_role;
REVOKE ALL ON FUNCTION public.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_auth_identity_deletion_result(target_user_id uuid, target_claim_token uuid, target_outcome text, target_reason_code text) TO service_role;
REVOKE ALL ON FUNCTION public.record_meaningful_activity(target_activity_type text, target_resource_type text, target_resource_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_meaningful_activity(target_activity_type text, target_resource_type text, target_resource_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.release_storage_object_upload(target_bucket_id text, target_object_name text, target_reservation_token uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_storage_object_upload(target_bucket_id text, target_object_name text, target_reservation_token uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.remove_organization_member(target_membership_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_organization_member(target_membership_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.remove_organization_membership_from_ensemble(target_ensemble_id uuid, target_organization_membership_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_organization_membership_from_ensemble(target_ensemble_id uuid, target_organization_membership_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.reorder_ensemble_pieces(target_ensemble_id uuid, ordered_piece_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reorder_ensemble_pieces(target_ensemble_id uuid, ordered_piece_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.reorder_ensemble_voice_groups(target_ensemble_id uuid, ordered_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reorder_ensemble_voice_groups(target_ensemble_id uuid, ordered_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.reorder_ensembles(target_status text, target_ensemble_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reorder_ensembles(target_status text, target_ensemble_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.reorder_learning_resources(target_category text, ordered_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reorder_learning_resources(target_category text, ordered_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.reorder_piece_files(target_piece_id uuid, target_file_type text, ordered_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reorder_piece_files(target_piece_id uuid, target_file_type text, ordered_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.reorder_piece_reference_recordings(target_piece_id uuid, ordered_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reorder_piece_reference_recordings(target_piece_id uuid, ordered_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.replace_concert_program(target_concert_id uuid, target_items jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.replace_concert_program(target_concert_id uuid, target_items jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.request_account_deletion() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_account_deletion() TO authenticated;
REVOKE ALL ON FUNCTION public.reserve_concert_recording_storage_upload(target_project_id uuid, target_recording_id uuid, target_object_name text, target_reserved_size_bytes bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_concert_recording_storage_upload(target_project_id uuid, target_recording_id uuid, target_object_name text, target_reserved_size_bytes bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.reserve_learning_resource_storage_upload(target_learning_resource_id uuid, target_resource_kind text, target_object_name text, target_reserved_size_bytes bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_learning_resource_storage_upload(target_learning_resource_id uuid, target_resource_kind text, target_object_name text, target_reserved_size_bytes bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.reserve_storage_object_upload(target_bucket_id text, target_object_name text, target_resource_kind text, target_reserved_size_bytes bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_storage_object_upload(target_bucket_id text, target_object_name text, target_resource_kind text, target_reserved_size_bytes bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.retire_storage_object_binding(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.retire_storage_object_binding(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revalidate_auth_identity_deletion_claim(target_user_id uuid, target_claim_token uuid) TO service_role;
REVOKE ALL ON FUNCTION public.revoke_calendar_subscription_token(target_membership_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_calendar_subscription_token(target_membership_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rollback_bulk_playback_set(target_playback_set_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rollback_bulk_playback_set(target_playback_set_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rollback_storage_historical_migration(target_source_entry_id text, target_source_checksum_sha256 text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rollback_storage_historical_migration(target_source_entry_id text, target_source_checksum_sha256 text) TO service_role;
REVOKE ALL ON FUNCTION public.run_calendar_retention_cleanup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.run_calendar_retention_cleanup() TO authenticated;
REVOKE ALL ON FUNCTION public.save_calendar_retention_policy(target_archive_before date, target_member_hide_before date, target_admin_delete_before date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_calendar_retention_policy(target_archive_before date, target_member_hide_before date, target_admin_delete_before date) TO authenticated;
REVOKE ALL ON FUNCTION public.save_calendar_subscription_token(target_membership_id uuid, target_user_id uuid, new_token_hash text, new_token_ciphertext text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_calendar_subscription_token(target_membership_id uuid, target_user_id uuid, new_token_hash text, new_token_ciphertext text) TO service_role;
REVOKE ALL ON FUNCTION public.save_musicxml_part_mappings(target_piece_file_id uuid, target_source_revision text, target_mappings jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_musicxml_part_mappings(target_piece_file_id uuid, target_source_revision text, target_mappings jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.save_practice_assignment_with_audience(target_ensemble_id uuid, target_id uuid, target_title text, target_description text, target_due_at timestamp with time zone, target_piece_id uuid, target_rehearsal_id uuid, target_is_active boolean, target_audience_scope text, target_voice_group_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_practice_assignment_with_audience(target_ensemble_id uuid, target_id uuid, target_title text, target_description text, target_due_at timestamp with time zone, target_piece_id uuid, target_rehearsal_id uuid, target_is_active boolean, target_audience_scope text, target_voice_group_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.save_practice_assignment_with_loop(target_ensemble_id uuid, target_id uuid, target_title text, target_description text, target_due_at timestamp with time zone, target_piece_id uuid, target_rehearsal_id uuid, target_is_active boolean, target_audience_scope text, target_voice_group_ids uuid[], target_practice_section_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_practice_assignment_with_loop(target_ensemble_id uuid, target_id uuid, target_title text, target_description text, target_due_at timestamp with time zone, target_piece_id uuid, target_rehearsal_id uuid, target_is_active boolean, target_audience_scope text, target_voice_group_ids uuid[], target_practice_section_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.save_practice_task(target_ensemble_id uuid, target_task jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_practice_task(target_ensemble_id uuid, target_task jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.save_rehearsal_with_audience(target_ensemble_id uuid, target_id uuid, target_starts_at timestamp with time zone, target_ends_at timestamp with time zone, target_type text, target_location text, target_planned_notes text, target_is_cancelled boolean, target_audience_scope text, target_voice_group_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_rehearsal_with_audience(target_ensemble_id uuid, target_id uuid, target_starts_at timestamp with time zone, target_ends_at timestamp with time zone, target_type text, target_location text, target_planned_notes text, target_is_cancelled boolean, target_audience_scope text, target_voice_group_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.save_rehearsal_wrap_up(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_rehearsal_wrap_up(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.save_rehearsal_wrap_up_details(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb, target_notes jsonb, target_attendance jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_rehearsal_wrap_up_details(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb, target_notes jsonb, target_attendance jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.set_ensemble_membership_voice_group(target_ensemble_id uuid, target_organization_membership_id uuid, target_voice_group_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_ensemble_membership_voice_group(target_ensemble_id uuid, target_organization_membership_id uuid, target_voice_group_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.set_ensemble_piece_file_audience(target_ensemble_id uuid, target_piece_id uuid, target_piece_file_id uuid, target_audience_scope text, target_voice_group_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_ensemble_piece_file_audience(target_ensemble_id uuid, target_piece_id uuid, target_piece_file_id uuid, target_audience_scope text, target_voice_group_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.set_ensemble_practice_section_audiences(target_piece_id uuid, target_practice_section_id uuid, target_audiences jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_ensemble_practice_section_audiences(target_piece_id uuid, target_practice_section_id uuid, target_audiences jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.set_ensemble_voice_group_active(target_ensemble_id uuid, target_voice_group_id uuid, target_is_active boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_ensemble_voice_group_active(target_ensemble_id uuid, target_voice_group_id uuid, target_is_active boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.set_member_role(target_membership_id uuid, target_role text, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_member_role(target_membership_id uuid, target_role text, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone) TO authenticated;
REVOKE ALL ON FUNCTION public.set_profile_email_normalized() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_project_ensembles(target_project_id uuid, target_ensemble_ids uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_project_ensembles(target_project_id uuid, target_ensemble_ids uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.start_bulk_member_operation(target_id uuid, target_actor_membership_id uuid, target_rows jsonb, target_results jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_bulk_member_operation(target_id uuid, target_actor_membership_id uuid, target_rows jsonb, target_results jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.storage_janitor_complete_candidate(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_result text, target_bytes_reclaimed bigint, target_now timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_janitor_complete_candidate(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_result text, target_bytes_reclaimed bigint, target_now timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.storage_janitor_current_references() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_janitor_current_references() TO service_role;
REVOKE ALL ON FUNCTION public.storage_janitor_discover_ledger_candidates(target_batch_size integer, target_now timestamp with time zone, target_cleanup_delay interval, target_reservation_grace interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_janitor_discover_ledger_candidates(target_batch_size integer, target_now timestamp with time zone, target_cleanup_delay interval, target_reservation_grace interval) TO service_role;
REVOKE ALL ON FUNCTION public.storage_janitor_discover_unbound_candidates(target_batch_size integer, target_now timestamp with time zone, target_unbound_minimum_age interval, target_reobservation_interval interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_janitor_discover_unbound_candidates(target_batch_size integer, target_now timestamp with time zone, target_unbound_minimum_age interval, target_reobservation_interval interval) TO service_role;
REVOKE ALL ON FUNCTION public.storage_janitor_observe_unbound_candidate(target_bucket_id text, target_object_name text, target_storage_object_id uuid, target_storage_object_created_at timestamp with time zone, target_storage_object_updated_at timestamp with time zone, target_object_size_bytes bigint, target_now timestamp with time zone, target_reobservation_interval interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_janitor_observe_unbound_candidate(target_bucket_id text, target_object_name text, target_storage_object_id uuid, target_storage_object_created_at timestamp with time zone, target_storage_object_updated_at timestamp with time zone, target_object_size_bytes bigint, target_now timestamp with time zone, target_reobservation_interval interval) TO service_role;
REVOKE ALL ON FUNCTION public.storage_janitor_record_delete_failure(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_detail text, target_now timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_janitor_record_delete_failure(target_bucket_id text, target_object_name text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_detail text, target_now timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.storage_janitor_revalidate_candidate(target_bucket_id text, target_object_name text, target_lifecycle_class text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_storage_object_updated_at timestamp with time zone, target_now timestamp with time zone, target_cleanup_delay interval, target_reservation_grace interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_janitor_revalidate_candidate(target_bucket_id text, target_object_name text, target_lifecycle_class text, target_cleanup_token uuid, target_cleanup_generation bigint, target_storage_object_id uuid, target_storage_object_updated_at timestamp with time zone, target_now timestamp with time zone, target_cleanup_delay interval, target_reservation_grace interval) TO service_role;
REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.transfer_organization_ownership(target_membership_id uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_organization_ownership(target_membership_id uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.transition_storage_historical_migration(target_source_entry_id text, target_checksum_sha256 text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_storage_historical_migration(target_source_entry_id text, target_checksum_sha256 text) TO service_role;
REVOKE ALL ON FUNCTION public.update_ensemble_metadata(target_ensemble_id uuid, target_name text, target_short_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_ensemble_metadata(target_ensemble_id uuid, target_name text, target_short_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.update_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid, target_name text, target_short_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_ensemble_voice_group(target_ensemble_id uuid, target_voice_group_id uuid, target_name text, target_short_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.update_member_ensemble_participation(target_membership_id uuid, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_member_ensemble_participation(target_membership_id uuid, target_role text, target_ensemble_assignments jsonb, target_guest_can_view_sheet_music boolean, target_guest_access_expires_at timestamp with time zone) TO authenticated;
REVOKE ALL ON FUNCTION public.update_member_status(target_membership_id uuid, target_transition text, target_reason text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_member_status(target_membership_id uuid, target_transition text, target_reason text) TO authenticated;
REVOKE ALL ON FUNCTION public.update_organization_admin_governance(target_admins_can_manage_admins boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_organization_admin_governance(target_admins_can_manage_admins boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.update_organization_metadata(target_organization_name text, target_organization_short_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_organization_metadata(target_organization_name text, target_organization_short_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.update_profile_display_name(target_membership_id uuid, target_display_name text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_profile_display_name(target_membership_id uuid, target_display_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.verify_storage_historical_migration_read(target_source_entry_id text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_storage_historical_migration_read(target_source_entry_id text) TO service_role;
GRANT SELECT,DELETE,UPDATE ON TABLE private.auth_identity_evaluation_queue TO choirspace_identity_owner;
GRANT SELECT,INSERT ON TABLE private.identity_audit_events TO choirspace_identity_owner;
GRANT SELECT,DELETE ON TABLE private.storage_janitor_events TO postgres;
GRANT SELECT,INSERT,DELETE ON TABLE private.storage_object_bindings TO postgres;
GRANT SELECT(bucket_id) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(object_name) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(resource_kind) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(resource_id) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(reserved_by) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(state) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(cleanup_generation) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(cleanup_requested_at) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(cleanup_authorized_by) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(cleanup_authorized_generation) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(cleanup_authorized_at) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT(cleanup_authorization_expires_at) ON TABLE private.storage_object_bindings TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.bulk_member_operation_rows TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.bulk_member_operations TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.calendar_events TO authenticated;
GRANT SELECT,DELETE,UPDATE ON TABLE public.calendar_events TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.calendar_retention_policy TO authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.calendar_retention_policy TO phase3_control_plane_owner;
GRANT SELECT,INSERT,UPDATE ON TABLE public.calendar_subscription_tokens TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.choir TO authenticated;
GRANT SELECT ON TABLE public.choir TO service_role;
GRANT SELECT,UPDATE ON TABLE public.choir TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.choir TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.choir TO phase3_storage_owner;
GRANT SELECT ON TABLE public.choir TO phase6_settings_owner;
GRANT SELECT,UPDATE ON TABLE public.choir TO phase6_5h1_ensemble_management_owner;
GRANT UPDATE(name) ON TABLE public.choir TO phase6_settings_owner;
GRANT SELECT ON TABLE public.choir_invitation_ensemble_assignments TO authenticated;
GRANT SELECT ON TABLE public.choir_invitation_ensemble_assignments TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.choir_invitation_ensemble_assignments TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.concert_program_items TO authenticated;
GRANT SELECT ON TABLE public.ensemble_memberships TO authenticated;
GRANT SELECT ON TABLE public.ensemble_memberships TO service_role;
GRANT SELECT ON TABLE public.ensemble_memberships TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ensemble_memberships TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.ensemble_piece_file_audiences TO authenticated;
GRANT SELECT ON TABLE public.ensemble_piece_file_audiences TO service_role;
GRANT SELECT ON TABLE public.ensemble_piece_file_audiences TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ensemble_piece_file_audiences TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.ensemble_piece_file_voice_groups TO authenticated;
GRANT SELECT ON TABLE public.ensemble_piece_file_voice_groups TO service_role;
GRANT SELECT ON TABLE public.ensemble_piece_file_voice_groups TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ensemble_piece_file_voice_groups TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.ensemble_pieces TO authenticated;
GRANT SELECT ON TABLE public.ensemble_pieces TO service_role;
GRANT SELECT ON TABLE public.ensemble_pieces TO phase3_authorization_owner;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ensemble_pieces TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.ensemble_practice_section_audiences TO authenticated;
GRANT SELECT ON TABLE public.ensemble_practice_section_audiences TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ensemble_practice_section_audiences TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.ensemble_practice_section_audiences TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.ensemble_practice_section_voice_groups TO authenticated;
GRANT SELECT ON TABLE public.ensemble_practice_section_voice_groups TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ensemble_practice_section_voice_groups TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.ensemble_practice_section_voice_groups TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.ensembles TO authenticated;
GRANT SELECT ON TABLE public.ensembles TO service_role;
GRANT SELECT ON TABLE public.ensembles TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.ensembles TO phase3_control_plane_owner;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ensembles TO phase6_5h1_ensemble_management_owner;
GRANT SELECT,INSERT,UPDATE ON TABLE public.guided_practice_settings TO authenticated;
GRANT ALL ON TABLE public.guided_practice_settings TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.learning_resources TO authenticated;
GRANT SELECT ON TABLE public.learning_resources TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.learning_resources TO phase3_storage_owner;
GRANT UPDATE(file_path) ON TABLE public.learning_resources TO phase3_storage_owner;
GRANT UPDATE(musicxml_file_path) ON TABLE public.learning_resources TO phase3_storage_owner;
GRANT UPDATE(audio_file_path) ON TABLE public.learning_resources TO phase3_storage_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.measure_time_map_entries TO authenticated;
GRANT INSERT ON TABLE public.measure_time_map_entries TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.measure_time_map_entries TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.measure_time_maps TO authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.measure_time_maps TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.measure_time_maps TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.musicxml_part_mappings TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.musicxml_playback_analyses TO authenticated;
GRANT SELECT ON TABLE public.organization_audit_events TO authenticated;
GRANT SELECT ON TABLE public.organization_audit_events TO service_role;
GRANT SELECT ON TABLE public.organization_memberships TO authenticated;
GRANT SELECT ON TABLE public.organization_memberships TO service_role;
GRANT SELECT ON TABLE public.organization_memberships TO choirspace_identity_owner;
GRANT SELECT ON TABLE public.organization_memberships TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.organization_memberships TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.organization_memberships TO phase6_5h1_ensemble_management_owner;
GRANT SELECT ON TABLE public.organization_settings TO authenticated;
GRANT SELECT,UPDATE ON TABLE public.organization_settings TO phase1a_compatibility_owner;
GRANT SELECT ON TABLE public.organization_settings TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.organization_settings TO phase6_settings_owner;
GRANT SELECT(id) ON TABLE public.organization_settings TO service_role;
GRANT SELECT(id) ON TABLE public.organization_settings TO phase3_storage_owner;
GRANT SELECT(organization_name) ON TABLE public.organization_settings TO service_role;
GRANT UPDATE(organization_short_name) ON TABLE public.organization_settings TO phase6_settings_owner;
GRANT UPDATE(logo_path) ON TABLE public.organization_settings TO authenticated;
GRANT SELECT(logo_path) ON TABLE public.organization_settings TO service_role;
GRANT SELECT(logo_path) ON TABLE public.organization_settings TO phase3_storage_owner;
GRANT SELECT(updated_at) ON TABLE public.organization_settings TO service_role;
GRANT SELECT(is_active) ON TABLE public.organization_settings TO service_role;
GRANT SELECT,INSERT,DELETE ON TABLE public.pdf_annotation_layers TO authenticated;
GRANT SELECT,INSERT,DELETE ON TABLE public.pdf_annotations TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.piece_files TO authenticated;
GRANT SELECT ON TABLE public.piece_files TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.piece_files TO phase3_activity_owner;
GRANT SELECT ON TABLE public.piece_files TO phase3_storage_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.piece_files TO phase3_control_plane_owner;
GRANT UPDATE(storage_path) ON TABLE public.piece_files TO phase3_storage_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.piece_reference_recordings TO authenticated;
GRANT SELECT ON TABLE public.piece_reference_recordings TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.piece_reference_recordings TO phase3_activity_owner;
GRANT SELECT ON TABLE public.piece_reference_recordings TO phase3_storage_owner;
GRANT UPDATE(storage_path) ON TABLE public.piece_reference_recordings TO phase3_storage_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.pieces TO authenticated;
GRANT SELECT ON TABLE public.pieces TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.pieces TO phase3_activity_owner;
GRANT SELECT ON TABLE public.pieces TO phase3_storage_owner;
GRANT SELECT,INSERT ON TABLE public.pieces TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.playback_sets TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.playback_sets TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.playback_sets TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.playback_tracks TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.playback_tracks TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.playback_tracks TO phase3_authorization_owner;
GRANT SELECT,INSERT,UPDATE ON TABLE public.practice_assignment_retention_policy TO authenticated;
GRANT SELECT(ensemble_id) ON TABLE public.practice_assignment_retention_policy TO phase3_authorization_owner;
GRANT SELECT(member_visible_days) ON TABLE public.practice_assignment_retention_policy TO phase3_authorization_owner;
GRANT SELECT(completed_visible_days) ON TABLE public.practice_assignment_retention_policy TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.practice_assignment_voice_groups TO authenticated;
GRANT SELECT ON TABLE public.practice_assignment_voice_groups TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.practice_assignment_voice_groups TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.practice_assignment_voice_groups TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.practice_assignments TO authenticated;
GRANT SELECT ON TABLE public.practice_assignments TO phase3_activity_owner;
GRANT SELECT ON TABLE public.practice_assignments TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.practice_assignments TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.practice_assignments TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.practice_sections TO authenticated;
GRANT SELECT ON TABLE public.practice_sections TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.practice_sections TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.profiles TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.profiles TO phase1a_compatibility_owner;
GRANT SELECT ON TABLE public.profiles TO choirspace_identity_owner;
GRANT SELECT ON TABLE public.project_ensembles TO authenticated;
GRANT SELECT ON TABLE public.project_ensembles TO service_role;
GRANT SELECT ON TABLE public.project_ensembles TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE ON TABLE public.project_ensembles TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.project_pieces TO authenticated;
GRANT SELECT ON TABLE public.project_pieces TO phase3_authorization_owner;
GRANT INSERT ON TABLE public.project_pieces TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.projects TO authenticated;
GRANT SELECT ON TABLE public.projects TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.projects TO phase3_activity_owner;
GRANT SELECT ON TABLE public.projects TO phase3_storage_owner;
GRANT SELECT ON TABLE public.projects TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.recordings TO authenticated;
GRANT SELECT ON TABLE public.recordings TO phase3_storage_owner;
GRANT SELECT ON TABLE public.recordings TO phase3_authorization_owner;
GRANT UPDATE(storage_path) ON TABLE public.recordings TO phase3_storage_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsal_attendance TO authenticated;
GRANT SELECT ON TABLE public.rehearsal_attendance TO phase3_authorization_owner;
GRANT SELECT,UPDATE ON TABLE public.rehearsal_attendance TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsal_pieces TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsal_pieces TO phase3_control_plane_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsal_practice_sections TO authenticated;
GRANT SELECT ON TABLE public.rehearsal_practice_sections TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsal_practice_sections TO phase3_control_plane_owner;
GRANT SELECT,INSERT,UPDATE ON TABLE public.rehearsal_private_notes TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsal_voice_groups TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsal_voice_groups TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.rehearsal_voice_groups TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.rehearsal_voice_groups TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsals TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rehearsals TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.rehearsals TO phase3_activity_owner;
GRANT SELECT,DELETE,UPDATE ON TABLE public.rehearsals TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.rehearsals TO service_role;
GRANT SELECT ON TABLE public.user_activity_summary TO authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.user_activity_summary TO phase3_activity_owner;
GRANT SELECT,DELETE ON TABLE public.user_activity_summary TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.user_piece_activity TO authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.user_piece_activity TO phase3_activity_owner;
GRANT SELECT,DELETE ON TABLE public.user_piece_activity TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.user_resource_activity TO authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.user_resource_activity TO phase3_activity_owner;
GRANT SELECT,DELETE ON TABLE public.user_resource_activity TO phase3_background_owner;
GRANT SELECT,DELETE ON TABLE public.user_resource_activity TO phase3_control_plane_owner;
GRANT SELECT(user_id) ON TABLE public.user_resource_activity TO phase3_authorization_owner;
GRANT SELECT(resource_type) ON TABLE public.user_resource_activity TO phase3_authorization_owner;
GRANT SELECT(resource_id) ON TABLE public.user_resource_activity TO phase3_authorization_owner;
GRANT SELECT(completed_at) ON TABLE public.user_resource_activity TO phase3_authorization_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.voice_groups TO authenticated;
GRANT SELECT ON TABLE public.voice_groups TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.voice_groups TO phase3_control_plane_owner;
GRANT SELECT ON TABLE public.voice_groups TO phase3_authorization_owner;
GRANT SELECT ON TABLE public.voice_groups TO phase1a_compatibility_owner;

-- One technical identifier, one configurable choir. No users, demo content,
-- preassigned groups, memberships or privileged setup endpoints.
INSERT INTO public.choir (id, slug, name, status)
VALUES ('00000000-0000-0000-0000-000000000001', 'choirspace', 'Choirspace', 'active');

INSERT INTO public.organization_settings (id, organization_name, is_active)
SELECT id, name, true FROM public.choir;

-- One public branding bucket and two protected buckets. The storage service
-- manages object bytes. Keep its file-size configuration in sync separately.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
select id,name,public,file_size_limit,allowed_mime_types from jsonb_populate_recordset(null::storage.buckets, '[{"id":"choir-files","name":"choir-files","public":false,"file_size_limit":52428800,"allowed_mime_types":["application/pdf","audio/mpeg","audio/mp3","audio/wav","audio/x-wav","audio/mp4","audio/aac","audio/ogg","application/vnd.recordare.musicxml+xml","application/vnd.recordare.musicxml","application/musicxml+xml","application/xml","text/xml","text/plain","application/octet-stream"]},{"id":"concert-recordings","name":"concert-recordings","public":false,"file_size_limit":104857600,"allowed_mime_types":["audio/mpeg","audio/mp3","audio/wav","audio/x-wav","audio/mp4","audio/aac","audio/ogg","video/mp4","video/webm","application/octet-stream"]},{"id":"organization-branding","name":"organization-branding","public":true,"file_size_limit":2097152,"allowed_mime_types":["image/png","image/jpeg","image/webp"]}]'::jsonb);
insert into private.storage_historical_migration_gate(singleton,enabled) values(true,false);
select cron.schedule('cleanup-member-resource-activity', '0 1 * * *', 'select private.cleanup_user_resource_activity();');
select cron.schedule('reconcile-orphaned-auth-identities', '0 2 * * *', 'select private.reconcile_orphaned_auth_identities();');
SELECT cron.schedule('practice-assignment-retention-cleanup', '35 * * * *',
  'select private.cleanup_expired_practice_assignments();');

REVOKE CREATE ON SCHEMA private, public FROM choirspace_identity_owner, phase1a_compatibility_owner, phase3_activity_owner, phase3_authorization_owner, phase3_background_owner, phase3_control_plane_owner, phase3_storage_owner, phase6_5h1_ensemble_management_owner, phase6_settings_owner;
REVOKE choirspace_identity_owner, phase1a_compatibility_owner, phase3_activity_owner, phase3_authorization_owner, phase3_background_owner, phase3_control_plane_owner, phase3_storage_owner, phase6_5h1_ensemble_management_owner, phase6_settings_owner FROM postgres GRANTED BY postgres;

NOTIFY pgrst, 'reload schema';
