-- Focused SELECT-policy equivalence and scale proof. The launcher prepends the
-- shared annotation fixture and its open transaction; every change rolls back.

create function pg_temp.check_annotation_select_rls(ok boolean, label text)
returns text
language plpgsql
as $$
begin
  if ok is distinct from true then
    raise exception 'PDF annotation SELECT RLS test failed: %', label;
  end if;
  return 'ANNOTATION_SELECT_RLS|PASS|' || label;
end;
$$;

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('8a100000-0000-4000-8000-000000000007', 'annotation-guest-no-file@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8a100000-0000-4000-8000-000000000008', 'annotation-guest-expired@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8a100000-0000-4000-8000-000000000009', 'annotation-inactive@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8a100000-0000-4000-8000-000000000010', 'annotation-b-admin@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8a100000-0000-4000-8000-000000000011', 'annotation-b-member@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music,
  guest_access_expires_at, approved_at
) values
  ('8a200000-0000-4000-8000-000000000007', '8a100000-0000-4000-8000-000000000007', 'annotation-guest-no-file@example.invalid', 'Guest no file', 'guest', 'active', 'admin_created', 'ready', false, now() + interval '7 days', now()),
  ('8a200000-0000-4000-8000-000000000008', '8a100000-0000-4000-8000-000000000008', 'annotation-guest-expired@example.invalid', 'Expired Guest', 'guest', 'active', 'admin_created', 'ready', true, now() - interval '1 day', now()),
  ('8a200000-0000-4000-8000-000000000009', '8a100000-0000-4000-8000-000000000009', 'annotation-inactive@example.invalid', 'Inactive member', 'member', 'inactive', 'admin_created', 'ready', false, null, now()),
  ('8a200000-0000-4000-8000-000000000010', '8a100000-0000-4000-8000-000000000010', 'annotation-b-admin@example.invalid', 'Inactive administrator', 'admin', 'inactive', 'admin_created', 'ready', false, null, now()),
  ('8a200000-0000-4000-8000-000000000011', '8a100000-0000-4000-8000-000000000011', 'annotation-b-member@example.invalid', 'Pending singer', 'member', 'pending', 'admin_created', 'ready', false, null, now());

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('8a500000-0000-4000-8000-000000000007', '8a200000-0000-4000-8000-000000000007', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001'),
  ('8a500000-0000-4000-8000-000000000008', '8a200000-0000-4000-8000-000000000008', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001'),
  ('8a500000-0000-4000-8000-000000000009', '8a200000-0000-4000-8000-000000000009', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001'),
  ('8a500000-0000-4000-8000-000000000011', '8a200000-0000-4000-8000-000000000011', '7a300000-0000-4000-8000-000000000002', '7a400000-0000-4000-8000-000000000002');

insert into public.pieces (
  id, title, slug, status, is_visible
) values (
  '8a600000-0000-4000-8000-000000000005',
  'Hidden annotation target',
  'hidden-annotation-target',
  'ready',
  false
);

insert into public.ensemble_pieces (
  id, ensemble_id, piece_id, status, sort_order
) values (
  '8a700000-0000-4000-8000-000000000005',
  '7a300000-0000-4000-8000-000000000001',
  '8a600000-0000-4000-8000-000000000005',
  'active',
  20
);

insert into public.projects (
  id, title, slug, starts_at, is_published
) values (
  '8a750000-0000-4000-8000-000000000001',
  'Published annotation project',
  'published-annotation-project',
  now() + interval '7 days',
  true
);
insert into public.project_ensembles (
  id, project_id, ensemble_id
) values (
  '8a760000-0000-4000-8000-000000000001',
  '8a750000-0000-4000-8000-000000000001',
  '7a300000-0000-4000-8000-000000000001'
);
insert into public.project_pieces (project_id, piece_id)
values (
  '8a750000-0000-4000-8000-000000000001',
  '7a600000-0000-4000-8000-000000000001'
);

set local session_replication_role = replica;
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path,
  is_sheet_music
) values
  ('8a800000-0000-4000-8000-000000000004', '7a600000-0000-4000-8000-000000000001', 'pdf', 'No audience', 'annotation/no-audience.pdf', true),
  ('8a800000-0000-4000-8000-000000000005', '8a600000-0000-4000-8000-000000000005', 'pdf', 'Hidden Piece PDF', 'annotation/hidden-piece.pdf', true),
  ('8a800000-0000-4000-8000-000000000006', '7a600000-0000-4000-8000-000000000001', 'pdf', '155-row target', 'annotation/hot-155.pdf', true),
  ('8a800000-0000-4000-8000-000000000007', '7a600000-0000-4000-8000-000000000001', 'pdf', '1000-row target', 'annotation/scale-1000.pdf', true);
set local session_replication_role = origin;

insert into public.ensemble_piece_file_audiences (
  id, ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope
) values
  ('8a900000-0000-4000-8000-000000000005', '7a300000-0000-4000-8000-000000000001', '8a700000-0000-4000-8000-000000000005', '8a600000-0000-4000-8000-000000000005', '8a800000-0000-4000-8000-000000000005', 'all'),
  ('8a900000-0000-4000-8000-000000000006', '7a300000-0000-4000-8000-000000000001', '7a700000-0000-4000-8000-000000000001', '7a600000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000006', 'all'),
  ('8a900000-0000-4000-8000-000000000007', '7a300000-0000-4000-8000-000000000001', '7a700000-0000-4000-8000-000000000001', '7a600000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000007', 'all');

set local session_replication_role = replica;
insert into public.learning_resources (
  id, title, slug, category, resource_type, file_path,
  is_visible
) values (
  '8ad00000-0000-4000-8000-00000000000b',
  'Deleted annotation target',
  'deleted-annotation-target',
  'Technique',
  'pdf',
  'annotation/deleted-target.pdf',
  true
);
set local session_replication_role = origin;

insert into public.pdf_annotation_layers (
  id, piece_file_id, learning_resource_id, layer_type,
  owner_user_id, created_by_user_id
) values
  ('8ac00000-0000-4000-8000-000000000001', '7a800000-0000-4000-8000-000000000001', null, 'personal', '7a100000-0000-4000-8000-000000000001', '7a100000-0000-4000-8000-000000000001'),
  ('8ac00000-0000-4000-8000-000000000002', '7a800000-0000-4000-8000-000000000001', null, 'personal', '7a100000-0000-4000-8000-000000000002', '7a100000-0000-4000-8000-000000000002'),
  ('8ac00000-0000-4000-8000-000000000003', '7a800000-0000-4000-8000-000000000001', null, 'shared', null, '7a100000-0000-4000-8000-000000000003'),
  ('8ac00000-0000-4000-8000-000000000004', '8a800000-0000-4000-8000-000000000004', null, 'shared', null, '7a100000-0000-4000-8000-000000000003'),
  ('8ac00000-0000-4000-8000-000000000005', '8a800000-0000-4000-8000-000000000005', null, 'shared', null, '7a100000-0000-4000-8000-000000000003'),
  ('8ac00000-0000-4000-8000-000000000006', '7a800000-0000-4000-8000-000000000003', null, 'shared', null, '8a100000-0000-4000-8000-000000000010'),
  ('8ac00000-0000-4000-8000-000000000007', null, '7ad00000-0000-4000-8000-000000000001', 'personal', '7a100000-0000-4000-8000-000000000001', '7a100000-0000-4000-8000-000000000001'),
  ('8ac00000-0000-4000-8000-000000000008', null, '7ad00000-0000-4000-8000-000000000001', 'shared', null, '7a100000-0000-4000-8000-000000000003'),
  ('8ac00000-0000-4000-8000-000000000009', null, '7ad00000-0000-4000-8000-000000000002', 'shared', null, '7a100000-0000-4000-8000-000000000003'),
  ('8ac00000-0000-4000-8000-00000000000a', null, '7ad00000-0000-4000-8000-000000000003', 'shared', null, '8a100000-0000-4000-8000-000000000010'),
  ('8ac00000-0000-4000-8000-00000000000b', null, '8ad00000-0000-4000-8000-00000000000b', 'shared', null, '7a100000-0000-4000-8000-000000000003'),
  ('8ac00000-0000-4000-8000-00000000000c', '8a800000-0000-4000-8000-000000000006', null, 'personal', '7a100000-0000-4000-8000-000000000001', '7a100000-0000-4000-8000-000000000001'),
  ('8ac00000-0000-4000-8000-00000000000d', '8a800000-0000-4000-8000-000000000006', null, 'shared', null, '7a100000-0000-4000-8000-000000000003'),
  ('8ac00000-0000-4000-8000-00000000000e', '8a800000-0000-4000-8000-000000000006', null, 'personal', '7a100000-0000-4000-8000-000000000002', '7a100000-0000-4000-8000-000000000002'),
  ('8ac00000-0000-4000-8000-00000000000f', '8a800000-0000-4000-8000-000000000007', null, 'personal', '7a100000-0000-4000-8000-000000000001', '7a100000-0000-4000-8000-000000000001'),
  ('8ac00000-0000-4000-8000-000000000010', '8a800000-0000-4000-8000-000000000007', null, 'shared', null, '7a100000-0000-4000-8000-000000000003'),
  ('8ac00000-0000-4000-8000-000000000011', '8a800000-0000-4000-8000-000000000007', null, 'personal', '7a100000-0000-4000-8000-000000000002', '7a100000-0000-4000-8000-000000000002');

create temporary table sentinel_annotations (
  id uuid primary key,
  case_name text not null
) on commit drop;

insert into sentinel_annotations values
  ('8aa00000-0000-4000-8000-000000000001', 'own_personal_accessible_file'),
  ('8aa00000-0000-4000-8000-000000000002', 'other_private_layer'),
  ('8aa00000-0000-4000-8000-000000000003', 'shared_accessible_file'),
  ('8aa00000-0000-4000-8000-000000000004', 'shared_inaccessible_file'),
  ('8aa00000-0000-4000-8000-000000000005', 'shared_hidden_piece'),
  ('8aa00000-0000-4000-8000-000000000006', 'wrong_organization_shared'),
  ('8aa00000-0000-4000-8000-000000000007', 'learning_personal'),
  ('8aa00000-0000-4000-8000-000000000008', 'learning_shared'),
  ('8aa00000-0000-4000-8000-000000000009', 'learning_hidden'),
  ('8aa00000-0000-4000-8000-00000000000a', 'learning_wrong_organization');

insert into public.pdf_annotations (
  id, layer_id, user_id, piece_file_id,
  learning_resource_id, page_number, annotation_type, geometry, style
) values
  ('8aa00000-0000-4000-8000-000000000001', '8ac00000-0000-4000-8000-000000000001', '7a100000-0000-4000-8000-000000000001', '7a800000-0000-4000-8000-000000000001', null, 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#0f172a","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-000000000002', '8ac00000-0000-4000-8000-000000000002', '7a100000-0000-4000-8000-000000000002', '7a800000-0000-4000-8000-000000000001', null, 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#0f172a","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-000000000003', '8ac00000-0000-4000-8000-000000000003', null, '7a800000-0000-4000-8000-000000000001', null, 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#878b95","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-000000000004', '8ac00000-0000-4000-8000-000000000004', null, '8a800000-0000-4000-8000-000000000004', null, 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#878b95","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-000000000005', '8ac00000-0000-4000-8000-000000000005', null, '8a800000-0000-4000-8000-000000000005', null, 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#878b95","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-000000000006', '8ac00000-0000-4000-8000-000000000006', null, '7a800000-0000-4000-8000-000000000003', null, 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#878b95","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-000000000007', '8ac00000-0000-4000-8000-000000000007', '7a100000-0000-4000-8000-000000000001', null, '7ad00000-0000-4000-8000-000000000001', 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#0f172a","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-000000000008', '8ac00000-0000-4000-8000-000000000008', null, null, '7ad00000-0000-4000-8000-000000000001', 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#878b95","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-000000000009', '8ac00000-0000-4000-8000-000000000009', null, null, '7ad00000-0000-4000-8000-000000000002', 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#878b95","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-00000000000a', '8ac00000-0000-4000-8000-00000000000a', null, null, '7ad00000-0000-4000-8000-000000000003', 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#878b95","width":0.004,"opacity":1}'),
  ('8aa00000-0000-4000-8000-00000000000b', '8ac00000-0000-4000-8000-00000000000b', null, null, '8ad00000-0000-4000-8000-00000000000b', 1, 'pen', '{"points":[{"x":0.1,"y":0.2}]}', '{"color":"#878b95","width":0.004,"opacity":1}');

-- The target FK cascade must remove both the layer and its annotation.
delete from public.learning_resources
where id = '8ad00000-0000-4000-8000-00000000000b';
select pg_temp.check_annotation_select_rls(
  not exists (
    select 1 from public.pdf_annotations
    where id = '8aa00000-0000-4000-8000-00000000000b'
  ) and not exists (
    select 1 from public.pdf_annotation_layers
    where id = '8ac00000-0000-4000-8000-00000000000b'
  ),
  'deleted_target_cascades_closed'
);

do $$
begin
  begin
    insert into public.pdf_annotation_layers (piece_file_id, learning_resource_id, layer_type,
      created_by_user_id
    ) values (
      '7a800000-0000-4000-8000-000000000001',
      '7ad00000-0000-4000-8000-000000000001',
      'shared',
      '7a100000-0000-4000-8000-000000000003'
    );
    raise exception 'Layer accepted two target types';
  exception when check_violation then null;
  end;

  begin
    insert into public.pdf_annotation_layers (layer_type, created_by_user_id
    ) values (
      'shared',
      '7a100000-0000-4000-8000-000000000003'
    );
    raise exception 'Layer accepted no target';
  exception when check_violation then null;
  end;

  begin
    insert into public.pdf_annotation_layers (learning_resource_id, layer_type, created_by_user_id
    ) values (
      '8ad00000-0000-4000-8000-0000000000ff',
      'shared',
      '7a100000-0000-4000-8000-000000000003'
    );
    raise exception 'Layer accepted a missing target';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.pdf_annotations (
      id, layer_id, user_id, piece_file_id, page_number,
      annotation_type, geometry, style
    ) values (
      '8aa00000-0000-4000-8000-00000000000c',
      '8ac00000-0000-4000-8000-000000000006',
      null,
      '7a800000-0000-4000-8000-000000000001',
      1,
      'pen',
      '{"points":[{"x":0.1,"y":0.2}]}',
      '{"color":"#878b95","width":0.004,"opacity":1}'
    );
    raise exception 'Annotation accepted a layer for a different file';
  exception when check_violation or foreign_key_violation then null;
  end;
end;
$$;
select pg_temp.check_annotation_select_rls(
  true,
  'exclusive_targets_and_wrong_file_binding_rejected'
);

-- Hot target: 100 caller-owned + 55 shared rows are readable; 25 rows in a
-- second member's private layer remain candidates but are denied.
insert into public.pdf_annotations (
  id, layer_id, user_id, piece_file_id, page_number,
  annotation_type, geometry, style
)
select
  pg_catalog.md5('annotation-hot-owner-' || series.value)::uuid,
  '8ac00000-0000-4000-8000-00000000000c'::uuid,
  '7a100000-0000-4000-8000-000000000001'::uuid,
  '8a800000-0000-4000-8000-000000000006'::uuid,
  1 + (series.value % 12),
  'pen',
  '{"points":[{"x":0.1,"y":0.2}]}'::jsonb,
  '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
 from pg_catalog.generate_series(1, 100) as series(value)
union all
select
  pg_catalog.md5('annotation-hot-shared-' || series.value)::uuid,
  '8ac00000-0000-4000-8000-00000000000d',
  null,
  '8a800000-0000-4000-8000-000000000006',
  1 + (series.value % 12),
  'pen',
  '{"points":[{"x":0.1,"y":0.2}]}',
  '{"color":"#878b95","width":0.004,"opacity":1}'
from pg_catalog.generate_series(1, 55) as series(value)
union all
select
  pg_catalog.md5('annotation-hot-other-' || series.value)::uuid,
  '8ac00000-0000-4000-8000-00000000000e',
  '7a100000-0000-4000-8000-000000000002',
  '8a800000-0000-4000-8000-000000000006',
  1 + (series.value % 12),
  'pen',
  '{"points":[{"x":0.1,"y":0.2}]}'::jsonb,
  '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
from pg_catalog.generate_series(1, 25) as series(value);

-- Scaling target: 600 caller-owned + 400 shared rows are readable; 100 rows
-- in a second member's private layer exercise the denied branch.
insert into public.pdf_annotations (
  id, layer_id, user_id, piece_file_id, page_number,
  annotation_type, geometry, style
)
select
  pg_catalog.md5('annotation-scale-owner-' || series.value)::uuid,
  '8ac00000-0000-4000-8000-00000000000f'::uuid,
  '7a100000-0000-4000-8000-000000000001'::uuid,
  '8a800000-0000-4000-8000-000000000007'::uuid,
  1 + (series.value % 24),
  'pen',
  '{"points":[{"x":0.1,"y":0.2}]}'::jsonb,
  '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
 from pg_catalog.generate_series(1, 600) as series(value)
union all
select
  pg_catalog.md5('annotation-scale-shared-' || series.value)::uuid,
  '8ac00000-0000-4000-8000-000000000010',
  null,
  '8a800000-0000-4000-8000-000000000007',
  1 + (series.value % 24),
  'pen',
  '{"points":[{"x":0.1,"y":0.2}]}',
  '{"color":"#878b95","width":0.004,"opacity":1}'
from pg_catalog.generate_series(1, 400) as series(value)
union all
select
  pg_catalog.md5('annotation-scale-other-' || series.value)::uuid,
  '8ac00000-0000-4000-8000-000000000011',
  '7a100000-0000-4000-8000-000000000002',
  '8a800000-0000-4000-8000-000000000007',
  1 + (series.value % 24),
  'pen',
  '{"points":[{"x":0.1,"y":0.2}]}',
  '{"color":"#0f172a","width":0.004,"opacity":1}'
from pg_catalog.generate_series(1, 100) as series(value);

create temporary table annotation_rls_personas (
  persona text primary key,
  user_id uuid not null
) on commit drop;
insert into annotation_rls_personas values
  ('choir_admin', '7a100000-0000-4000-8000-000000000003'),
  ('choir_member_layer_owner', '7a100000-0000-4000-8000-000000000001'),
  ('choir_other_member', '7a100000-0000-4000-8000-000000000002'),
  ('choir_owner', '7a100000-0000-4000-8000-000000000006'),
  ('choir_guest_document_allowed', '7a100000-0000-4000-8000-000000000005'),
  ('choir_guest_document_denied', '8a100000-0000-4000-8000-000000000007'),
  ('choir_expired_guest', '8a100000-0000-4000-8000-000000000008'),
  ('choir_inactive_member', '8a100000-0000-4000-8000-000000000009'),
  ('inactive_admin', '8a100000-0000-4000-8000-000000000010'),
  ('pending_member', '8a100000-0000-4000-8000-000000000011');

create temporary table expected_annotation_visibility (
  persona text not null,
  annotation_id uuid not null,
  primary key (persona, annotation_id)
) on commit drop;
insert into expected_annotation_visibility values
  ('choir_admin', '8aa00000-0000-4000-8000-000000000003'),
  ('choir_admin', '8aa00000-0000-4000-8000-000000000004'),
  ('choir_admin', '8aa00000-0000-4000-8000-000000000005'),
  ('choir_admin', '8aa00000-0000-4000-8000-000000000008'),
  ('choir_member_layer_owner', '8aa00000-0000-4000-8000-000000000001'),
  ('choir_member_layer_owner', '8aa00000-0000-4000-8000-000000000003'),
  ('choir_member_layer_owner', '8aa00000-0000-4000-8000-000000000007'),
  ('choir_member_layer_owner', '8aa00000-0000-4000-8000-000000000008'),
  ('choir_other_member', '8aa00000-0000-4000-8000-000000000002'),
  ('choir_other_member', '8aa00000-0000-4000-8000-000000000003'),
  ('choir_other_member', '8aa00000-0000-4000-8000-000000000008'),
  ('choir_owner', '8aa00000-0000-4000-8000-000000000003'),
  ('choir_owner', '8aa00000-0000-4000-8000-000000000004'),
  ('choir_owner', '8aa00000-0000-4000-8000-000000000005'),
  ('choir_owner', '8aa00000-0000-4000-8000-000000000008'),
  ('choir_owner', '8aa00000-0000-4000-8000-000000000006'),
  ('choir_owner', '8aa00000-0000-4000-8000-00000000000a'),
  ('choir_admin', '8aa00000-0000-4000-8000-000000000006'),
  ('choir_admin', '8aa00000-0000-4000-8000-00000000000a'),
  ('choir_member_layer_owner', '8aa00000-0000-4000-8000-00000000000a'),
  ('choir_other_member', '8aa00000-0000-4000-8000-00000000000a');

create temporary table annotation_visibility_results (
  policy_model text not null,
  persona text not null,
  annotation_id uuid not null,
  primary key (policy_model, persona, annotation_id)
) on commit drop;
grant insert, select on annotation_visibility_results to authenticated;

create temporary table annotation_select_policy_snapshot on commit drop as
select pg_catalog.pg_get_expr(policy.polqual, policy.polrelid) as qual
from pg_catalog.pg_policy as policy
where policy.polrelid = 'public.pdf_annotations'::pg_catalog.regclass
  and policy.polname = 'Read authorized layered PDF annotations'
  and policy.polcmd = 'r';

select pg_temp.check_annotation_select_rls(
  (select count(*) = 1 from annotation_select_policy_snapshot),
  'single_select_policy_snapshot'
);

select pg_temp.check_annotation_select_rls(
  exists (
    select 1
    from pg_catalog.pg_class as relation
    where relation.oid = 'public.pdf_annotations'::pg_catalog.regclass
      and relation.relrowsecurity = true
  )
  and (
    select pg_catalog.count(*)
    from pg_catalog.pg_policy as policy
    where policy.polrelid = 'public.pdf_annotations'::pg_catalog.regclass
      and policy.polcmd in ('r', 'a', 'd')
  ) = 3
  and not exists (
    select 1
    from pg_catalog.pg_policy as policy
    where policy.polrelid = 'public.pdf_annotations'::pg_catalog.regclass
      and policy.polcmd = 'w'
  )
  and (
    select pg_catalog.array_agg(
      grant_row.privilege_type::text order by grant_row.privilege_type
    )
    from information_schema.role_table_grants as grant_row
    where grant_row.table_schema = 'public'
      and grant_row.table_name = 'pdf_annotations'
      and grant_row.grantee = 'authenticated'
  ) = array['DELETE', 'INSERT', 'SELECT']::text[]
  and not exists (
    select 1
    from information_schema.role_table_grants as grant_row
    where grant_row.table_schema = 'public'
      and grant_row.table_name = 'pdf_annotations'
      and grant_row.grantee in ('anon', 'service_role')
  )
  and exists (
    select 1
    from pg_catalog.pg_proc as function_row
    where function_row.oid =
      'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
      and function_row.prosecdef = false
      and function_row.provolatile = 'v'
      and function_row.proconfig @> array['search_path=""']::text[]
  )
  and pg_catalog.has_function_privilege(
    'authenticated',
    'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure,
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'anon',
    'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure,
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'service_role',
    'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure,
    'EXECUTE'
  ),
  'rls_grants_write_policies_and_helper_contract_unchanged'
);

create procedure pg_temp.capture_annotation_visibility(policy_model text)
language plpgsql
security invoker
as $$
declare
  actor record;
begin
  for actor in
    select persona, user_id from annotation_rls_personas order by persona
  loop
    perform pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object(
        'sub', actor.user_id,
        'role', 'authenticated'
      )::text,
      true
    );
    execute 'set local role authenticated';
    execute pg_catalog.format(
      'insert into pg_temp.annotation_visibility_results '
      || '(policy_model, persona, annotation_id) '
      || 'select %L, %L, annotation.id '
      || 'from public.pdf_annotations as annotation',
      policy_model,
      actor.persona
    );
    execute 'set local role postgres';
  end loop;
end;
$$;

alter policy "Read authorized layered PDF annotations"
on public.pdf_annotations
using (private.can_read_pdf_annotation_layer(layer_id));

call pg_temp.capture_annotation_visibility('legacy');

do $$
declare
  saved_qual text;
begin
  select qual into strict saved_qual
  from annotation_select_policy_snapshot;
  execute pg_catalog.format(
    'alter policy %I on public.pdf_annotations using (%s)',
    'Read authorized layered PDF annotations',
    saved_qual
  );
end;
$$;

call pg_temp.capture_annotation_visibility('set_based');

select pg_temp.check_annotation_select_rls(
  not exists (
    (
      select persona, annotation_id
      from annotation_visibility_results
      where policy_model = 'legacy'
      except
      select persona, annotation_id
      from annotation_visibility_results
      where policy_model = 'set_based'
    )
    union all
    (
      select persona, annotation_id
      from annotation_visibility_results
      where policy_model = 'set_based'
      except
      select persona, annotation_id
      from annotation_visibility_results
      where policy_model = 'legacy'
    )
  ),
  'legacy_and_set_based_annotation_id_sets_match'
);

select pg_temp.check_annotation_select_rls(
  not exists (
    (
      select result.persona, result.annotation_id
      from annotation_visibility_results as result
      join sentinel_annotations as sentinel
        on sentinel.id = result.annotation_id
      where result.policy_model = 'set_based'
      except
      select persona, annotation_id
      from expected_annotation_visibility
    )
    union all
    (
      select persona, annotation_id
      from expected_annotation_visibility
      except
      select result.persona, result.annotation_id
      from annotation_visibility_results as result
      join sentinel_annotations as sentinel
        on sentinel.id = result.annotation_id
      where result.policy_model = 'set_based'
    )
  ),
  'persona_target_and_role_matrix_exact'
);

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000005","role":"authenticated"}',
  true
);
set local role authenticated;
select pg_temp.check_annotation_select_rls(
  exists (
    select 1 from public.piece_files
    where id = '7a800000-0000-4000-8000-000000000001'
  ) and not exists (
    select 1 from public.pdf_annotation_layers
  ) and not exists (
    select 1 from public.pdf_annotations
  ),
  'document_allowed_guest_still_denied_annotations'
);
set local role postgres;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8a100000-0000-4000-8000-000000000007","role":"authenticated"}',
  true
);
set local role authenticated;
select pg_temp.check_annotation_select_rls(
  not exists (
    select 1 from public.piece_files
    where id = '7a800000-0000-4000-8000-000000000001'
  ) and not exists (
    select 1 from public.pdf_annotation_layers
  ) and not exists (
    select 1 from public.pdf_annotations
  ),
  'document_denied_guest_denied_annotations'
);
set local role postgres;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8a100000-0000-4000-8000-000000000008","role":"authenticated"}',
  true
);
set local role authenticated;
select pg_temp.check_annotation_select_rls(
  not exists (
    select 1 from public.piece_files
    where id = '7a800000-0000-4000-8000-000000000001'
  ) and not exists (
    select 1 from public.pdf_annotation_layers
  ) and not exists (
    select 1 from public.pdf_annotations
  ),
  'expired_guest_denied_annotations'
);
set local role postgres;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8a100000-0000-4000-8000-000000000009","role":"authenticated"}',
  true
);
set local role authenticated;
select pg_temp.check_annotation_select_rls(
  not exists (
    select 1 from public.piece_files
    where id = '7a800000-0000-4000-8000-000000000001'
  ) and not exists (
    select 1 from public.pdf_annotation_layers
  ) and not exists (
    select 1 from public.pdf_annotations
  ),
  'inactive_member_denied_annotations'
);
set local role postgres;

