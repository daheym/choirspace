-- Phase 6.5G exact-Ensemble Practice and shared Learning Resource harness.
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
  ('65100000-0000-4000-8000-000000000001', '65g-owner@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('65100000-0000-4000-8000-000000000002', '65g-a1@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('65100000-0000-4000-8000-000000000003', '65g-a2@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('65100000-0000-4000-8000-000000000004', '65g-multi@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('65100000-0000-4000-8000-000000000005', '65g-guest@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('65100000-0000-4000-8000-000000000006', '65g-b-owner@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('65100000-0000-4000-8000-000000000007', '65g-a1-alto@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('65200000-0000-4000-8000-000000000001', '65100000-0000-4000-8000-000000000001', '65g-owner@example.invalid', 'Owner', 'owner', 'active', 'admin_created', 'ready', now()),
  ('65200000-0000-4000-8000-000000000002', '65100000-0000-4000-8000-000000000002', '65g-a1@example.invalid', 'A1 singer', 'member', 'active', 'admin_created', 'ready', now()),
  ('65200000-0000-4000-8000-000000000003', '65100000-0000-4000-8000-000000000003', '65g-a2@example.invalid', 'A2 singer', 'member', 'active', 'admin_created', 'ready', now()),
  ('65200000-0000-4000-8000-000000000004', '65100000-0000-4000-8000-000000000004', '65g-multi@example.invalid', 'Multi singer', 'member', 'active', 'admin_created', 'ready', now()),
  ('65200000-0000-4000-8000-000000000005', '65100000-0000-4000-8000-000000000005', '65g-guest@example.invalid', 'Guest', 'guest', 'active', 'admin_created', 'ready', now()),
  ('65200000-0000-4000-8000-000000000006', '65100000-0000-4000-8000-000000000006', '65g-b-owner@example.invalid', 'Former singer', 'member', 'inactive', 'admin_created', 'ready', now()),
  ('65200000-0000-4000-8000-000000000007', '65100000-0000-4000-8000-000000000007', '65g-a1-alto@example.invalid', 'A1 Alto singer', 'member', 'active', 'admin_created', 'ready', now());

insert into public.ensembles (id, name, status, sort_order) values
  ('65300000-0000-4000-8000-000000000001', 'A1', 'active', 10),
  ('65300000-0000-4000-8000-000000000002', 'A2', 'active', 20),
  ('65300000-0000-4000-8000-000000000003', 'B1', 'active', 10);
insert into public.voice_groups (id, ensemble_id, name, sort_order, is_active) values
  ('65400000-0000-4000-8000-000000000011', '65300000-0000-4000-8000-000000000001', 'Soprano A1', 10, true),
  ('65400000-0000-4000-8000-000000000012', '65300000-0000-4000-8000-000000000001', 'Alto A1', 20, true),
  ('65400000-0000-4000-8000-000000000021', '65300000-0000-4000-8000-000000000002', 'Alto A2', 10, true),
  ('65400000-0000-4000-8000-000000000031', '65300000-0000-4000-8000-000000000003', 'Soprano B1', 10, true);
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('65500000-0000-4000-8000-000000000001', '65200000-0000-4000-8000-000000000002', '65300000-0000-4000-8000-000000000001', '65400000-0000-4000-8000-000000000011'),
  ('65500000-0000-4000-8000-000000000002', '65200000-0000-4000-8000-000000000003', '65300000-0000-4000-8000-000000000002', '65400000-0000-4000-8000-000000000021'),
  ('65500000-0000-4000-8000-000000000003', '65200000-0000-4000-8000-000000000004', '65300000-0000-4000-8000-000000000001', '65400000-0000-4000-8000-000000000011'),
  ('65500000-0000-4000-8000-000000000004', '65200000-0000-4000-8000-000000000004', '65300000-0000-4000-8000-000000000002', '65400000-0000-4000-8000-000000000021'),
  ('65500000-0000-4000-8000-000000000005', '65200000-0000-4000-8000-000000000005', '65300000-0000-4000-8000-000000000001', '65400000-0000-4000-8000-000000000011'),
  ('65500000-0000-4000-8000-000000000006', '65200000-0000-4000-8000-000000000007', '65300000-0000-4000-8000-000000000001', '65400000-0000-4000-8000-000000000012');

insert into public.pieces (id, title, slug, status, is_visible) values
  ('65600000-0000-4000-8000-000000000001', 'Shared Piece', 'shared-piece', 'ready', true),
  ('65600000-0000-4000-8000-000000000002', 'A1 Piece', 'a1-piece', 'ready', true),
  ('65600000-0000-4000-8000-000000000003', 'A2 Piece', 'a2-piece', 'ready', true),
  ('65600000-0000-4000-8000-000000000004', 'B Piece', 'b-piece', 'ready', true);
insert into public.ensemble_pieces (id, ensemble_id, piece_id, status) values
  ('65700000-0000-4000-8000-000000000001', '65300000-0000-4000-8000-000000000001', '65600000-0000-4000-8000-000000000001', 'active'),
  ('65700000-0000-4000-8000-000000000002', '65300000-0000-4000-8000-000000000002', '65600000-0000-4000-8000-000000000001', 'active'),
  ('65700000-0000-4000-8000-000000000003', '65300000-0000-4000-8000-000000000001', '65600000-0000-4000-8000-000000000002', 'active'),
  ('65700000-0000-4000-8000-000000000004', '65300000-0000-4000-8000-000000000002', '65600000-0000-4000-8000-000000000003', 'active'),
  ('65700000-0000-4000-8000-000000000005', '65300000-0000-4000-8000-000000000003', '65600000-0000-4000-8000-000000000004', 'active');
insert into public.rehearsals (id, ensemble_id, starts_at, type) values
  ('65800000-0000-4000-8000-000000000001', '65300000-0000-4000-8000-000000000001', now() + interval '7 days', 'regular'),
  ('65800000-0000-4000-8000-000000000002', '65300000-0000-4000-8000-000000000002', now() + interval '8 days', 'regular');
insert into public.practice_sections (
  id, piece_id, title, start_measure, end_measure, is_active
) values
  ('65900000-0000-4000-8000-000000000001', '65600000-0000-4000-8000-000000000001', 'Shared bars', 12, 18, true);
insert into public.learning_resources (id, title, slug, category, resource_type, is_visible) values
  ('65a00000-0000-4000-8000-000000000001', 'Shared warm-up', 'shared-warm-up', 'technique', 'article', true);

insert into public.practice_assignments (
  id, ensemble_id, piece_id, rehearsal_id, title,
  audience_scope, is_active
) values
  ('65b00000-0000-4000-8000-000000000001', '65300000-0000-4000-8000-000000000001', '65600000-0000-4000-8000-000000000001', '65800000-0000-4000-8000-000000000001', 'A1 all', 'all', true),
  ('65b00000-0000-4000-8000-000000000002', '65300000-0000-4000-8000-000000000001', '65600000-0000-4000-8000-000000000002', null, 'A1 soprano', 'selected', true),
  ('65b00000-0000-4000-8000-000000000003', '65300000-0000-4000-8000-000000000001', '65600000-0000-4000-8000-000000000002', null, 'A1 alto', 'selected', true),
  ('65b00000-0000-4000-8000-000000000004', '65300000-0000-4000-8000-000000000002', '65600000-0000-4000-8000-000000000001', '65800000-0000-4000-8000-000000000002', 'A2 alto', 'selected', true);
insert into public.practice_assignment_voice_groups (ensemble_id, practice_assignment_id, voice_group_id
) values
  ('65300000-0000-4000-8000-000000000001', '65b00000-0000-4000-8000-000000000002', '65400000-0000-4000-8000-000000000011'),
  ('65300000-0000-4000-8000-000000000001', '65b00000-0000-4000-8000-000000000003', '65400000-0000-4000-8000-000000000012'),
  ('65300000-0000-4000-8000-000000000002', '65b00000-0000-4000-8000-000000000004', '65400000-0000-4000-8000-000000000021');
update public.practice_assignments
set due_at = now() - interval '29 days'
where id = '65b00000-0000-4000-8000-000000000002';
update public.practice_assignments
set due_at = now() + interval '30 days'
where id = '65b00000-0000-4000-8000-000000000001';
set constraints all immediate;

do $$
begin
  begin
    insert into public.practice_assignments (ensemble_id, piece_id, title)
    values ('65300000-0000-4000-8000-000000000001', '65600000-0000-4000-8000-000000000003', 'Wrong Piece');
    raise exception 'cross-Ensemble Piece reference succeeded';
  exception when foreign_key_violation or check_violation then null;
  end;
  begin
    insert into public.practice_assignments (ensemble_id, rehearsal_id, title)
    values ('65300000-0000-4000-8000-000000000001', '65800000-0000-4000-8000-000000000002', 'Wrong Rehearsal');
    raise exception 'cross-Ensemble Rehearsal reference succeeded';
  exception when foreign_key_violation or check_violation then null;
  end;
  begin
    insert into public.practice_assignments (ensemble_id, title)
    values ('65300000-0000-4000-8000-000000000099', 'Unknown Ensemble');
    raise exception 'Unknown Ensemble reference succeeded';
  exception when foreign_key_violation or check_violation then null;
  end;
  begin
    insert into public.practice_assignment_voice_groups (ensemble_id, practice_assignment_id, voice_group_id
    ) values (
      '65300000-0000-4000-8000-000000000001',
      '65b00000-0000-4000-8000-000000000002',
      '65400000-0000-4000-8000-000000000021'
    );
    set constraints all immediate;
    raise exception 'cross-Ensemble Voice Group reference succeeded';
  exception when foreign_key_violation or check_violation then null;
  end;
end;
$$;
select 'PHASE6_5G|PASS|same_ensemble_and_inactive_member_integrity';
set constraints all deferred;

select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.set_ensemble_practice_section_audiences(
  '65600000-0000-4000-8000-000000000001',
  '65900000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'ensemble_id', '65300000-0000-4000-8000-000000000001',
      'audience_scope', 'selected',
      'voice_group_ids', pg_catalog.jsonb_build_array('65400000-0000-4000-8000-000000000011')
    ),
    pg_catalog.jsonb_build_object(
      'ensemble_id', '65300000-0000-4000-8000-000000000002',
      'audience_scope', 'all',
      'voice_group_ids', '[]'::jsonb
    )
  )
);
select 'PHASE6_5G|PASS|manual_passage_per_ensemble_audience_saved';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.set_ensemble_practice_section_audiences(
      '65600000-0000-4000-8000-000000000001',
      '65900000-0000-4000-8000-000000000001',
      '[]'::jsonb
    );
    raise exception 'inactive member changed a difficult-passage audience';
  exception when insufficient_privilege then null;
  end;
end $$;
select 'PHASE6_5G|PASS|manual_passage_inactive_member_write_denied';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.practice_assignments) <> 2
     or exists (select 1 from public.practice_assignments where ensemble_id <> '65300000-0000-4000-8000-000000000001') then
    raise exception 'A1 Soprano assignment visibility leaked';
  end if;
  if not exists (
       select 1 from public.practice_assignments
       where id = '65b00000-0000-4000-8000-000000000002'
         and due_at < now()
     )
     or exists (
       select 1 from public.practice_assignments
       where id = '65b00000-0000-4000-8000-000000000003'
     ) then
    raise exception 'A1 Soprano did not see only its selected audience after the due date';
  end if;
  perform public.complete_practice_assignment(
    '65300000-0000-4000-8000-000000000001',
    '65b00000-0000-4000-8000-000000000001'
  );
  if not exists (
    select 1 from public.practice_assignments
    where id = '65b00000-0000-4000-8000-000000000001'
  ) then
    raise exception 'A1 Soprano completed a not-yet-due assignment that should remain visible';
  end if;
  perform public.complete_practice_assignment(
    '65300000-0000-4000-8000-000000000001',
    '65b00000-0000-4000-8000-000000000002'
  );
  if exists (
    select 1 from public.practice_assignments
    where id = '65b00000-0000-4000-8000-000000000002'
  ) then
    raise exception 'A1 Soprano still saw a completed assignment after its due date';
  end if;
  if (select count(*) from public.practice_sections where id = '65900000-0000-4000-8000-000000000001') <> 1
     or (select count(*) from public.learning_resources where id = '65a00000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'shared Section or Learning Resource visibility regressed';
  end if;
  if (select count(*) from public.ensemble_practice_section_audiences
      where practice_section_id = '65900000-0000-4000-8000-000000000001') <> 1
     or exists (
       select 1 from public.ensemble_practice_section_audiences
       where practice_section_id = '65900000-0000-4000-8000-000000000001'
         and ensemble_id <> '65300000-0000-4000-8000-000000000001'
     ) then
    raise exception 'A1 member saw difficult-passage audience metadata for another Ensemble';
  end if;
  begin
    perform public.set_ensemble_practice_section_audiences(
      '65600000-0000-4000-8000-000000000001',
      '65900000-0000-4000-8000-000000000001',
      '[]'::jsonb
    );
    raise exception 'member changed a difficult-passage audience';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.get_visible_ensemble_voice_group_members(
       '65300000-0000-4000-8000-000000000001',
       '65400000-0000-4000-8000-000000000011'
     )) <> 3 then
    raise exception 'exact Ensemble Voice Group directory failed';
  end if;
end $$;
select 'PHASE6_5G|PASS|member_voice_target_shared_section_learning';
select 'PHASE6_5G|PASS|exact_ensemble_passage_audience_metadata';
select 'PHASE6_5G|PASS|selected_assignment_voice_group_and_overdue_visibility';
select 'PHASE6_5G|PASS|completed_assignment_due_cutoff';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.practice_assignments) <> 2
     or not exists (select 1 from public.practice_assignments where id = '65b00000-0000-4000-8000-000000000001')
     or not exists (select 1 from public.practice_assignments where id = '65b00000-0000-4000-8000-000000000003')
     or exists (select 1 from public.practice_assignments where id = '65b00000-0000-4000-8000-000000000002') then
    raise exception 'A1 Alto saw an assignment for a different Voice Group';
  end if;
  if exists (
    select 1 from public.practice_sections
    where id = '65900000-0000-4000-8000-000000000001'
  ) then
    raise exception 'A1 Alto saw an A1 Soprano difficult passage';
  end if;
