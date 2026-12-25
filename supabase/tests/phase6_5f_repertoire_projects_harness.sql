-- Phase 6.5F Ensemble repertoire and Project association authority harness.
-- Local test infrastructure only: all fixtures and mutations roll back.

\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
insert into public.choir (id, slug, name, status)
values ('00000000-0000-0000-0000-000000000001', 'choirspace', 'Choirspace', 'active')
on conflict (id) do nothing;
insert into public.organization_settings(id, organization_name, is_active)
select id, name, true from public.choir on conflict (id) do nothing;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('6f100000-0000-4000-8000-000000000001', '65f-owner@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6f100000-0000-4000-8000-000000000002', '65f-admin@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6f100000-0000-4000-8000-000000000003', '65f-soprano@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6f100000-0000-4000-8000-000000000004', '65f-alto@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6f100000-0000-4000-8000-000000000005', '65f-a2@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6f100000-0000-4000-8000-000000000006', '65f-multi@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6f100000-0000-4000-8000-000000000007', '65f-guest@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6f100000-0000-4000-8000-000000000008', '65f-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6f100000-0000-4000-8000-000000000009', '65f-a2-soprano@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music,
  guest_access_expires_at, approved_at
) values
  ('6f200000-0000-4000-8000-000000000001', '6f100000-0000-4000-8000-000000000001', '65f-owner@example.invalid', 'Owner', 'owner', 'active', 'admin_created', 'ready', false, null, now()),
  ('6f200000-0000-4000-8000-000000000002', '6f100000-0000-4000-8000-000000000002', '65f-admin@example.invalid', 'Admin', 'admin', 'active', 'admin_created', 'ready', false, null, now()),
  ('6f200000-0000-4000-8000-000000000003', '6f100000-0000-4000-8000-000000000003', '65f-soprano@example.invalid', 'Soprano', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('6f200000-0000-4000-8000-000000000004', '6f100000-0000-4000-8000-000000000004', '65f-alto@example.invalid', 'Alto', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('6f200000-0000-4000-8000-000000000005', '6f100000-0000-4000-8000-000000000005', '65f-a2@example.invalid', 'A2', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('6f200000-0000-4000-8000-000000000006', '6f100000-0000-4000-8000-000000000006', '65f-multi@example.invalid', 'Multi', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('6f200000-0000-4000-8000-000000000007', '6f100000-0000-4000-8000-000000000007', '65f-guest@example.invalid', 'Guest', 'guest', 'active', 'admin_created', 'ready', true, now() + interval '30 days', now()),
  ('6f200000-0000-4000-8000-000000000008', '6f100000-0000-4000-8000-000000000008', '65f-b@example.invalid', 'B owner', 'owner', 'active', 'admin_created', 'ready', false, null, now()),
  ('6f200000-0000-4000-8000-000000000009', '6f100000-0000-4000-8000-000000000009', '65f-a2-soprano@example.invalid', 'A2 Soprano', 'member', 'active', 'admin_created', 'ready', false, null, now());

insert into public.ensembles (id, name, short_name, status, sort_order) values
  ('6f300000-0000-4000-8000-000000000001', 'A1', 'A1', 'active', 10),
  ('6f300000-0000-4000-8000-000000000002', 'A2', 'A2', 'active', 20),
  ('6f300000-0000-4000-8000-000000000003', 'Archived', 'AX', 'archived', 30),
  ('6f300000-0000-4000-8000-000000000004', 'B1', 'B1', 'active', 10);

insert into public.voice_groups (id, ensemble_id, name, short_name, sort_order, is_active) values
  ('6f400000-0000-4000-8000-000000000011', '6f300000-0000-4000-8000-000000000001', 'Soprano A1', 'S1', 10, true),
  ('6f400000-0000-4000-8000-000000000012', '6f300000-0000-4000-8000-000000000001', 'Alto A1', 'A1', 20, true),
  ('6f400000-0000-4000-8000-000000000021', '6f300000-0000-4000-8000-000000000002', 'Alto A2', 'A2', 10, true),
  ('6f400000-0000-4000-8000-000000000022', '6f300000-0000-4000-8000-000000000002', 'Soprano A2', 'S2', 20, true),
  ('6f400000-0000-4000-8000-000000000041', '6f300000-0000-4000-8000-000000000004', 'Soprano B', 'SB', 10, true);

insert into public.ensemble_memberships (id, organization_membership_id, ensemble_id, voice_group_id) values
  ('6f500000-0000-4000-8000-000000000001', '6f200000-0000-4000-8000-000000000003', '6f300000-0000-4000-8000-000000000001', '6f400000-0000-4000-8000-000000000011'),
  ('6f500000-0000-4000-8000-000000000002', '6f200000-0000-4000-8000-000000000004', '6f300000-0000-4000-8000-000000000001', '6f400000-0000-4000-8000-000000000012'),
  ('6f500000-0000-4000-8000-000000000003', '6f200000-0000-4000-8000-000000000005', '6f300000-0000-4000-8000-000000000002', '6f400000-0000-4000-8000-000000000021'),
  ('6f500000-0000-4000-8000-000000000004', '6f200000-0000-4000-8000-000000000006', '6f300000-0000-4000-8000-000000000001', '6f400000-0000-4000-8000-000000000011'),
  ('6f500000-0000-4000-8000-000000000005', '6f200000-0000-4000-8000-000000000006', '6f300000-0000-4000-8000-000000000002', '6f400000-0000-4000-8000-000000000021'),
  ('6f500000-0000-4000-8000-000000000006', '6f200000-0000-4000-8000-000000000007', '6f300000-0000-4000-8000-000000000001', '6f400000-0000-4000-8000-000000000011'),
  ('6f500000-0000-4000-8000-000000000007', '6f200000-0000-4000-8000-000000000008', '6f300000-0000-4000-8000-000000000004', '6f400000-0000-4000-8000-000000000041'),
  ('6f500000-0000-4000-8000-000000000008', '6f200000-0000-4000-8000-000000000009', '6f300000-0000-4000-8000-000000000002', '6f400000-0000-4000-8000-000000000022');

insert into public.pieces (id, title, slug, status, is_visible) values
  ('6f600000-0000-4000-8000-000000000001', 'Shared', 'shared', 'ready', true),
  ('6f600000-0000-4000-8000-000000000002', 'A1 only', 'a1-only', 'ready', true),
  ('6f600000-0000-4000-8000-000000000003', 'A2 only', 'a2-only', 'ready', true),
  ('6f600000-0000-4000-8000-000000000004', 'Unassociated', 'unassociated', 'ready', true),
  ('6f600000-0000-4000-8000-000000000005', 'B only', 'b-only', 'ready', true);

set local session_replication_role = replica;
insert into public.piece_files (id, piece_id, file_type, title, storage_path, is_sheet_music) values
  ('6f700000-0000-4000-8000-000000000001', '6f600000-0000-4000-8000-000000000001', 'pdf', 'Shared selected PDF', '00000000-0000-0000-0000-000000000001/pieces/6f700000-0000-4000-8000-000000000001/shared.pdf', true),
  ('6f700000-0000-4000-8000-000000000002', '6f600000-0000-4000-8000-000000000002', 'pdf', 'A1 all PDF', '00000000-0000-0000-0000-000000000001/pieces/6f700000-0000-4000-8000-000000000002/a1.pdf', true),
  ('6f700000-0000-4000-8000-000000000003', '6f600000-0000-4000-8000-000000000003', 'pdf', 'A2 all PDF', '00000000-0000-0000-0000-000000000001/pieces/6f700000-0000-4000-8000-000000000003/a2.pdf', true);
set local session_replication_role = origin;

insert into public.ensemble_pieces (id, ensemble_id, piece_id, status, sort_order) values
  ('6f800000-0000-4000-8000-000000000001', '6f300000-0000-4000-8000-000000000001', '6f600000-0000-4000-8000-000000000001', 'active', 10),
  ('6f800000-0000-4000-8000-000000000002', '6f300000-0000-4000-8000-000000000002', '6f600000-0000-4000-8000-000000000001', 'active', 10),
  ('6f800000-0000-4000-8000-000000000003', '6f300000-0000-4000-8000-000000000001', '6f600000-0000-4000-8000-000000000002', 'active', 20),
  ('6f800000-0000-4000-8000-000000000004', '6f300000-0000-4000-8000-000000000002', '6f600000-0000-4000-8000-000000000003', 'active', 20),
  ('6f800000-0000-4000-8000-000000000005', '6f300000-0000-4000-8000-000000000004', '6f600000-0000-4000-8000-000000000005', 'active', 10);

update public.ensemble_piece_file_audiences
set audience_scope = 'selected'
where piece_file_id = '6f700000-0000-4000-8000-000000000001';
insert into public.ensemble_piece_file_voice_groups (ensemble_id, audience_id, voice_group_id
)
select audience.ensemble_id, audience.id,
  case audience.ensemble_id
    when '6f300000-0000-4000-8000-000000000001' then '6f400000-0000-4000-8000-000000000011'::uuid
    else '6f400000-0000-4000-8000-000000000021'::uuid
  end
 from public.ensemble_piece_file_audiences as audience
where audience.piece_file_id = '6f700000-0000-4000-8000-000000000001';
set constraints all immediate;

insert into public.projects (id, title, slug, starts_at, is_published) values
  ('6f900000-0000-4000-8000-000000000001', 'A1 concert', 'a1-concert', now() + interval '20 days', true),
  ('6f900000-0000-4000-8000-000000000002', 'A2 concert', 'a2-concert', now() + interval '21 days', true),
  ('6f900000-0000-4000-8000-000000000003', 'Draft A1', 'draft-a1', now() + interval '22 days', false);
insert into public.project_ensembles (project_id, ensemble_id) values
  ('6f900000-0000-4000-8000-000000000001', '6f300000-0000-4000-8000-000000000001'),
  ('6f900000-0000-4000-8000-000000000002', '6f300000-0000-4000-8000-000000000002'),
  ('6f900000-0000-4000-8000-000000000003', '6f300000-0000-4000-8000-000000000001');
insert into public.project_pieces (project_id, piece_id, sort_order) values
  ('6f900000-0000-4000-8000-000000000001', '6f600000-0000-4000-8000-000000000001', 10),
  ('6f900000-0000-4000-8000-000000000002', '6f600000-0000-4000-8000-000000000003', 10),
  ('6f900000-0000-4000-8000-000000000003', '6f600000-0000-4000-8000-000000000002', 10);
insert into public.recordings (
  id, project_id, piece_id, title, recording_type,
  external_url, is_published
) values
  ('6fb00000-0000-4000-8000-000000000001', '6f900000-0000-4000-8000-000000000001', '6f600000-0000-4000-8000-000000000001', 'A1 concert recording', 'external_link', 'https://example.invalid/a1', true),
  ('6fb00000-0000-4000-8000-000000000002', '6f900000-0000-4000-8000-000000000002', '6f600000-0000-4000-8000-000000000003', 'A2 concert recording', 'external_link', 'https://example.invalid/a2', true);

insert into public.rehearsals (id, ensemble_id, starts_at, type, audience_scope) values
  ('6fa00000-0000-4000-8000-000000000001', '6f300000-0000-4000-8000-000000000001', now() + interval '7 days', 'regular', 'all');

do $$
begin
  if (select count(*) from public.ensemble_piece_file_audiences where piece_file_id::text like '6f700000-%') <> 4
     or exists (select 1 from public.ensemble_piece_file_audiences where audience_scope = 'selected' and not exists (
       select 1 from public.ensemble_piece_file_voice_groups where audience_id = ensemble_piece_file_audiences.id
     )) then
    raise exception 'default audience seeding or selected audience semantics failed';
  end if;

  begin
    insert into public.ensemble_pieces (ensemble_id, piece_id)
    values ('6f300000-0000-4000-8000-000000000094', '6f600000-0000-4000-8000-000000000001');
    raise exception 'unknown Ensemble Piece association succeeded';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.project_ensembles (project_id, ensemble_id)
    values ('6f900000-0000-4000-8000-000000000001', '6f300000-0000-4000-8000-000000000094');
    raise exception 'unknown Ensemble Project association succeeded';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.ensemble_piece_file_voice_groups (ensemble_id, audience_id, voice_group_id)
    select audience.ensemble_id, audience.id, '6f400000-0000-4000-8000-000000000021'
     from public.ensemble_piece_file_audiences as audience
    where audience.ensemble_id = '6f300000-0000-4000-8000-000000000001'
      and audience.piece_file_id = '6f700000-0000-4000-8000-000000000001';
    raise exception 'cross-Ensemble Voice Group audience succeeded';
  exception when foreign_key_violation then null;
  end;
end;
$$;
select 'PHASE6_5F|PASS|association_and_audience_integrity';

do $$
begin
  begin
    delete from public.pieces where id = '6f600000-0000-4000-8000-000000000001';
    raise exception 'shared Piece deletion erased active Ensemble usage';
  exception when foreign_key_violation then null;
  end;
  if not exists (select 1 from public.pieces where id = '6f600000-0000-4000-8000-000000000001')
     or (select count(*) from public.piece_files where piece_id = '6f600000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'shared Piece resources changed after refused deletion';
  end if;
end;
$$;
select 'PHASE6_5F|PASS|shared_piece_deletion_reference_protection';

select pg_catalog.set_config('request.jwt.claims', '{"sub":"6f100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.pieces) <> 2
     or not exists (select 1 from public.pieces where id = '6f600000-0000-4000-8000-000000000001')
     or not exists (select 1 from public.pieces where id = '6f600000-0000-4000-8000-000000000002')
     or (select count(*) from public.ensemble_pieces) <> 2
     or (select count(*) from public.piece_files) <> 2
     or (select count(*) from public.projects) <> 1
     or (select count(*) from public.recordings) <> 1
     or not private.can_read_choir_file_storage_object(
       'choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/6f700000-0000-4000-8000-000000000001/shared.pdf',
       '{"mimetype":"application/pdf"}'::jsonb
     )
     or private.can_read_choir_file_storage_object(
       'choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/6f700000-0000-4000-8000-000000000003/a2.pdf',
       '{"mimetype":"application/pdf"}'::jsonb
     ) then
    raise exception 'A1 Soprano exact repertoire, Project, or Storage visibility failed';
  end if;
end;
$$;
select 'PHASE6_5F|PASS|a1_soprano_exact_visibility_and_storage';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6f100000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.piece_files where id = '6f700000-0000-4000-8000-000000000001')
     or private.can_read_choir_file_storage_object(
       'choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/6f700000-0000-4000-8000-000000000001/shared.pdf',
       '{"mimetype":"application/pdf"}'::jsonb
     ) then
    raise exception 'A1 Alto bypassed the A1 Soprano file audience';
  end if;
end;
$$;
select 'PHASE6_5F|PASS|same_ensemble_voice_group_file_isolation';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6f100000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.pieces) <> 2
     or not exists (select 1 from public.pieces where id = '6f600000-0000-4000-8000-000000000003')
     or not exists (select 1 from public.piece_files where id = '6f700000-0000-4000-8000-000000000001')
     or not exists (select 1 from public.projects where id = '6f900000-0000-4000-8000-000000000002')
     or exists (select 1 from public.projects where id = '6f900000-0000-4000-8000-000000000001')
     or (select count(*) from public.recordings) <> 1 then
    raise exception 'A2 exact repertoire or Project visibility failed';
  end if;
end;
$$;
select 'PHASE6_5F|PASS|a2_exact_visibility';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6f100000-0000-4000-8000-000000000009","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.piece_files where id = '6f700000-0000-4000-8000-000000000001')
     or not exists (select 1 from public.piece_files where id = '6f700000-0000-4000-8000-000000000003') then
    raise exception 'A2 Soprano bypassed the A2 Alto shared-file audience';
  end if;
end;
$$;
select 'PHASE6_5F|PASS|a2_soprano_shared_file_denied_all_file_allowed';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6f100000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.pieces) <> 3
     or (select count(*) from public.projects) <> 2
     or (select count(*) from public.recordings) <> 2
     or (select count(*) from public.ensemble_pieces where piece_id = '6f600000-0000-4000-8000-000000000001') <> 2 then
    raise exception 'multi-Ensemble member union visibility failed';
  end if;
end;
$$;
select 'PHASE6_5F|PASS|multi_ensemble_member_union_visibility';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6f100000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.pieces) <> 1
     or not exists (select 1 from public.pieces where id = '6f600000-0000-4000-8000-000000000001')
     or (select count(*) from public.piece_files) <> 0
     or (select count(*) from public.projects) <> 1
     or (select count(*) from public.recordings) <> 1 then
    raise exception 'guest published Project and sheet-music boundary failed';
  end if;
end;
$$;
select 'PHASE6_5F|PASS|guest_published_project_sheet_music_boundary';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6f100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  created_piece_id uuid;
begin
  if exists (select 1 from public.ensemble_memberships where organization_membership_id = '6f200000-0000-4000-8000-000000000001')
     or (select count(*) from public.pieces where id::text like '6f600000-%') <> 5
     or (select count(*) from public.projects where id::text like '6f900000-%') <> 3 then
    raise exception 'owner zero-membership Organization library visibility failed';
  end if;

  perform public.associate_piece_with_ensemble(
    '6f300000-0000-4000-8000-000000000001',
    '6f600000-0000-4000-8000-000000000004'
  );
  if not exists (select 1 from public.ensemble_pieces where ensemble_id = '6f300000-0000-4000-8000-000000000001' and piece_id = '6f600000-0000-4000-8000-000000000004' and status = 'active') then
    raise exception 'owner Piece association RPC failed';
  end if;
  perform public.archive_ensemble_piece(
    '6f300000-0000-4000-8000-000000000001',
    '6f600000-0000-4000-8000-000000000004'
  );
  perform public.set_project_ensembles(
    '6f900000-0000-4000-8000-000000000001',
    array['6f300000-0000-4000-8000-000000000001'::uuid, '6f300000-0000-4000-8000-000000000002'::uuid]
  );
  if (select count(*) from public.project_ensembles where project_id = '6f900000-0000-4000-8000-000000000001') <> 2 then
    raise exception 'owner Project association RPC failed';
  end if;

  created_piece_id := public.create_piece_with_ensembles(
    'Atomic Piece', 'atomic-piece', null, null,
    'Popular Songs', 'in_progress', null, true,
    array['6f900000-0000-4000-8000-000000000001'::uuid],
    array[
      '6f300000-0000-4000-8000-000000000001'::uuid,
      '6f300000-0000-4000-8000-000000000002'::uuid
    ]
  );
  if created_piece_id is null
     or (select count(*) from public.ensemble_pieces where piece_id = created_piece_id and status = 'active') <> 2
     or (select count(*) from public.project_pieces where piece_id = created_piece_id) <> 1 then
    raise exception 'atomic Piece create/associate RPC failed';
  end if;

  begin
    insert into public.ensemble_pieces (ensemble_id, piece_id)
    values ('6f300000-0000-4000-8000-000000000001', '6f600000-0000-4000-8000-000000000004');
    raise exception 'authenticated generic association DML succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'PHASE6_5F|PASS|owner_zero_membership_control_plane';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6f100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.ensemble_memberships where organization_membership_id = '6f200000-0000-4000-8000-000000000002') then
    raise exception 'admin fixture unexpectedly has Ensemble membership';
  end if;
  perform public.associate_piece_with_ensemble(
    '6f300000-0000-4000-8000-000000000002',
    '6f600000-0000-4000-8000-000000000004'
  );
end;
$$;
select 'PHASE6_5F|PASS|admin_zero_membership_control_plane';

set local role postgres;
do $$
begin
  begin
    insert into public.rehearsal_pieces (rehearsal_id, piece_id, planned)
    values ('6fa00000-0000-4000-8000-000000000001', '6f600000-0000-4000-8000-000000000003', true);
    raise exception 'A2 Piece was linked to an A1 Rehearsal';
  exception when check_violation then null;
  end;
  insert into public.rehearsal_pieces (rehearsal_id, piece_id, planned)
  values ('6fa00000-0000-4000-8000-000000000001', '6f600000-0000-4000-8000-000000000002', true);
end;
$$;
select 'PHASE6_5F|PASS|rehearsal_piece_exact_association_guard';

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_roles
    where rolname like 'phase65f_%' or rolname like 'tmp_%'
  ) then
    raise exception 'temporary role residue exists';
  end if;
  if exists (
    select 1
    from pg_catalog.pg_proc as proc
    join pg_catalog.pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname in (
        'associate_piece_with_ensemble', 'archive_ensemble_piece',
        'create_piece_with_ensembles',
        'reorder_ensemble_pieces', 'set_ensemble_piece_file_audience',
        'set_project_ensembles'
      )
      and (
        proc.prosecdef is false
        or proc.proconfig is null
        or not ('search_path=""' = any(proc.proconfig))
        or pg_catalog.pg_get_userbyid(proc.proowner) <> 'phase3_control_plane_owner'
      )
  ) then
    raise exception 'control-plane function hardening drift';
  end if;
end;
$$;
select 'PHASE6_5F|PASS|function_hardening_and_residue';

rollback;