-- Inactive and pending callers' identifier probes must fail
-- closed, including callers who know the UUIDs in advance.
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8a100000-0000-4000-8000-000000000010","role":"authenticated"}',
  true
);
set local role authenticated;
select pg_temp.check_annotation_select_rls(
  not exists (
    select 1 from public.pdf_annotations
    where id = '8aa00000-0000-4000-8000-000000000003'
  ) and not exists (
    select 1 from public.pdf_annotations
    where layer_id = '8ac00000-0000-4000-8000-000000000003'
  ) and not exists (
    select 1 from public.pdf_annotation_layers
    where id = '8ac00000-0000-4000-8000-000000000003'
  ) and not exists (
    select 1 from public.piece_files
    where id = '7a800000-0000-4000-8000-000000000001'
  ) and not exists (
    select 1 from public.pieces
    where id = '7a600000-0000-4000-8000-000000000001'
  ) and not exists (
    select 1 from public.learning_resources
    where id = '7ad00000-0000-4000-8000-000000000001'
  ),
  'inactive_admin_uuid_probes_denied'
);
set local role postgres;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"8a100000-0000-4000-8000-000000000011","role":"authenticated"}',
  true
);
set local role authenticated;
select pg_temp.check_annotation_select_rls(
  not exists (
    select 1 from public.pdf_annotations
    where id = '8aa00000-0000-4000-8000-000000000003'
  ) and not exists (
    select 1 from public.pdf_annotation_layers
    where id = '8ac00000-0000-4000-8000-000000000003'
  ) and not exists (
    select 1 from public.piece_files
    where id = '7a800000-0000-4000-8000-000000000001'
  ) and not exists (
    select 1 from public.pieces
    where id = '7a600000-0000-4000-8000-000000000001'
  ) and not exists (
    select 1 from public.learning_resources
    where id = '7ad00000-0000-4000-8000-000000000001'
  ),
  'pending_member_uuid_probes_denied'
);
set local role postgres;

