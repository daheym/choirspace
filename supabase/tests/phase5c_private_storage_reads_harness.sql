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
set local statement_timeout = '60s';

insert into public.ensembles (id, name, status, sort_order) values
  ('5ce00000-0000-4000-8000-00000000000a', 'Phase 5C Ensemble A', 'active', 10),
  ('5ce00000-0000-4000-8000-00000000000b', 'Phase 5C Ensemble B', 'active', 10);
insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('5c100000-0000-4000-8000-000000000001', 'phase5c-admin@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('5c100000-0000-4000-8000-000000000002', 'phase5c-owner@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('5c100000-0000-4000-8000-000000000003', 'phase5c-member@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('5c100000-0000-4000-8000-000000000004', 'phase5c-guest@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('5c100000-0000-4000-8000-000000000005', 'phase5c-expired@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('5c100000-0000-4000-8000-000000000006', 'phase5c-inactive@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());
delete from public.organization_memberships
where user_id::text like '5c100000-%';
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  guest_can_view_sheet_music, guest_access_expires_at, approved_at,
  onboarding_method, account_setup_status
) values
  ('5c110000-0000-4000-8000-00000000000a', '5c100000-0000-4000-8000-000000000001', 'phase5c-admin@example.invalid', 'Admin A', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),

  ('5c110000-0000-4000-8000-00000000001a', '5c100000-0000-4000-8000-000000000002', 'phase5c-owner@example.invalid', 'Owner A', 'owner', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5c110000-0000-4000-8000-00000000002a', '5c100000-0000-4000-8000-000000000003', 'phase5c-member@example.invalid', 'Member A', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5c110000-0000-4000-8000-00000000003a', '5c100000-0000-4000-8000-000000000004', 'phase5c-guest@example.invalid', 'Guest A', 'guest', 'active', true, now() + interval '1 day', now(), 'admin_created', 'ready'),
  ('5c110000-0000-4000-8000-00000000004a', '5c100000-0000-4000-8000-000000000005', 'phase5c-expired@example.invalid', 'Expired A', 'guest', 'active', true, now() - interval '1 day', now(), 'admin_created', 'ready'),
  ('5c110000-0000-4000-8000-00000000005a', '5c100000-0000-4000-8000-000000000006', 'phase5c-inactive@example.invalid', 'Inactive A', 'member', 'inactive', false, null, now(), 'admin_created', 'ready');
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id
) values
  ('5c120000-0000-4000-8000-00000000002a', '5c110000-0000-4000-8000-00000000002a', '5ce00000-0000-4000-8000-00000000000a'),
  ('5c120000-0000-4000-8000-00000000003a', '5c110000-0000-4000-8000-00000000003a', '5ce00000-0000-4000-8000-00000000000a'),
  ('5c120000-0000-4000-8000-00000000004a', '5c110000-0000-4000-8000-00000000004a', '5ce00000-0000-4000-8000-00000000000a'),
  ('5c120000-0000-4000-8000-00000000005a', '5c110000-0000-4000-8000-00000000005a', '5ce00000-0000-4000-8000-00000000000a');
insert into public.pieces (id, title, slug, category, is_visible) values
  ('5c200000-0000-4000-8000-00000000000a', 'Piece A', 'phase5c-piece-a', 'Canons', true),
  ('5c200000-0000-4000-8000-00000000000b', 'Piece B', 'phase5c-piece-b', 'Canons', true);
insert into public.ensemble_pieces (
  id, ensemble_id, piece_id, status, sort_order
) values
  ('5c220000-0000-4000-8000-00000000000a', '5ce00000-0000-4000-8000-00000000000a', '5c200000-0000-4000-8000-00000000000a', 'active', 10),
  ('5c220000-0000-4000-8000-00000000000b', '5ce00000-0000-4000-8000-00000000000b', '5c200000-0000-4000-8000-00000000000b', 'active', 10);

