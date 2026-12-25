import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { disposableDatabase } from "./lib/disposable-target.mjs";
import { runLocalPsql } from "./local-database-check.mjs";

// Exercise the actual local RLS and storage lifecycle with rollback-only probes.
const { container } = disposableDatabase();
const actions = readFileSync("lib/actions/admin.ts", "utf8");
const inserts = [...actions.matchAll(/\.from\("piece_files"\)\s*\.insert\(\{[\s\S]*?\}\)([\s\S]*?);/gu)];
assert.equal(inserts.length, 2);
for (const insert of inserts) {
  assert.doesNotMatch(insert[1], /\.select\(/u, "Reserved Piece file inserts must not request RETURNING");
}

for (const role of ["owner", "admin"]) {
  for (const [type, extension] of [["audio", "mp3"], ["musicxml", "musicxml"]]) {
    const sql = `
      begin;
      set local statement_timeout = '30s';
      create temp table upload_probe as
      select membership.user_id, piece.id as piece_id,
        gen_random_uuid() as file_id, gen_random_uuid() as object_id,
        null::text as object_name, null::uuid as token
      from public.organization_memberships as membership
      cross join public.pieces as piece
      where membership.role = '${role}' and membership.status = 'active'
      order by piece.id limit 1;
      do $$ begin
        if (select count(*) from upload_probe) <> 1 then
          raise exception 'Missing local ${role}/Piece fixture';
        end if;
      end $$;
      update upload_probe set object_name = '00000000-0000-0000-0000-000000000001/pieces/' || piece_id
        || '/files/' || file_id || '/' || object_id || '-upload-probe.${extension}';
      grant select, update on upload_probe to authenticated;
      select set_config('request.jwt.claim.sub', user_id::text, true) from upload_probe;
      set local request.jwt.claim.role = 'authenticated';
      set local role authenticated;
      update upload_probe set token = public.reserve_storage_object_upload(
        'choir-files', object_name, 'piece_file', 1024::bigint
      );
      reset role;
      -- Simulate only the Storage API's metadata write; no physical object.
      insert into storage.objects (bucket_id, name, metadata)
      select 'choir-files', object_name, '{"size":1024}'::jsonb from upload_probe;
      set local role authenticated;
      do $$ declare returned_id uuid; begin
        begin
          insert into public.piece_files (id, piece_id, file_type, title, storage_path)
          select file_id, piece_id, '${type}', 'Upload regression', object_name
          from upload_probe returning id into returned_id;
          raise exception 'Expected the old INSERT RETURNING to fail';
        exception when insufficient_privilege then
          if sqlerrm not like '%row-level security policy%piece_files%' then raise; end if;
        end;
      end $$;
      insert into public.piece_files (id, piece_id, file_type, title, storage_path)
      select file_id, piece_id, '${type}', 'Upload regression', object_name
      from upload_probe;
      select public.finalize_storage_object_upload(
        'choir-files', object_name, 'piece_file', file_id, token
      ) from upload_probe;
      do $$ begin
        if (select count(*) from public.piece_files where id = (select file_id from upload_probe)) <> 1 then
          raise exception 'The successfully inserted file cannot be read';
        end if;
      end $$;
      reset role;
      do $$ begin
        if not exists (
          select 1 from private.storage_object_bindings binding join upload_probe probe
            on binding.object_name = probe.object_name
          where binding.state = 'finalized' and binding.resource_id = probe.file_id
        ) then raise exception 'The reserved file was not finalized'; end if;
      end $$;
      -- Removing RETURNING must not allow a caller without membership to write.
      select set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
      set local role authenticated;
      do $$ begin
        begin
          insert into public.piece_files (id, piece_id, file_type, title, storage_path)
          select gen_random_uuid(), piece_id, '${type}', 'Denied upload', null
          from upload_probe;
          raise exception 'Unauthorized file insert unexpectedly succeeded';
        exception when insufficient_privilege then null;
        end;
      end $$;
      rollback;
    `;
    runLocalPsql(sql, container);
    console.log(`PASS ${role}/${type}: reproduced RETURNING denial; insert, finalize, read, unauthorized denial; rolled back`);
  }
}