-- Confirm that the compatibility path still serves the first legacy insert.
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
with inserted as (
  insert into public.pdf_annotations (
    id, user_id, piece_file_id, page_number,
    annotation_type, geometry, style
  ) values (
    '8aa00000-0000-4000-8000-00000000000d',
    '7a100000-0000-4000-8000-000000000001',
    '7a800000-0000-4000-8000-000000000002',
    2,
    'pen',
    '{"points":[{"x":0.1,"y":0.2}]}',
    '{"color":"#0f172a","width":0.004,"opacity":1}'
  )
  returning id
)
select pg_temp.check_annotation_select_rls(
  (select count(*) = 1 from inserted),
  'legacy_insert_returning_fallback'
);
set local role postgres;

set local track_functions = 'all';
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

-- Capture safe before plans by temporarily restoring the exact legacy policy.
alter policy "Read authorized layered PDF annotations"
on public.pdf_annotations
using (private.can_read_pdf_annotation_layer(layer_id));

set local role authenticated;
select 'FUNCTION_CALLS|before|155|start|' || coalesce((
  select calls from pg_catalog.pg_stat_xact_user_functions
  where funcid = 'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
), 0);
select 'PLAN_BEGIN|before|155';
explain (analyze, buffers, format json)
select annotation.id
from public.pdf_annotations as annotation
where annotation.piece_file_id = '8a800000-0000-4000-8000-000000000006'
order by annotation.page_number, annotation.created_at, annotation.id;
select 'PLAN_END';
select 'FUNCTION_CALLS|before|155|end|' || coalesce((
  select calls from pg_catalog.pg_stat_xact_user_functions
  where funcid = 'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
), 0);
set local role postgres;

