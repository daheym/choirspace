-- Private personal PDF annotation RLS, validation, and revision harness.
-- Local test infrastructure only: every fixture and mutation rolls back.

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
  ('7a100000-0000-4000-8000-000000000001', 'annotation-a@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('7a100000-0000-4000-8000-000000000002', 'annotation-b@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('7a100000-0000-4000-8000-000000000003', 'annotation-admin@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('7a100000-0000-4000-8000-000000000004', 'annotation-foreign@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('7a100000-0000-4000-8000-000000000005', 'annotation-guest@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('7a100000-0000-4000-8000-000000000006', 'annotation-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music,
  guest_access_expires_at, approved_at
) values
  ('7a200000-0000-4000-8000-000000000001', '7a100000-0000-4000-8000-000000000001', 'annotation-a@example.invalid', 'Member A', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('7a200000-0000-4000-8000-000000000002', '7a100000-0000-4000-8000-000000000002', 'annotation-b@example.invalid', 'Member B', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('7a200000-0000-4000-8000-000000000003', '7a100000-0000-4000-8000-000000000003', 'annotation-admin@example.invalid', 'Admin', 'admin', 'active', 'admin_created', 'ready', false, null, now()),
  ('7a200000-0000-4000-8000-000000000004', '7a100000-0000-4000-8000-000000000004', 'annotation-foreign@example.invalid', 'Former singer', 'member', 'inactive', 'admin_created', 'ready', false, null, now()),
  ('7a200000-0000-4000-8000-000000000005', '7a100000-0000-4000-8000-000000000005', 'annotation-guest@example.invalid', 'Guest', 'guest', 'active', 'admin_created', 'ready', true, now() + interval '7 days', now()),
  ('7a200000-0000-4000-8000-000000000006', '7a100000-0000-4000-8000-000000000006', 'annotation-owner@example.invalid', 'Owner', 'owner', 'active', 'admin_created', 'ready', false, null, now());

insert into public.ensembles (
  id, name, short_name, status, sort_order
) values
  ('7a300000-0000-4000-8000-000000000001', 'A', 'A', 'active', 10),
  ('7a300000-0000-4000-8000-000000000002', 'B', 'B', 'active', 10);
insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
) values
  ('7a400000-0000-4000-8000-000000000001', '7a300000-0000-4000-8000-000000000001', 'A voices', 'A', 10, true),
  ('7a400000-0000-4000-8000-000000000002', '7a300000-0000-4000-8000-000000000002', 'B voices', 'B', 10, true);
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('7a500000-0000-4000-8000-000000000001', '7a200000-0000-4000-8000-000000000001', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001'),
  ('7a500000-0000-4000-8000-000000000002', '7a200000-0000-4000-8000-000000000002', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001'),
  ('7a500000-0000-4000-8000-000000000003', '7a200000-0000-4000-8000-000000000005', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001'),
  ('7a500000-0000-4000-8000-000000000004', '7a200000-0000-4000-8000-000000000004', '7a300000-0000-4000-8000-000000000002', '7a400000-0000-4000-8000-000000000002');

insert into public.pieces (
  id, title, slug, status, is_visible
) values
  ('7a600000-0000-4000-8000-000000000001', 'Revision test', 'revision-test', 'ready', true),
  ('7a600000-0000-4000-8000-000000000002', 'Foreign score', 'foreign-score', 'ready', true);
insert into public.ensemble_pieces (
  id, ensemble_id, piece_id, status, sort_order
) values
  ('7a700000-0000-4000-8000-000000000001', '7a300000-0000-4000-8000-000000000001', '7a600000-0000-4000-8000-000000000001', 'active', 10),
  ('7a700000-0000-4000-8000-000000000002', '7a300000-0000-4000-8000-000000000002', '7a600000-0000-4000-8000-000000000002', 'active', 10);

set local session_replication_role = replica;
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path, is_sheet_music
) values
  ('7a800000-0000-4000-8000-000000000001', '7a600000-0000-4000-8000-000000000001', 'pdf', 'Revision A', 'annotation/revision-a.pdf', true),
  ('7a800000-0000-4000-8000-000000000002', '7a600000-0000-4000-8000-000000000001', 'pdf', 'Revision B', 'annotation/revision-b.pdf', true),
  ('7a800000-0000-4000-8000-000000000003', '7a600000-0000-4000-8000-000000000002', 'pdf', 'Foreign revision', 'annotation/foreign.pdf', true);
set local session_replication_role = origin;
insert into public.ensemble_piece_file_audiences (
  id, ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope
) values
  ('7a900000-0000-4000-8000-000000000001', '7a300000-0000-4000-8000-000000000001', '7a700000-0000-4000-8000-000000000001', '7a600000-0000-4000-8000-000000000001', '7a800000-0000-4000-8000-000000000001', 'all'),
  ('7a900000-0000-4000-8000-000000000002', '7a300000-0000-4000-8000-000000000001', '7a700000-0000-4000-8000-000000000001', '7a600000-0000-4000-8000-000000000001', '7a800000-0000-4000-8000-000000000002', 'all'),
  ('7a900000-0000-4000-8000-000000000003', '7a300000-0000-4000-8000-000000000002', '7a700000-0000-4000-8000-000000000002', '7a600000-0000-4000-8000-000000000002', '7a800000-0000-4000-8000-000000000003', 'all');

set local session_replication_role = replica;
insert into public.learning_resources (
  id, title, slug, category, resource_type, file_path,
  is_visible
) values
  ('7ad00000-0000-4000-8000-000000000001', 'Visible learning PDF', 'visible-learning-pdf', 'Technique', 'pdf', 'annotation/learning-visible.pdf', true),
  ('7ad00000-0000-4000-8000-000000000002', 'Hidden learning PDF', 'hidden-learning-pdf', 'Technique', 'pdf', 'annotation/learning-hidden.pdf', false),
  ('7ad00000-0000-4000-8000-000000000003', 'Foreign learning PDF', 'foreign-learning-pdf', 'Technique', 'pdf', 'annotation/learning-foreign.pdf', true),
  ('7ad00000-0000-4000-8000-000000000004', 'Visible learning link', 'visible-learning-link', 'Technique', 'external_link', null, true);
set local session_replication_role = origin;
set constraints all immediate;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
insert into public.pdf_annotations (
  id, user_id, piece_file_id, page_number,
  annotation_type, geometry, style
) values (
  '7aa00000-0000-4000-8000-000000000001',
  '7a100000-0000-4000-8000-000000000001',
  '7a800000-0000-4000-8000-000000000001',
  1,
  'pen',
  '{"points":[{"x":0.1,"y":0.2},{"x":0.4,"y":0.5}]}'::jsonb,
  '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
);
do $$
begin
  if (select count(*) from public.pdf_annotations) <> 1 then
    raise exception 'owner could not read its exact annotation';
  end if;
end;
$$;
select 'PDF_ANNOTATIONS|PASS|owner_exact_create_and_read';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.pdf_annotations) then
    raise exception 'member B read member A annotation';
  end if;
  delete from public.pdf_annotations
  where id = '7aa00000-0000-4000-8000-000000000001';
end;
$$;
set local role postgres;
do $$
begin
  if not exists (
    select 1 from public.pdf_annotations
    where id = '7aa00000-0000-4000-8000-000000000001'
  ) then
    raise exception 'member B deleted member A annotation';
  end if;
end;
$$;
select 'PDF_ANNOTATIONS|PASS|cross_user_read_delete_denied';

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.pdf_annotations) then
    raise exception 'admin automatically read member annotation';
  end if;
end;
$$;
select 'PDF_ANNOTATIONS|PASS|admin_not_annotation_supervisor';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  begin
    insert into public.pdf_annotations (
      id, user_id, piece_file_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7aa00000-0000-4000-8000-000000000010',
      '7a100000-0000-4000-8000-000000000001',
      '7a800000-0000-4000-8000-000000000003',
      1, 'pen',
      '{"points":[{"x":0.1,"y":0.2}]}'::jsonb,
      '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
    );
    raise exception 'inaccessible score annotation insert succeeded';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.pdf_annotations (
      id, user_id, piece_file_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7aa00000-0000-4000-8000-000000000011',
      '7a100000-0000-4000-8000-000000000001',
      '7a800000-0000-4000-8000-000000000001',
      1, 'text',
      '{"points":[{"x":0.1,"y":0.2}]}'::jsonb,
      '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
    );
    raise exception 'invalid annotation type succeeded';
  exception when check_violation then null;
  end;

  begin
    insert into public.pdf_annotations (
      id, user_id, piece_file_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7aa00000-0000-4000-8000-000000000012',
      '7a100000-0000-4000-8000-000000000001',
      '7a800000-0000-4000-8000-000000000001',
      1, 'pen',
      '{"points":[]}'::jsonb,
      '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
    );
    raise exception 'empty annotation geometry succeeded';
  exception when check_violation then null;
  end;

  begin
    insert into public.pdf_annotations (
      id, user_id, piece_file_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7aa00000-0000-4000-8000-000000000013',
      '7a100000-0000-4000-8000-000000000001',
      '7a800000-0000-4000-8000-000000000001',
      1, 'pen',
      '{"points":[{"x":1.01,"y":0.2}]}'::jsonb,
      '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
    );
    raise exception 'out-of-range geometry succeeded';
  exception when check_violation then null;
  end;

  begin
    insert into public.pdf_annotations (
      id, user_id, piece_file_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7aa00000-0000-4000-8000-000000000014',
      '7a100000-0000-4000-8000-000000000001',
      '7a800000-0000-4000-8000-000000000001',
      1, 'highlight',
      pg_catalog.jsonb_build_object(
        'points',
        (select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object('x', 0.1, 'y', 0.2)
        ) from pg_catalog.generate_series(1, 4097))
      ),
      '{"color":"#fde047","width":0.018,"opacity":0.35}'::jsonb
    );
    raise exception 'oversized geometry succeeded';
  exception when check_violation then null;
  end;

  if not private.is_valid_pdf_annotation_geometry(
    '{"segments":[{"points":[{"x":0.2,"y":0.3},{"x":0.4,"y":0.3}]},{"points":[{"x":0.3,"y":0.2},{"x":0.3,"y":0.4}]}]}'::jsonb
  ) then
    raise exception 'valid multi-segment geometry rejected';
  end if;

  if private.is_valid_pdf_annotation_geometry(
    '{"segments":[]}'::jsonb
  ) then
    raise exception 'empty segment list succeeded';
  end if;

  if private.is_valid_pdf_annotation_geometry(
    '{"segments":[{"points":[]}]}'::jsonb
  ) then
    raise exception 'empty child segment succeeded';
  end if;

  if private.is_valid_pdf_annotation_geometry(
    pg_catalog.jsonb_build_object(
      'segments',
      (select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'points',
          pg_catalog.jsonb_build_array(
            pg_catalog.jsonb_build_object('x', 0.1, 'y', 0.2)
          )
        )
      ) from pg_catalog.generate_series(1, 17))
    )
  ) then
    raise exception 'oversized segment count succeeded';
  end if;

  if private.is_valid_pdf_annotation_geometry(
    pg_catalog.jsonb_build_object(
      'segments',
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'points',
          (select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object('x', 0.1, 'y', 0.2)
          ) from pg_catalog.generate_series(1, 2049))
        ),
        pg_catalog.jsonb_build_object(
          'points',
          (select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object('x', 0.1, 'y', 0.2)
          ) from pg_catalog.generate_series(1, 2049))
        )
      )
    )
  ) then
    raise exception 'oversized total point count succeeded';
  end if;

  begin
    update public.pdf_annotations
    set page_number = 2
    where id = '7aa00000-0000-4000-8000-000000000001';
    raise exception 'immutable annotation update succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'PDF_ANNOTATIONS|PASS|foreign_file_and_payload_validation';