end $$;
select 'PHASE6_5G|PASS|same_ensemble_opposite_voice_group_denied';
select 'PHASE6_5G|PASS|manual_passage_voice_group_visibility';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.practice_assignments) <> 1
     or not exists (
       select 1 from public.practice_assignments
       where id = '65b00000-0000-4000-8000-000000000004'
         and ensemble_id = '65300000-0000-4000-8000-000000000002'
     )
     or (select count(*) from public.practice_sections where id = '65900000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'A2 Alto assignment targeting or shared Section reuse failed';
  end if;
end $$;
select 'PHASE6_5G|PASS|shared_section_multi_ensemble_targeting';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.practice_assignments) <> 3 then
    raise exception 'multi-Ensemble member union visibility failed';
  end if;
  perform public.complete_practice_assignment(
    '65300000-0000-4000-8000-000000000001',
    '65b00000-0000-4000-8000-000000000001'
  );
  if (select count(*) from public.user_resource_activity where completed_at is not null) <> 1
     or exists (
       select 1 from public.user_resource_activity
       where resource_id = '65b00000-0000-4000-8000-000000000004'
         and completed_at is not null
     ) then
    raise exception 'assignment completion leaked between Ensembles';
  end if;
end $$;
select 'PHASE6_5G|PASS|multi_ensemble_progress_isolation';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if exists (select 1 from public.practice_assignments) then
    raise exception 'Guest gained Practice visibility';
  end if;
  if exists (select 1 from public.practice_sections)
     or private.is_voice_audience_member(
       'all',
       'practice_section',
       '65900000-0000-4000-8000-000000000001'
     ) then
    raise exception 'Guest gained difficult-passage visibility';
  end if;
