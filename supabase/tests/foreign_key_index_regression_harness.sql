-- Choirspace: require exact leading keys after removing the organization dimension.
-- The activity summary primary key now covers the user FK.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
set local role postgres;

create temporary table expected_ri_indexes (
  constraint_name name primary key,
  index_name name not null unique,
  relation_name regclass not null,
  key_columns text[] not null,
  predicate_expression text,
  rationale text not null
) on commit drop;

insert into expected_ri_indexes (
  constraint_name,
  index_name,
  relation_name,
  key_columns,
  predicate_expression,
  rationale
) values
  (
    'user_activity_summary_user_id_fkey',
    'user_activity_summary_pkey',
    'public.user_activity_summary',
    array['user_id'],
    null,
    'Fast-growing activity table; routine auth-user deletion cascades.'
  ),
  (
    'user_piece_activity_user_id_fkey',
    'user_piece_activity_user_id_idx',
    'public.user_piece_activity',
    array['user_id'],
    null,
    'Fast-growing activity table; routine auth-user deletion cascades.'
  ),
  (
    'organization_memberships_approved_by_fkey',
    'organization_memberships_approved_by_idx',
    'public.organization_memberships',
    array['approved_by'],
    '(approved_by IS NOT NULL)',
    'Routine auth-user deletion must find nullable approval links.'
  ),
  (
    'organization_memberships_deactivated_by_fkey',
    'organization_memberships_deactivated_by_idx',
    'public.organization_memberships',
    array['deactivated_by'],
    '(deactivated_by IS NOT NULL)',
    'Routine auth-user deletion must find nullable deactivation links.'
  ),
  (
    'organization_memberships_rejected_by_fkey',
    'organization_memberships_rejected_by_idx',
    'public.organization_memberships',
    array['rejected_by'],
    '(rejected_by IS NOT NULL)',
    'Routine auth-user deletion must find nullable rejection links.'
  ),
  (
    'organization_audit_events_actor_user_id_fkey',
    'organization_audit_events_actor_user_id_idx',
    'public.organization_audit_events',
    array['actor_user_id'],
    '(actor_user_id IS NOT NULL)',
    'Append-only audit data already had 176 local rows and 119 actor links; routine auth-user deletion sets them null.'
  ),
  (
    'pdf_annotations_piece_file_fkey',
    'pdf_annotations_organization_piece_file_idx',
    'public.pdf_annotations',
    array['piece_file_id'],
    null,
    'Annotations grow per member and are cascaded when a Piece file is deleted.'
  ),
  (
    'playback_tracks_organization_set_fkey',
    'playback_tracks_organization_piece_ensemble_playback_set_idx',
    'public.playback_tracks',
    array[
      'piece_id',
      'ensemble_id',
      'playback_set_id'
    ],
    null,
    'Track rows grow per imported set and are cascaded when a Playback set is deleted.'
  ),
  (
    'practice_sections_organization_piece_audio_file_fkey',
    'practice_sections_organization_piece_audio_file_idx',
    'public.practice_sections',
    array['piece_id', 'audio_file_id'],
    '(audio_file_id IS NOT NULL)',
    'Piece-file deletion must find optional audio links without scanning every practice section.'
  ),
  (
    'practice_sections_organization_piece_musicxml_file_fkey',
    'practice_sections_organization_piece_musicxml_file_idx',
    'public.practice_sections',
    array['piece_id', 'musicxml_file_id'],
    '(musicxml_file_id IS NOT NULL)',
    'Piece-file deletion must find optional MusicXML links without scanning every practice section.'
  ),
  (
    'rehearsal_voice_groups_rehearsal_fkey',
    'rehearsal_voice_groups_organization_rehearsal_idx',
    'public.rehearsal_voice_groups',
    array['rehearsal_id'],
    null,
    'Rehearsal deletion cascades through this join table.'
  ),
  (
    'practice_assignments_organization_ensemble_rehearsal_fkey',
    'practice_assignments_organization_ensemble_rehearsal_idx',
    'public.practice_assignments',
    array['ensemble_id', 'rehearsal_id'],
    '(rehearsal_id IS NOT NULL)',
    'Rehearsal deletion sets the optional assignment link null.'
  ),
  (
    'choir_invitation_ensemble_assignments_ensemble_fkey',
    'choir_invitation_ensemble_assignments_organization_ensemble_idx',
    'public.choir_invitation_ensemble_assignments',
    array['ensemble_id'],
    null,
    'Ensemble deletion is restricted and must include assignments whose optional Voice-group link is null.'
  );

