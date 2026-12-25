-- PostgREST sessions with safeupdate require a predicate, including in
-- deferred triggers. Keep the row-version change that serializes owner
-- transitions and constrain it to the same singleton as public.choir.
-- CREATE OR REPLACE preserves the owner and existing execution grants.
CREATE OR REPLACE FUNCTION private.enforce_active_organization_owner() RETURNS trigger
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
  where id = '00000000-0000-0000-0000-000000000001'::uuid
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