end $$;
select 'PHASE6_5G|PASS|guest_practice_denied';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$ declare saved uuid; begin
  if (select count(*) from public.ensemble_memberships where organization_membership_id = '65200000-0000-4000-8000-000000000001') <> 0
     or (select count(*) from public.practice_assignments) <> 4 then
    raise exception 'Owner zero-association management read failed';
  end if;
  begin
    perform public.save_practice_assignment_with_loop(
      '65300000-0000-4000-8000-000000000001',
      '65b00000-0000-4000-8000-000000000001', 'A1 all', null, null,
      '65600000-0000-4000-8000-000000000001',
      '65800000-0000-4000-8000-000000000001',
      true, 'all', array[]::uuid[],
      '65900000-0000-4000-8000-000000000001'
    );
    raise exception 'all-member Assignment linked a selected-audience passage';
  exception when check_violation then null;
  end;
  saved := public.save_practice_assignment_with_loop(
    '65300000-0000-4000-8000-000000000001',
    null, 'A1 Soprano loop', null, null,
    '65600000-0000-4000-8000-000000000001', null,
    true, 'selected', array['65400000-0000-4000-8000-000000000011']::uuid[],
    '65900000-0000-4000-8000-000000000001'
  );
  if not exists (
    select 1 from public.practice_assignments
    where id = saved
      and practice_section_id = '65900000-0000-4000-8000-000000000001'
  ) then
    raise exception 'matching Voice Group Assignment loop linkage was not saved';
  end if;
  begin
    perform public.save_practice_assignment_with_loop(
      '65300000-0000-4000-8000-000000000001',
      null, 'A1 Alto loop', null, null,
      '65600000-0000-4000-8000-000000000001', null,
      true, 'selected', array['65400000-0000-4000-8000-000000000012']::uuid[],
      '65900000-0000-4000-8000-000000000001'
    );
    raise exception 'different Voice Group Assignment linked a selected-audience passage';
  exception when check_violation then null;
  end;
  begin
    perform public.save_practice_assignment_with_loop(
      '65300000-0000-4000-8000-000000000001',
      '65b00000-0000-4000-8000-000000000002', 'A1 soprano', null, null,
      '65600000-0000-4000-8000-000000000002', null,
      true, 'selected', array['65400000-0000-4000-8000-000000000011']::uuid[],
      '65900000-0000-4000-8000-000000000001'
    );
    raise exception 'Mismatched Piece passage link succeeded';
  exception when check_violation then null;
  end;
  saved := public.save_practice_assignment_with_loop(
    '65300000-0000-4000-8000-000000000002',
    null, 'Owner-created A2 assignment', null, null,
    '65600000-0000-4000-8000-000000000003',
    '65800000-0000-4000-8000-000000000002',
    true, 'all', array[]::uuid[], null
  );
  if saved is null then raise exception 'Owner control plane save failed'; end if;