create temporary table expected_unindexed_fk_allowlist (
  constraint_name name primary key,
  rationale text not null check (pg_catalog.length(pg_catalog.btrim(rationale)) >= 24)
) on commit drop;

insert into expected_unindexed_fk_allowlist (constraint_name, rationale) values
  ('playback_sets_created_by_fkey',
   'Creator references remain optional and low volume. Auth deletion sets the link null.');

do $priority_index_contract$
begin
  if (select pg_catalog.count(*) from expected_ri_indexes) <> 13
     or exists (
       select 1
       from expected_ri_indexes as expected
       left join pg_catalog.pg_constraint as constraint_row
         on constraint_row.conrelid = expected.relation_name
        and constraint_row.conname = expected.constraint_name
        and constraint_row.contype = 'f'
       left join pg_catalog.pg_class as index_relation
         on index_relation.relnamespace = 'public'::regnamespace
        and index_relation.relname = expected.index_name
        and index_relation.relkind = 'i'
       left join pg_catalog.pg_index as index_row
         on index_row.indexrelid = index_relation.oid
       left join pg_catalog.pg_am as access_method
         on access_method.oid = index_relation.relam
       where constraint_row.oid is null
          or index_row.indexrelid is null
          or index_row.indrelid <> expected.relation_name
          or not index_row.indisvalid
          or not index_row.indisready
          or not index_row.indislive
          or index_row.indisunique <> (expected.index_name = 'user_activity_summary_pkey')
          or access_method.amname <> 'btree'
          or index_row.indnkeyatts <>
             pg_catalog.cardinality(expected.key_columns)
          or index_row.indnatts <>
             pg_catalog.cardinality(expected.key_columns)
          or array(
               select attribute.attname::text
               from pg_catalog.unnest(constraint_row.conkey)
                 with ordinality as key_column(attnum, ordinal_position)
               join pg_catalog.pg_attribute as attribute
                 on attribute.attrelid = constraint_row.conrelid
                and attribute.attnum = key_column.attnum
               order by key_column.ordinal_position
             ) <> expected.key_columns
          or array(
               select attribute.attname::text
               from pg_catalog.unnest(index_row.indkey)
                 with ordinality as key_column(attnum, ordinal_position)
               join pg_catalog.pg_attribute as attribute
                 on attribute.attrelid = index_row.indrelid
                and attribute.attnum = key_column.attnum
               order by key_column.ordinal_position
             ) <> expected.key_columns
          or pg_catalog.pg_get_expr(
               index_row.indpred,
               index_row.indrelid
             ) is distinct from expected.predicate_expression
     ) then
    raise exception 'A prioritized RI index or its foreign key drifted';
  end if;
end;
$priority_index_contract$;
select 'FK_INDEX_AUDIT|PASS|thirteen_priority_indexes_exact';

do $auth_user_contract$
declare
  uncovered_auth_user_fks text[];