set local role authenticated;
select 'FUNCTION_CALLS|before|1000|start|' || coalesce((
  select calls from pg_catalog.pg_stat_xact_user_functions
  where funcid = 'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
), 0);
select 'PLAN_BEGIN|before|1000';
explain (analyze, buffers, format json)
select annotation.id
from public.pdf_annotations as annotation
where annotation.piece_file_id = '8a800000-0000-4000-8000-000000000007'
order by annotation.page_number, annotation.created_at, annotation.id;
select 'PLAN_END';
select 'FUNCTION_CALLS|before|1000|end|' || coalesce((
  select calls from pg_catalog.pg_stat_xact_user_functions
  where funcid = 'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
), 0);
set local role postgres;

do $$
declare
  saved_qual text;
begin
  select qual into strict saved_qual
  from annotation_select_policy_snapshot;
  execute pg_catalog.format(
    'alter policy %I on public.pdf_annotations using (%s)',
    'Read authorized layered PDF annotations',
    saved_qual
  );
end;
$$;

set local role authenticated;
select 'FUNCTION_CALLS|after|155|start|' || coalesce((
  select calls from pg_catalog.pg_stat_xact_user_functions
  where funcid = 'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
), 0);
select 'PLAN_BEGIN|after|155';
explain (analyze, buffers, format json)
select annotation.id
from public.pdf_annotations as annotation
where annotation.piece_file_id = '8a800000-0000-4000-8000-000000000006'
order by annotation.page_number, annotation.created_at, annotation.id;
select 'PLAN_END';
select 'FUNCTION_CALLS|after|155|end|' || coalesce((
  select calls from pg_catalog.pg_stat_xact_user_functions
  where funcid = 'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
), 0);
set local role postgres;

