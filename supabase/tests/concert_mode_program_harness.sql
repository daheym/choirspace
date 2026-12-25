-- Concert Mode program ordering, constraints, duplicate semantics, and RLS.
-- Local test infrastructure only; all fixtures roll back.

\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('8c100000-0000-4000-8000-000000000001', 'concert-admin@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8c100000-0000-4000-8000-000000000002', 'concert-member@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8c100000-0000-4000-8000-000000000003', 'concert-foreign@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music, approved_at
) values
  ('8c200000-0000-4000-8000-000000000001', '8c100000-0000-4000-8000-000000000001', 'concert-admin@example.invalid', 'Admin', 'admin', 'active', 'admin_created', 'ready', false, now()),
  ('8c200000-0000-4000-8000-000000000002', '8c100000-0000-4000-8000-000000000002', 'concert-member@example.invalid', 'Member', 'member', 'active', 'admin_created', 'ready', false, now()),
  ('8c200000-0000-4000-8000-000000000003', '8c100000-0000-4000-8000-000000000003', 'concert-foreign@example.invalid', 'Inactive', 'member', 'inactive', 'admin_created', 'ready', false, now());

insert into public.ensembles (
  id, name, short_name, status, sort_order
) values
  ('8c300000-0000-4000-8000-000000000001', 'A', 'A', 'active', 10),
  ('8c300000-0000-4000-8000-000000000002', 'B', 'B', 'active', 10);
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('8c400000-0000-4000-8000-000000000001', '8c200000-0000-4000-8000-000000000002', '8c300000-0000-4000-8000-000000000001', null);

insert into public.projects (
  id, title, slug, starts_at, is_published
) values
  ('8c500000-0000-4000-8000-000000000001', 'Program A', 'program-a', now() + interval '1 day', true),
  ('8c500000-0000-4000-8000-000000000002', 'Program B', 'program-b', now() + interval '1 day', true);
insert into public.project_ensembles (
  id, project_id, ensemble_id
) values
  ('8c600000-0000-4000-8000-000000000001', '8c500000-0000-4000-8000-000000000001', '8c300000-0000-4000-8000-000000000001'),
  ('8c600000-0000-4000-8000-000000000002', '8c500000-0000-4000-8000-000000000002', '8c300000-0000-4000-8000-000000000002');

insert into public.pieces (
  id, title, slug, status, is_visible
) values
  ('8c700000-0000-4000-8000-000000000001', 'Zulu', 'zulu', 'ready', true),
  ('8c700000-0000-4000-8000-000000000002', 'Alpha', 'alpha', 'ready', true),
  ('8c700000-0000-4000-8000-000000000003', 'Foreign', 'foreign', 'ready', true);
insert into public.ensemble_pieces (
  id, ensemble_id, piece_id, status, sort_order
) values
  ('8c800000-0000-4000-8000-000000000001', '8c300000-0000-4000-8000-000000000001', '8c700000-0000-4000-8000-000000000001', 'active', 10),
  ('8c800000-0000-4000-8000-000000000002', '8c300000-0000-4000-8000-000000000001', '8c700000-0000-4000-8000-000000000002', 'active', 20),
  ('8c800000-0000-4000-8000-000000000003', '8c300000-0000-4000-8000-000000000002', '8c700000-0000-4000-8000-000000000003', 'active', 10);

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8c100000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
select public.replace_concert_program(
  '8c500000-0000-4000-8000-000000000001',
  '[
    {"id":"8c900000-0000-4000-8000-000000000001","item_type":"piece","piece_id":"8c700000-0000-4000-8000-000000000001"},
    {"id":"8c900000-0000-4000-8000-000000000002","item_type":"piece","piece_id":"8c700000-0000-4000-8000-000000000002"},
    {"id":"8c900000-0000-4000-8000-000000000003","item_type":"break","title":"Intermission"},
    {"id":"8c900000-0000-4000-8000-000000000005","item_type":"song","title":"Sing-along"},
    {"id":"8c900000-0000-4000-8000-000000000004","item_type":"piece","piece_id":"8c700000-0000-4000-8000-000000000001","is_encore":true}
  ]'::jsonb
);
do $$
begin
  if (
    select pg_catalog.string_agg(
      coalesce(piece_id::text, item_type), ',' order by sort_order
    )
    from public.concert_program_items where concert_id='8c500000-0000-4000-8000-000000000001'
  ) <> '8c700000-0000-4000-8000-000000000001,8c700000-0000-4000-8000-000000000002,break,song,8c700000-0000-4000-8000-000000000001' then
    raise exception 'explicit nonalphabetical order or duplicate appearance was lost';
  end if;
  if (select count(*) from public.project_pieces where project_id='8c500000-0000-4000-8000-000000000001') <> 2 then
    raise exception 'compatibility projection did not collapse duplicate Piece';
  end if;
  if (select pg_catalog.array_agg(is_encore order by sort_order)
      from public.concert_program_items where concert_id='8c500000-0000-4000-8000-000000000001')
      is distinct from array[false, false, false, false, true] then
    raise exception 'encore flag did not stay on the repeated appearance';
  end if;