set local session_replication_role = replica;
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path,
  is_sheet_music
) values
  ('5c300000-0000-4000-8000-00000000000a', '5c200000-0000-4000-8000-00000000000a', 'pdf', 'Piece A', '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-00000000000a/5c400000-0000-4000-8000-00000000000a-score.pdf', true),
  ('5c300000-0000-4000-8000-00000000000b', '5c200000-0000-4000-8000-00000000000b', 'pdf', 'Piece B', '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000b/files/5c300000-0000-4000-8000-00000000000b/5c400000-0000-4000-8000-00000000000b-score.pdf', true),
  ('5c300000-0000-4000-8000-00000000001a', '5c200000-0000-4000-8000-00000000000a', 'audio', 'Legacy A', 'pieces/phase5c-piece-a/audio/1700000000000-5c400000-0000-4000-8000-00000000001a-legacy.mp3', false),
  ('5c300000-0000-4000-8000-00000000001b', '5c200000-0000-4000-8000-00000000000b', 'audio', 'Legacy B', 'pieces/phase5c-piece-b/audio/1700000000000-5c400000-0000-4000-8000-00000000001b-legacy.mp3', false),
  ('5c300000-0000-4000-8000-00000000009a', '5c200000-0000-4000-8000-00000000000a', 'pdf', 'Corrupted A to B key', '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000b/files/5c300000-0000-4000-8000-00000000000b/5c400000-0000-4000-8000-00000000000b-score.pdf', true);
set local session_replication_role = origin;

insert into public.ensemble_piece_file_audiences (
  id, ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope
) values
  ('5c320000-0000-4000-8000-00000000000a', '5ce00000-0000-4000-8000-00000000000a', '5c220000-0000-4000-8000-00000000000a', '5c200000-0000-4000-8000-00000000000a', '5c300000-0000-4000-8000-00000000000a', 'all'),
  ('5c320000-0000-4000-8000-00000000000b', '5ce00000-0000-4000-8000-00000000000b', '5c220000-0000-4000-8000-00000000000b', '5c200000-0000-4000-8000-00000000000b', '5c300000-0000-4000-8000-00000000000b', 'all'),
  ('5c320000-0000-4000-8000-00000000001a', '5ce00000-0000-4000-8000-00000000000a', '5c220000-0000-4000-8000-00000000000a', '5c200000-0000-4000-8000-00000000000a', '5c300000-0000-4000-8000-00000000001a', 'all'),
  ('5c320000-0000-4000-8000-00000000001b', '5ce00000-0000-4000-8000-00000000000b', '5c220000-0000-4000-8000-00000000000b', '5c200000-0000-4000-8000-00000000000b', '5c300000-0000-4000-8000-00000000001b', 'all'),
  ('5c320000-0000-4000-8000-00000000009a', '5ce00000-0000-4000-8000-00000000000a', '5c220000-0000-4000-8000-00000000000a', '5c200000-0000-4000-8000-00000000000a', '5c300000-0000-4000-8000-00000000009a', 'all');

insert into private.storage_object_bindings (
  bucket_id, object_name, resource_kind, resource_id,
  reservation_token, reserved_by, state, expires_at, finalized_at,
  object_size_bytes, is_legacy
) values
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-00000000000a/5c400000-0000-4000-8000-00000000000a-score.pdf', 'piece_file', '5c300000-0000-4000-8000-00000000000a', '5c500000-0000-4000-8000-00000000000a', '5c100000-0000-4000-8000-000000000001', 'finalized', now() + interval '1 hour', now(), 100, false),
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000b/files/5c300000-0000-4000-8000-00000000000b/5c400000-0000-4000-8000-00000000000b-score.pdf', 'piece_file', '5c300000-0000-4000-8000-00000000000b', '5c500000-0000-4000-8000-00000000000b', '5c100000-0000-4000-8000-000000000001', 'finalized', now() + interval '1 hour', now(), 100, false),
  ('choir-files', 'pieces/phase5c-piece-a/audio/1700000000000-5c400000-0000-4000-8000-00000000001a-legacy.mp3', 'piece_file', '5c300000-0000-4000-8000-00000000001a', null, null, 'finalized', null, now(), null, true),
  ('choir-files', 'pieces/phase5c-piece-b/audio/1700000000000-5c400000-0000-4000-8000-00000000001b-legacy.mp3', 'piece_file', '5c300000-0000-4000-8000-00000000001b', null, null, 'finalized', null, now(), null, true),
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-000000000099/5c400000-0000-4000-8000-000000000099-pending.pdf', 'piece_file', null, '5c500000-0000-4000-8000-000000000099', '5c100000-0000-4000-8000-000000000001', 'reserved', now() + interval '1 hour', null, null, false);

select pg_catalog.set_config(
  'request.jwt.claim.sub',
  '5c100000-0000-4000-8000-000000000001',
  true
);

