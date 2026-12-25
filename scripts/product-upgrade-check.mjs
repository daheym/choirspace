import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createDisposableDatabase, migrationFiles } from "./lib/disposable-database.mjs";

const db = createDisposableDatabase("product-upgrade", 28972);
const id = (kind, n = 1) => `cd${String(kind).padStart(6, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const singer = id(1, 3);
const login = user => `set local role authenticated;
  select set_config('request.jwt.claims','{"sub":"${user}","role":"authenticated"}',true);`;

try {
  db.start();
  db.copyMigrations(migrationFiles().filter(file => file < "20261224080000"));
  db.runCli("migration", "up", "--local", "--yes");
  db.seedRepertoire();
  db.sql(`
    insert into public.calendar_events (title, starts_at) values ('Review meeting', now() + interval '1 day');
    insert into public.guided_practice_settings (ensemble_id, settings)
      values ('${id(3)}', '{"tempo":80}');
    update public.rehearsals set starts_at = now() - interval '1 day' where id = '${id(14)}';
    insert into public.practice_assignments (id,ensemble_id,source_rehearsal_id,title,audience_scope,is_active)
    values ('${id(17, 26)}','${id(3)}','${id(14)}','Keep me','all',true);
    begin;
    ${login(singer)}
    select public.complete_practice_assignment('${id(3)}','${id(17, 26)}');
    commit;
    update public.user_resource_activity set last_seen_at = now() - interval '31 days';
  `);
  const original = db.sql("select completed_at from public.user_resource_activity");
  assert.ok(original);
  // Compare whole rows, including IDs, foreign keys, audiences and preferences.
  // Storage here is metadata. The backup suite checks object byte transfers.
  const preserved = [
    "auth.users", "public.profiles", "public.organization_memberships", "public.choir",
    "public.organization_settings", "public.ensembles", "public.voice_groups",
    "public.ensemble_memberships", "public.calendar_events", "public.rehearsals",
    "public.rehearsal_attendance", "public.rehearsal_pieces", "public.pieces",
    "public.piece_files", "public.ensemble_pieces", "public.ensemble_piece_file_audiences",
    "public.projects", "public.project_pieces", "public.concert_program_items",
    "public.practice_assignments", "public.guided_practice_settings", "public.practice_sections",
    "public.recordings", "public.learning_resources", "private.storage_object_bindings", "storage.objects",
  ];
  const snapshot = () => db.sql(preserved.map(table => `
    select '${table}', count(*), md5(string_agg(to_jsonb(t)::text, ',' order by to_jsonb(t)::text))
    from ${table} t`).join(" union all ") + " order by 1");
  const before = snapshot();
  assert.equal(before.split("\n").length, preserved.length);
  assert.doesNotMatch(before, /\|0\|/u, "Every preservation check needs a populated fixture");
  db.migrate();
  assert.equal(snapshot(), before);
  console.log("PASS populated upgrade retained rows in", preserved.length, "tables");
  const progress = () => db.sql("select completed_at from public.practice_assignment_completions");
  assert.equal(progress(), original);
  assert.equal(db.sql("select private.cleanup_user_resource_activity()"), "1");
  assert.equal(progress(), original);

  // Two clients submit the same preview. The loser must reload, even when
  // only the rehearsal notes changed and no assignment timestamp advanced.
  const revision = db.sql(`select jsonb_build_object('rehearsal', r.updated_at,
    'tasks', jsonb_build_object(a.id, a.updated_at))
    from public.rehearsals r join public.practice_assignments a on a.source_rehearsal_id = r.id
    where r.id = '${id(14)}'`);
  const save = summary => promisify(execFile)("docker", ["exec", db.container, "psql",
    "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres", "-c", `
    begin;
    ${login(id(1))}
    select public.save_rehearsal_wrap_up_details('${id(3)}','${id(14)}','${summary}',
      array['${id(6)}']::uuid[], '[{"id":"${id(17, 26)}","title":"Keep me","keepExisting":true}]',
      '[]','{"revision":${revision},"confirmedRemovals":[],"workedOnNotes":"","correctionNotes":"",
      "homeworkNotes":"","pieceNotes":{}}','[]');
    select pg_sleep(0.25);
    commit;`], { windowsHide: true });
  const results = await Promise.allSettled([save("First"), save("Second")]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1, JSON.stringify(results));
  assert.match(results.find(result => result.status === "rejected").reason.stderr, /changed since preview/u);
  assert.equal(progress(), original);
  db.sql(`delete from public.practice_assignments where id = '${id(17, 26)}'`);
  assert.equal(progress(), "");
  db.sql(`begin;
    ${login(singer)}
    select public.complete_practice_assignment('${id(3)}','${id(17)}');
    commit;`);
  assert.ok(progress());
  db.sql(`begin; ${login(id(1))} select public.remove_organization_member('${id(2, 3)}'); commit`);
  assert.equal(progress(), "");
  console.log("PASS populated upgrade, cleanup, competing wrap-up saves, assignment and membership deletion");
} finally {
  db.stop();
}
