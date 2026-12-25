-- Coordinate with in-flight completion writes and the scheduled activity purge.
lock table public.user_resource_activity in share row exclusive mode;

create table public.practice_assignment_completions (
  user_id uuid not null references public.organization_memberships(user_id) on delete cascade,
  resource_id uuid not null references public.practice_assignments(id) on delete cascade,
  completed_at timestamptz not null,
  primary key (user_id, resource_id)
);
create index assignment_completions_resource_idx
  on public.practice_assignment_completions(resource_id);
alter table public.practice_assignment_completions enable row level security;
revoke all on public.practice_assignment_completions from public, anon, authenticated, service_role;
grant select on public.practice_assignment_completions to authenticated, phase3_authorization_owner;
grant insert on public.practice_assignment_completions to phase3_activity_owner;
create policy "Read own completion or manage choir" on public.practice_assignment_completions
  for select to authenticated using (
    private.has_org_role(array['owner','admin'])
    or (user_id = (select auth.uid()) and private.has_org_role(array['member']))
  );

-- Never reconstruct a timestamp from a visit, or revive removed people/tasks.
insert into public.practice_assignment_completions (user_id, resource_id, completed_at)
select a.user_id, a.resource_id, a.completed_at
from public.user_resource_activity a
join public.practice_assignments task on task.id = a.resource_id
join public.organization_memberships member on member.user_id = a.user_id
where a.resource_type = 'practice_assignment' and a.completed_at is not null;

-- Both existing clients and new clients use the same authorized completion RPC.
-- The activity record remains disposable. The first explicit completion wins.
create function private.persist_assignment_completion() returns trigger
  language plpgsql set search_path = '' as $$
begin
  insert into public.practice_assignment_completions (user_id, resource_id, completed_at)
    values (new.user_id, new.resource_id, new.completed_at)
    on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.persist_assignment_completion() from public, anon, authenticated, service_role;
create trigger persist_assignment_completion
  after insert or update of completed_at on public.user_resource_activity
  for each row when (new.resource_type = 'practice_assignment' and new.completed_at is not null)
  execute function private.persist_assignment_completion();

-- Explicit and cascaded deletion also retire the old per-task event.
grant phase3_control_plane_owner, phase3_authorization_owner to postgres with inherit true, set true;
create function private.retire_assignment_activity() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  delete from public.user_resource_activity
    where resource_type = 'practice_assignment' and resource_id = old.id;
  return old;
end;
$$;
grant create on schema private to phase3_control_plane_owner;
alter function private.retire_assignment_activity() owner to phase3_control_plane_owner;
revoke create on schema private from phase3_control_plane_owner;
revoke all on function private.retire_assignment_activity() from public, anon, authenticated, service_role;
create trigger retire_assignment_activity after delete on public.practice_assignments
  for each row execute function private.retire_assignment_activity();

CREATE OR REPLACE FUNCTION private.current_user_readable_practice_assignments() RETURNS TABLE(ensemble_id uuid, practice_assignment_id uuid)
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
      from public.practice_assignment_completions as activity
      where activity.user_id = (select private.current_auth_user_id())
        and activity.resource_id = assignment.id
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

revoke phase3_control_plane_owner, phase3_authorization_owner from postgres granted by postgres;