do $$
begin
  execute 'set local role authenticated';
  if not public.authorize_private_storage_read('choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-00000000000a/5c400000-0000-4000-8000-00000000000a-score.pdf',
       'piece_file', '5c300000-0000-4000-8000-00000000000a'
     ) then raise exception '5C-PATH: valid A target denied'; end if;
  if not public.authorize_private_storage_read('choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000b/files/5c300000-0000-4000-8000-00000000000b/5c400000-0000-4000-8000-00000000000b-score.pdf',
       'piece_file', '5c300000-0000-4000-8000-00000000000b'
     ) then raise exception '5C-PATH: valid B target denied'; end if;
  if public.authorize_private_storage_read('choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000b/files/5c300000-0000-4000-8000-00000000000b/5c400000-0000-4000-8000-00000000000b-score.pdf',
       'piece_file', '5c300000-0000-4000-8000-00000000009a'
     ) then raise exception '5C-PATH: corrupted A row authorized binding/key B'; end if;
  if public.authorize_private_storage_read('choir-files',
       '00000000-0000-0000-0000-000000000777/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-00000000000a/5c400000-0000-4000-8000-00000000000a-score.pdf',
       'piece_file', '5c300000-0000-4000-8000-00000000000a'
     ) then raise exception '5C-PATH: foreign path prefix accepted'; end if;
  if not public.authorize_private_storage_read('choir-files',
       'pieces/phase5c-piece-a/audio/1700000000000-5c400000-0000-4000-8000-00000000001a-legacy.mp3',
       'piece_file', '5c300000-0000-4000-8000-00000000001a'
     ) then raise exception '5C-LEGACY: exact A legacy target denied'; end if;
  if public.authorize_private_storage_read('choir-files',
       'pieces/phase5c-piece-b/audio/1700000000000-5c400000-0000-4000-8000-00000000001b-legacy.mp3',
       'piece_file', '5c300000-0000-4000-8000-00000000001a'
     ) then raise exception '5C-LEGACY: substituted B legacy path authorized for A row'; end if;
  if public.authorize_private_storage_read('choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-000000000099/5c400000-0000-4000-8000-000000000099-pending.pdf',
       'piece_file', '5c300000-0000-4000-8000-000000000099'
     ) then raise exception '5C-LIFECYCLE: pending binding authorized'; end if;
  if public.authorize_private_storage_read('choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-00000000000a/5c400000-0000-4000-8000-00000000000a-score.pdf',
       'learning_resource_pdf', '5c300000-0000-4000-8000-00000000000a'
     ) then raise exception '5C-KIND: resource-kind mismatch authorized'; end if;
  execute 'reset role';
exception when others then execute 'reset role'; raise;
end;
$$;

do $$
declare
  actor uuid;
  expected boolean;
  actual boolean;
begin
  for actor, expected in
    select * from (values
      ('5c100000-0000-4000-8000-000000000002'::uuid, true),
      ('5c100000-0000-4000-8000-000000000003'::uuid, true),
      ('5c100000-0000-4000-8000-000000000004'::uuid, true),
      ('5c100000-0000-4000-8000-000000000005'::uuid, false),
      ('5c100000-0000-4000-8000-000000000006'::uuid, false)
    ) as roles(actor, expected)
  loop
    perform pg_catalog.set_config('request.jwt.claim.sub', actor::text, true);
    execute 'set local role authenticated';
    actual := public.authorize_private_storage_read('choir-files',
      '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-00000000000a/5c400000-0000-4000-8000-00000000000a-score.pdf',
      'piece_file', '5c300000-0000-4000-8000-00000000000a'
    );
    execute 'reset role';
    if actual is distinct from expected then
      raise exception '5C-ROLE: actor % expected %, got %', actor, expected, actual;
    end if;
  end loop;
exception when others then execute 'reset role'; raise;
end;
$$;

do $$
begin
  perform pg_catalog.set_config('request.jwt.claim.sub','5c100000-0000-4000-8000-000000000099',true);
  execute 'set local role authenticated';
  if public.authorize_private_storage_read('choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5c200000-0000-4000-8000-00000000000a/files/5c300000-0000-4000-8000-00000000000a/5c400000-0000-4000-8000-00000000000a-score.pdf',
       'piece_file', '5c300000-0000-4000-8000-00000000000a'
     ) then raise exception '5C-ACTIVE: outsider retained read authorization'; end if;
  execute 'reset role';
exception when others then execute 'reset role'; raise;
end;
$$;

select 'PHASE5C_STORAGE|PASS|finalized binding resource/path';
select 'PHASE5C_STORAGE|PASS|invalid prefix and resource substitution rejected';
select 'PHASE5C_STORAGE|PASS|legacy exact path and substitution denial';
select 'PHASE5C_STORAGE|PASS|pending kind mismatch outsider denial';
select 'PHASE5C_STORAGE|PASS|owner admin member guest expiry membership roles';
select 'PHASE5C_STORAGE|ROLLBACK|all fixtures are transaction-local';

rollback;