begin
  with auth_user_fks as (
    select constraint_row.*
    from pg_catalog.pg_constraint as constraint_row
    join pg_catalog.pg_class as relation
      on relation.oid = constraint_row.conrelid
    join pg_catalog.pg_namespace as relation_schema
      on relation_schema.oid = relation.relnamespace
    where constraint_row.contype = 'f'
      and relation_schema.nspname = 'public'
      and constraint_row.confrelid = 'auth.users'::regclass
  )
  select pg_catalog.array_agg(
           auth_user_fk.conname::text
           order by auth_user_fk.conname
         ) filter (
           where not exists (
             select 1
             from pg_catalog.pg_index as index_row
             where index_row.indrelid = auth_user_fk.conrelid
               and index_row.indisvalid
               and index_row.indisready
               and index_row.indislive
               and index_row.indnkeyatts >=
                   pg_catalog.cardinality(auth_user_fk.conkey)
               and array(
                 select key_column.attnum
                 from pg_catalog.unnest(index_row.indkey)
                   with ordinality as key_column(attnum, ordinal_position)
                 where key_column.ordinal_position <=
                   pg_catalog.cardinality(auth_user_fk.conkey)
                 order by key_column.ordinal_position
               )::smallint[] = auth_user_fk.conkey
               and (
                 index_row.indpred is null
                 or pg_catalog.pg_get_expr(
                      index_row.indpred,
                      index_row.indrelid
                    ) = any (
                      array(
                        select pg_catalog.format(
                                 '(%I IS NOT NULL)',
                                 attribute.attname
                               )
                        from pg_catalog.unnest(auth_user_fk.conkey)
                          as foreign_key_column(attnum)
                        join pg_catalog.pg_attribute as attribute
                          on attribute.attrelid = auth_user_fk.conrelid
                         and attribute.attnum = foreign_key_column.attnum
                      )
                    )
               )
           )
         )
  into uncovered_auth_user_fks
  from auth_user_fks as auth_user_fk;

  if uncovered_auth_user_fks is distinct from array[
       'playback_sets_created_by_fkey'
     ]::text[] then
    raise exception 'Unexpected auth.users FK coverage: %',
      uncovered_auth_user_fks;
  end if;
end;
$auth_user_contract$;
select 'FK_INDEX_AUDIT|PASS|auth_user_delete_paths';

do $allowlist_contract$
declare
  actual_missing text[];
  expected_missing text[];
begin
  if (select pg_catalog.count(*) from expected_unindexed_fk_allowlist) <> 1
     or exists (
       select 1
       from expected_unindexed_fk_allowlist as expected
       left join pg_catalog.pg_constraint as constraint_row
         on constraint_row.conname = expected.constraint_name
        and constraint_row.contype = 'f'
       left join pg_catalog.pg_class as relation
         on relation.oid = constraint_row.conrelid
       left join pg_catalog.pg_namespace as relation_schema
         on relation_schema.oid = relation.relnamespace
       where constraint_row.oid is null
          or relation_schema.nspname <> 'public'
  ) then
    raise exception 'The explicit unindexed-FK allowlist contains stale entries';
  end if;


  select pg_catalog.array_agg(
           constraint_row.conname::text
           order by constraint_row.conname
         )
  into actual_missing
  from pg_catalog.pg_constraint as constraint_row
  join pg_catalog.pg_class as relation
    on relation.oid = constraint_row.conrelid
  join pg_catalog.pg_namespace as relation_schema
    on relation_schema.oid = relation.relnamespace
  where constraint_row.contype = 'f'
    and relation_schema.nspname = 'public'
    and not exists (
      select 1
      from pg_catalog.pg_index as index_row
      where index_row.indrelid = constraint_row.conrelid
        and index_row.indisvalid
        and index_row.indisready
        and index_row.indislive
        and index_row.indnkeyatts >=
            pg_catalog.cardinality(constraint_row.conkey)
        and array(
          select key_column.attnum
          from pg_catalog.unnest(index_row.indkey)
            with ordinality as key_column(attnum, ordinal_position)
          where key_column.ordinal_position <=
            pg_catalog.cardinality(constraint_row.conkey)
          order by key_column.ordinal_position
        )::smallint[] = constraint_row.conkey
        and (
          index_row.indpred is null
          or pg_catalog.pg_get_expr(
               index_row.indpred,
               index_row.indrelid
             ) = any (
               array(
                 select pg_catalog.format(
                          '(%I IS NOT NULL)',
                          attribute.attname
                        )
                 from pg_catalog.unnest(constraint_row.conkey)
                   as foreign_key_column(attnum)
                 join pg_catalog.pg_attribute as attribute
                   on attribute.attrelid = constraint_row.conrelid
                  and attribute.attnum = foreign_key_column.attnum
               )
             )
        )
    );

  select pg_catalog.array_agg(
           expected.constraint_name::text
           order by expected.constraint_name
         )
  into expected_missing
  from expected_unindexed_fk_allowlist as expected;

  if actual_missing is distinct from expected_missing then
    raise exception 'Unindexed FK drift: expected %, got %',
      expected_missing,
      actual_missing;
  end if;