end $$;
select 'PHASE6_5G|PASS|owner_zero_association_control_plane';
select 'PHASE6_5G|PASS|assignment_loop_linkage';
select 'PHASE6_5G|PASS|assignment_loop_audience_alignment';

set local role postgres;
update public.ensembles
set status = 'archived'
where id = '65300000-0000-4000-8000-000000000002';
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if exists (
    select 1 from public.practice_assignments
    where ensemble_id = '65300000-0000-4000-8000-000000000002'
  ) then
    raise exception 'archived Ensemble remained visible in the member Practice workspace';
  end if;
end $$;

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"65100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.save_practice_assignment_with_audience(
      '65300000-0000-4000-8000-000000000002',
      null, 'Archived Ensemble write', null, null,
      '65600000-0000-4000-8000-000000000003', null,
      true, 'all', array[]::uuid[]
    );
    raise exception 'archived Ensemble accepted a new Practice Assignment';
  exception when check_violation then null;
  end;
end $$;
select 'PHASE6_5G|PASS|archived_ensemble_write_denied';

set local role postgres;
do $$
declare signature text;
begin
  foreach signature in array array[
    'public.save_practice_assignment_with_audience(uuid,uuid,text,text,timestamptz,uuid,uuid,boolean,text,uuid[])',
    'public.save_practice_assignment_with_loop(uuid,uuid,text,text,timestamptz,uuid,uuid,boolean,text,uuid[],uuid)',
    'public.set_ensemble_practice_section_audiences(uuid,uuid,jsonb)',
    'private.can_read_ensemble_practice_section(uuid,uuid,uuid)',
    'private.get_visible_ensemble_voice_group_members(uuid,uuid)'
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_proc as procedure
      where procedure.oid = signature::regprocedure
        and 'search_path=""' = any(
          coalesce(procedure.proconfig, array[]::text[])
        )
    ) then
      raise exception 'function hardening drift: %', signature;
    end if;
  end loop;
  if pg_catalog.has_function_privilege(
    'anon',
    'public.set_ensemble_practice_section_audiences(uuid,uuid,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'anonymous role retained difficult-passage audience mutation access';
  end if;
end;
$$;
select 'PHASE6_5G|PASS|function_hardening';

rollback;
select 'PHASE6_5G|PASS|residue_rollback';