set local role authenticated;
select 'FUNCTION_CALLS|after|1000|start|' || coalesce((
  select calls from pg_catalog.pg_stat_xact_user_functions
  where funcid = 'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
), 0);
select 'PLAN_BEGIN|after|1000';
explain (analyze, buffers, format json)
select annotation.id
from public.pdf_annotations as annotation
where annotation.piece_file_id = '8a800000-0000-4000-8000-000000000007'
order by annotation.page_number, annotation.created_at, annotation.id;
select 'PLAN_END';
select 'FUNCTION_CALLS|after|1000|end|' || coalesce((
  select calls from pg_catalog.pg_stat_xact_user_functions
  where funcid = 'private.can_read_pdf_annotation_layer(uuid)'::pg_catalog.regprocedure
), 0);
set local role postgres;

select 'POLICY_HASH|' || pg_catalog.md5(
  coalesce(policy.qual, '') || '|' || coalesce(policy.with_check, '')
)
from pg_catalog.pg_policies as policy
where policy.schemaname = 'public'
  and policy.tablename = 'pdf_annotations'
  and policy.policyname = 'Read authorized layered PDF annotations';

set local search_path = public;
select 'POLICY_HASH_PUBLIC|' || pg_catalog.md5(
  coalesce(policy.qual, '') || '|' || coalesce(policy.with_check, '')
)
from pg_catalog.pg_policies as policy
where policy.schemaname = 'public'
  and policy.tablename = 'pdf_annotations'
  and policy.policyname = 'Read authorized layered PDF annotations';

rollback;
