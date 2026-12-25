-- Appended to the personal PDF annotation fixture by the layer check. Every
-- fixture and mutation is inside the existing transaction and rolls back.
create function pg_temp.check_learning_annotation(ok boolean, label text)
returns text
language plpgsql
as $$
begin
  if ok is distinct from true then
    raise exception 'Learning annotation test failed: %', label;
  end if;
  return 'LEARNING_PDF_ANNOTATIONS|PASS|' || label;
end;
$$;

create function pg_temp.learning_annotation_denied(statement text)
returns boolean
language plpgsql
as $$
begin
  execute statement;
  return false;
exception
  when insufficient_privilege or check_violation or foreign_key_violation then
    return true;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
insert into public.pdf_annotations (
  id, user_id, learning_resource_id, page_number,
  annotation_type, geometry, style
) values (
  '7ae00000-0000-4000-8000-000000000001',
  '7a100000-0000-4000-8000-000000000001',
  '7ad00000-0000-4000-8000-000000000001',
  1,
  'pen',
  '{"points":[{"x":0.1,"y":0.2}]}',
  '{"color":"#0f172a","width":0.004,"opacity":1}'
);
select pg_temp.check_learning_annotation(
  (select count(*) = 1 from public.pdf_annotations),
  'member_personal_create_and_read'
);
select pg_temp.check_learning_annotation(
  (
    select count(*) = 1
    from public.pdf_annotation_layers
    where learning_resource_id = '7ad00000-0000-4000-8000-000000000001'
      and piece_file_id is null
      and layer_type = 'personal'
  ),
  'learning_target_personal_layer_bound'
);
select pg_temp.check_learning_annotation(
  pg_temp.learning_annotation_denied($q$
    insert into public.pdf_annotations (
      id, user_id, piece_file_id, learning_resource_id,
      page_number, annotation_type, geometry, style
    ) values (
      '7ae00000-0000-4000-8000-000000000002',
      auth.uid(),
      '7a800000-0000-4000-8000-000000000001',
      '7ad00000-0000-4000-8000-000000000001',
      1,
      'pen',
      '{"points":[{"x":0.1,"y":0.2}]}',
      '{"color":"#0f172a","width":0.004,"opacity":1}'
    )
  $q$),
  'mixed_target_binding_denied'
);
select pg_temp.check_learning_annotation(
  pg_temp.learning_annotation_denied($q$
    insert into public.pdf_annotations (
      id, user_id, learning_resource_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7ae00000-0000-4000-8000-000000000003',
      auth.uid(),
      '7ad00000-0000-4000-8000-000000000002',
      1,
      'pen',
      '{"points":[{"x":0.1,"y":0.2}]}',
      '{"color":"#0f172a","width":0.004,"opacity":1}'
    )
  $q$),
  'hidden_learning_pdf_denied'
);
select pg_temp.check_learning_annotation(
  pg_temp.learning_annotation_denied($q$
    insert into public.pdf_annotations (
      id, user_id, learning_resource_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7ae00000-0000-4000-8000-000000000004',
      auth.uid(),
      '7ad00000-0000-4000-8000-000000000004',
      1,
      'pen',
      '{"points":[{"x":0.1,"y":0.2}]}',
      '{"color":"#0f172a","width":0.004,"opacity":1}'
    )
  $q$),
  'non_pdf_learning_resource_denied'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_learning_annotation(
  (select count(*) = 0 from public.pdf_annotations),
  'other_member_personal_layer_private'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
insert into public.pdf_annotation_layers (
  id, learning_resource_id, layer_type, created_by_user_id
) values (
  '7af00000-0000-4000-8000-000000000001',
  '7ad00000-0000-4000-8000-000000000001',
  'shared',
  auth.uid()
);
insert into public.pdf_annotations (
  id, layer_id, user_id, learning_resource_id, page_number,
  annotation_type, geometry, style
) values (
  '7ae00000-0000-4000-8000-000000000005',
  '7af00000-0000-4000-8000-000000000001',
  null,
  '7ad00000-0000-4000-8000-000000000001',
  1,
  'pen',
  '{"points":[{"x":0.4,"y":0.5}]}',
  '{"color":"#878b95","width":0.004,"opacity":1}'
);
select pg_temp.check_learning_annotation(
  (select count(*) = 1 from public.pdf_annotations),
  'admin_shared_create_and_read'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_learning_annotation(
  (
    select count(*) = 1
    from public.pdf_annotations
    where user_id is null
  ),
  'member_reads_shared_layer'
);
delete from public.pdf_annotations
where id = '7ae00000-0000-4000-8000-000000000005';
select pg_temp.check_learning_annotation(
  (
    select count(*) = 1
    from public.pdf_annotations
    where id = '7ae00000-0000-4000-8000-000000000005'
  ),
  'member_shared_delete_denied'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_learning_annotation(
  (select count(*) = 0 from public.pdf_annotations),
  'inactive_member_annotations_hidden'
);
select pg_temp.check_learning_annotation(
  pg_temp.learning_annotation_denied($q$
    insert into public.pdf_annotations (
      id, user_id, learning_resource_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7ae00000-0000-4000-8000-000000000006',
      auth.uid(),
      '7ad00000-0000-4000-8000-000000000001',
      1,
      'pen',
      '{"points":[{"x":0.1,"y":0.2}]}',
      '{"color":"#0f172a","width":0.004,"opacity":1}'
    )
  $q$),
  'inactive_member_create_denied'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_learning_annotation(
  (select count(*) = 0 from public.pdf_annotations),
  'guest_read_denied'
);
select pg_temp.check_learning_annotation(
  pg_temp.learning_annotation_denied($q$
    insert into public.pdf_annotations (
      id, user_id, learning_resource_id, page_number,
      annotation_type, geometry, style
    ) values (
      '7ae00000-0000-4000-8000-000000000007',
      auth.uid(),
      '7ad00000-0000-4000-8000-000000000001',
      1,
      'pen',
      '{"points":[{"x":0.1,"y":0.2}]}',
      '{"color":"#0f172a","width":0.004,"opacity":1}'
    )
  $q$),
  'guest_create_denied'
);
reset role;

delete from public.learning_resources
where id = '7ad00000-0000-4000-8000-000000000001';
select pg_temp.check_learning_annotation(
  (select count(*) = 0 from public.pdf_annotations)
    and (select count(*) = 0 from public.pdf_annotation_layers),
  'learning_resource_delete_cascades'
);

rollback;
