-- Appended to the existing personal harness's transaction/fixture setup by
-- scripts/pdf-annotation-layers-check.mjs. Everything rolls back.
create function pg_temp.check_layer_test(ok boolean, label text) returns text
language plpgsql as $$ begin
  if ok is distinct from true then raise exception 'Layer test failed: %', label; end if;
  return 'LAYERS|PASS|' || label;
end $$;
create function pg_temp.denied_layer_test(statement text) returns boolean
language plpgsql as $$ begin
  execute statement;
  return false;
exception when insufficient_privilege or check_violation or foreign_key_violation then return true;
end $$;

-- Create one personal stroke each, with the legacy API shape, to exercise
-- backwards-compatible attachment and the unchanged personal policies.
select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
with inserted as (
insert into public.pdf_annotations (id,user_id,piece_file_id,page_number,annotation_type,geometry,style)
values ('7ab00000-0000-4000-8000-000000000001','7a100000-0000-4000-8000-000000000001','7a800000-0000-4000-8000-000000000001',1,'pen','{"points":[{"x":0.1,"y":0.2}]}','{"color":"#0f172a","width":0.004,"opacity":1}')
returning id, layer_id
)
select pg_temp.check_layer_test(
  (select count(*) = 1 and bool_and(layer_id is not null) from inserted),
  'legacy_first_stroke_insert_returning'
);
select pg_temp.check_layer_test((select count(*)=1 from public.pdf_annotations), 'member_own_read_write');
reset role;
select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_layer_test((select count(*)=0 from public.pdf_annotation_layers), 'member_cannot_read_other_personal_layer');
insert into public.pdf_annotations (id,user_id,piece_file_id,page_number,annotation_type,geometry,style)
values ('7ab00000-0000-4000-8000-000000000002','7a100000-0000-4000-8000-000000000002','7a800000-0000-4000-8000-000000000001',1,'pen','{"points":[{"x":0.3,"y":0.2}]}','{"color":"#0f172a","width":0.004,"opacity":1}');
reset role;
select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_layer_test((select count(*)=0 from public.pdf_annotations), 'admin_cannot_read_member_strokes');
select pg_temp.check_layer_test((select count(*)=0 from public.pdf_annotation_layers), 'admin_cannot_read_member_layers');
insert into public.pdf_annotations (id,user_id,piece_file_id,page_number,annotation_type,geometry,style)
values ('7ab00000-0000-4000-8000-000000000003','7a100000-0000-4000-8000-000000000003','7a800000-0000-4000-8000-000000000001',1,'pen','{"points":[{"x":0.5,"y":0.2}]}','{"color":"#0f172a","width":0.004,"opacity":1}');
insert into public.pdf_annotation_layers(id,piece_file_id,layer_type,created_by_user_id)
values ('7ac00000-0000-4000-8000-000000000001','7a800000-0000-4000-8000-000000000001','shared','7a100000-0000-4000-8000-000000000003');
insert into public.pdf_annotations (id,layer_id,user_id,piece_file_id,page_number,annotation_type,geometry,style)
values ('7ab00000-0000-4000-8000-000000000004','7ac00000-0000-4000-8000-000000000001',null,'7a800000-0000-4000-8000-000000000001',1,'pen','{"points":[{"x":0.7,"y":0.2}]}','{"color":"#878b95","width":0.004,"opacity":1}');
select pg_temp.check_layer_test((select count(*)=2 from public.pdf_annotations), 'admin_own_and_shared_only');
do $$ begin
  begin
    insert into public.pdf_annotation_layers(piece_file_id,layer_type,created_by_user_id)
    values ('7a800000-0000-4000-8000-000000000001','shared',auth.uid());
    raise exception 'duplicate shared layer accepted';
  exception when unique_violation then null; end;
  begin
    insert into public.pdf_annotation_layers(piece_file_id,layer_type,owner_user_id,created_by_user_id)
    values ('7a800000-0000-4000-8000-000000000001','personal',auth.uid(),auth.uid());
    raise exception 'duplicate personal layer accepted';
  exception when unique_violation then null; end;