end;
$allowlist_contract$;
select 'FK_INDEX_AUDIT|PASS|one_deferred_fk_explicitly_allowlisted';

do $duplicate_index_contract$
begin
  if pg_catalog.to_regclass(
       'public.choir_invitation_ensemble_assignments_invitation_idx'
     ) is not null
     or pg_catalog.to_regclass(
       'public.measure_time_map_entries_map_id_play_index_idx'
     ) is not null
     or exists (
       select 1
       from (
         values
           (
             'public.choir_invitation_ensemble_assignments'::regclass,
             'choir_invitation_ensemble_assignments_invitation_ensemble_key'::name
           ),
           (
             'public.measure_time_map_entries'::regclass,
             'measure_time_map_entries_map_id_play_index_key'::name
           )
       ) as expected(relation_name, index_name)
       left join pg_catalog.pg_class as index_relation
         on index_relation.relnamespace = 'public'::regnamespace
        and index_relation.relname = expected.index_name
        and index_relation.relkind = 'i'
       left join pg_catalog.pg_index as index_row
         on index_row.indexrelid = index_relation.oid
       where index_row.indexrelid is null
          or index_row.indrelid <> expected.relation_name
          or not index_row.indisunique
          or not index_row.indisvalid
          or not exists (
               select 1
               from pg_catalog.pg_constraint as constraint_row
               where constraint_row.conindid = index_row.indexrelid
                 and constraint_row.contype = 'u'
             )
     )
     or exists (
       with indexes as (
         select
           index_row.*,
           index_relation.relam
         from pg_catalog.pg_index as index_row
         join pg_catalog.pg_class as index_relation
           on index_relation.oid = index_row.indexrelid
         join pg_catalog.pg_class as table_relation
           on table_relation.oid = index_row.indrelid
         join pg_catalog.pg_namespace as table_schema
           on table_schema.oid = table_relation.relnamespace
         where table_schema.nspname = 'public'
           and index_row.indisvalid
           and index_row.indisready
           and index_row.indislive
           and not index_row.indisexclusion
       )
       select 1
       from indexes as left_index
       join indexes as right_index
         on right_index.indrelid = left_index.indrelid
        and right_index.indexrelid > left_index.indexrelid
       where right_index.relam = left_index.relam
         and right_index.indkey = left_index.indkey
         and right_index.indclass = left_index.indclass
         and right_index.indcollation = left_index.indcollation
         and right_index.indoption = left_index.indoption
         and right_index.indnkeyatts = left_index.indnkeyatts
         and right_index.indnatts = left_index.indnatts
         and right_index.indnullsnotdistinct =
             left_index.indnullsnotdistinct
         and right_index.indpred is not distinct from left_index.indpred
         and right_index.indexprs is not distinct from left_index.indexprs
     ) then
    raise exception 'Duplicate public indexes remain or a unique keeper drifted';
  end if;
end;
$duplicate_index_contract$;
select 'FK_INDEX_AUDIT|PASS|zero_duplicate_indexes';

rollback;
select 'FK_INDEX_AUDIT|PASS|residue_rollback';
