grant phase3_control_plane_owner, phase3_authorization_owner to postgres with inherit true, set true;

-- The bearer has no auth.uid(). Apply the same active ensemble test to
-- its membership as current_user_readable_projects applies to the viewer.
-- Managers see published concerts through the separate management policy.
CREATE OR REPLACE FUNCTION public.read_calendar_subscription_feed(target_token_hash text) RETURNS TABLE(organization_name text, organization_locale text, organization_timezone text, event_kind text, event_id uuid, ensemble_name text, rehearsal_type text, title text, starts_at timestamp with time zone, ends_at timestamp with time zone, location text, description text, is_cancelled boolean, updated_at timestamp with time zone)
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
    and private.membership_allows_access(
      membership.status, membership.role, membership.guest_access_expires_at,
      membership.onboarding_method, membership.account_setup_status
    )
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
    and (rehearsal.starts_at >= now() - interval '90 days' or rehearsal.ends_at > now())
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
    and (
      subscription_record.role in ('owner', 'admin')
      or exists (
        select 1
        from public.project_ensembles as target
        join public.ensembles as ensemble
          on ensemble.id = target.ensemble_id and ensemble.status = 'active'
        join public.ensemble_memberships as participant
          on participant.ensemble_id = target.ensemble_id
         and participant.organization_membership_id = subscription_record.membership_id
        where target.project_id = project.id
      )
    )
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
    and (calendar_event.starts_at >= now() - interval '90 days' or calendar_event.ends_at > now())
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

revoke phase3_control_plane_owner, phase3_authorization_owner from postgres granted by postgres;