end $$;
select pg_temp.check_layer_test(true, 'unique_personal_and_shared_layers');
select pg_temp.check_layer_test(pg_temp.denied_layer_test($q$insert into public.pdf_annotation_layers(piece_file_id,layer_type,created_by_user_id) values ('7a800000-0000-4000-8000-000000000003','shared','7a100000-0000-4000-8000-000000000002')$q$), 'forged_creator_denied');
select pg_temp.check_layer_test(pg_temp.denied_layer_test($q$insert into public.pdf_annotation_layers(piece_file_id,layer_type,created_by_user_id) values ('7a800000-0000-4000-8000-000000000099','shared',auth.uid())$q$), 'unknown_file_binding_denied');
select pg_temp.check_layer_test(pg_temp.denied_layer_test($q$update public.pdf_annotation_layers set layer_type='shared'$q$), 'layers_immutable');
select pg_temp.check_layer_test(pg_temp.denied_layer_test($q$update public.pdf_annotations set geometry='{"points":[{"x":0,"y":0}]}'$q$), 'strokes_immutable');
reset role;

select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_layer_test((select count(*)=2 from public.pdf_annotations), 'member_own_and_shared_only');
select pg_temp.check_layer_test((select count(*)=0 from public.pdf_annotations where piece_file_id='7a800000-0000-4000-8000-000000000002'), 'new_revision_starts_empty');
delete from public.pdf_annotations where id in ('7ab00000-0000-4000-8000-000000000002','7ab00000-0000-4000-8000-000000000004');
delete from public.pdf_annotation_layers where layer_type='shared';
select pg_temp.check_layer_test((select count(*)=1 from public.pdf_annotations where user_id is null), 'member_shared_delete_denied');
select pg_temp.check_layer_test(pg_temp.denied_layer_test($q$insert into public.pdf_annotations (id,layer_id,user_id,piece_file_id,page_number,annotation_type,geometry,style) values ('7ab00000-0000-4000-8000-000000000005','7ac00000-0000-4000-8000-000000000001',null,'7a800000-0000-4000-8000-000000000001',1,'pen','{"points":[{"x":0.1,"y":0.2}]}','{"color":"#878b95","width":0.004,"opacity":1}')$q$), 'member_shared_insert_denied');
select pg_temp.check_layer_test(pg_temp.denied_layer_test($q$insert into public.pdf_annotation_layers(piece_file_id,layer_type,created_by_user_id) values ('7a800000-0000-4000-8000-000000000002','shared',auth.uid())$q$), 'member_shared_layer_create_denied');
reset role;
select pg_temp.check_layer_test((select count(*)=4 from public.pdf_annotations where id::text like '7ab00000-%'), 'cross_user_delete_did_not_mutate');

select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_layer_test((select count(*)=0 from public.pdf_annotations), 'inactive_member_strokes_hidden');
select pg_temp.check_layer_test((select count(*)=0 from public.pdf_annotation_layers), 'inactive_member_layers_hidden');
select pg_temp.check_layer_test(pg_temp.denied_layer_test($q$insert into public.pdf_annotations (id,layer_id,user_id,piece_file_id,page_number,annotation_type,geometry,style) values ('7ab00000-0000-4000-8000-000000000005','7ac00000-0000-4000-8000-000000000001',null,'7a800000-0000-4000-8000-000000000003',1,'pen','{"points":[{"x":0.1,"y":0.2}]}','{"color":"#878b95","width":0.004,"opacity":1}')$q$), 'foreign_layer_injection_denied');
reset role;

-- Membership removal cannot own/delete the shared layer. Deleting the Auth
-- creator also leaves it intact (creator UUID is provenance only).
delete from public.organization_memberships where id='7a200000-0000-4000-8000-000000000003';
delete from auth.users where id='7a100000-0000-4000-8000-000000000003';
select pg_temp.check_layer_test((select count(*)=1 from public.pdf_annotations where id='7ab00000-0000-4000-8000-000000000004'), 'shared_survives_creator_removal');
select pg_temp.check_layer_test((select count(*)=0 from public.pdf_annotations where id='7ab00000-0000-4000-8000-000000000003'), 'creator_personal_cascades');
select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
delete from public.pdf_annotations where id='7ab00000-0000-4000-8000-000000000004';
select pg_temp.check_layer_test((select count(*)=0 from public.pdf_annotations), 'other_authorized_editor_can_delete_shared');
reset role;
rollback;