end;
$$;
select 'CONCERT_MODE|PASS|explicit_order_break_encore_duplicate_projection';

do $$
begin
  begin
    insert into public.concert_program_items (concert_id, item_type, piece_id, title, sort_order
    ) values (
      '8c500000-0000-4000-8000-000000000001',
      'break', '8c700000-0000-4000-8000-000000000001', 'Invalid', 90
    );
    raise exception 'break with Piece succeeded';
  exception when check_violation then null;
  end;
  begin
    insert into public.concert_program_items (concert_id, item_type, piece_id, sort_order
    ) values (
      '8c500000-0000-4000-8000-000000000001', 'piece', null, 90
    );
    raise exception 'Piece item without Piece succeeded';
  exception when check_violation then null;
  end;
  begin
    perform public.replace_concert_program(
      '8c500000-0000-4000-8000-000000000001',
      '[{"item_type":"piece","piece_id":"8c700000-0000-4000-8000-000000000099"}]'::jsonb
    );
    raise exception 'missing Piece succeeded';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.replace_concert_program(
      '8c500000-0000-4000-8000-000000000001',
      '[{"item_type":"song","title":"Sing-along","is_encore":true}]'::jsonb
    );
    raise exception 'non-Piece encore succeeded';
  exception when check_violation then null;
  end;
  if (select count(*) from public.concert_program_items where concert_id='8c500000-0000-4000-8000-000000000001' and is_encore) <> 1 then
    raise exception 'failed replacement removed the stored encore';
  end if;
end;
$$;
select 'CONCERT_MODE|PASS|payload_and_inactive_member_constraints';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8c100000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if (select count(*) from public.concert_program_items where concert_id='8c500000-0000-4000-8000-000000000001') <> 5
     or (select count(*) from public.concert_program_items where concert_id='8c500000-0000-4000-8000-000000000001' and is_encore) <> 1 then
    raise exception 'authorized member could not read visible program';
  end if;
  begin
    perform public.replace_concert_program(
      '8c500000-0000-4000-8000-000000000001',
      '[]'::jsonb
    );
    raise exception 'ordinary member modified program';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'CONCERT_MODE|PASS|member_read_write_denied';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8c100000-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.concert_program_items) then
    raise exception 'inactive member read Concert program';
  end if;
  begin
    perform public.replace_concert_program(
      '8c500000-0000-4000-8000-000000000001',
      '[]'::jsonb
    );
    raise exception 'inactive member modified Concert program';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'CONCERT_MODE|PASS|inactive_member_read_write_denied';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  begin
    perform public.replace_concert_program(
      '8c500000-0000-4000-8000-000000000001',
      '[]'::jsonb
    );
    raise exception 'anonymous caller modified Concert program';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'CONCERT_MODE|PASS|anonymous_write_denied';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8c100000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
select public.replace_concert_program(
  '8c500000-0000-4000-8000-000000000001',
  '[
    {"id":"8c900000-0000-4000-8000-000000000003","item_type":"break","title":"Intermission"},
    {"id":"8c900000-0000-4000-8000-000000000005","item_type":"song","title":"Sing-along"},
    {"id":"8c900000-0000-4000-8000-000000000002","item_type":"piece","piece_id":"8c700000-0000-4000-8000-000000000002"},
    {"id":"8c900000-0000-4000-8000-000000000001","item_type":"piece","piece_id":"8c700000-0000-4000-8000-000000000001"}
  ]'::jsonb
);
do $$
begin
  if (select pg_catalog.array_agg(sort_order order by sort_order) from public.concert_program_items where concert_id='8c500000-0000-4000-8000-000000000001')
      <> array[10, 20, 30, 40] then
    raise exception 'reorder/delete did not normalize deterministic order';
  end if;
  if exists (select 1 from public.concert_program_items where concert_id='8c500000-0000-4000-8000-000000000001' and is_encore) then
    raise exception 'deleting the encore left a label on another appearance';
  end if;
end;
$$;
select 'CONCERT_MODE|PASS|reorder_delete_normalized';

rollback;

do $$
begin
  if exists (
    select 1 from public.choir where id::text like '8c000000-%'
  ) then
    raise exception 'Concert Mode fixture residue survived rollback';
  end if;
end;
$$;
select 'CONCERT_MODE|PASS|residue_rollback';