do $$
begin
  if exists (
    select 1 from public.pdf_annotations
    where piece_file_id = '7a800000-0000-4000-8000-000000000002'
  ) then
    raise exception 'revision A annotation appeared on revision B';
  end if;
end;
$$;
select 'PDF_ANNOTATIONS|PASS|exact_pdf_revision_binding';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000005","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  begin
    insert into public.pdf_annotations (
      id, user_id, piece_file_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7aa00000-0000-4000-8000-000000000020',
      '7a100000-0000-4000-8000-000000000005',
      '7a800000-0000-4000-8000-000000000001',
      1, 'pen',
      '{"points":[{"x":0.1,"y":0.2}]}'::jsonb,
      '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
    );
    raise exception 'guest annotation insert succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'PDF_ANNOTATIONS|PASS|guest_denied';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
delete from public.pdf_annotations
where id = '7aa00000-0000-4000-8000-000000000001';
do $$
begin
  if exists (select 1 from public.pdf_annotations) then
    raise exception 'owner delete did not remove whole stroke';
  end if;
end;
$$;
select 'PDF_ANNOTATIONS|PASS|owner_whole_stroke_delete';

rollback;

do $$
begin
  if exists (
    select 1 from public.choir where id::text like '7a000000-%'
  ) then
    raise exception 'PDF annotation fixture residue survived rollback';
  end if;
end;
$$;
select 'PDF_ANNOTATIONS|PASS|residue_rollback';
