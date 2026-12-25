import { offlineMediaFixture as f, prepareOfflineMediaFixture } from "./offline-protected-media-fixture.mjs";
import { localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";

// The existing fixture helper refuses remote API/database hosts. Never used in production.
export async function prepareGuidedPracticeFixture() {
  await prepareOfflineMediaFixture();
  const container = localDatabaseContainer([]);
  runLocalPsql(`delete from public.guided_practice_settings where ensemble_id='${f.ensembleId}';`, container);
  // Existing session tests exercise the unversioned compatibility path.
  if (!process.argv.includes("--new-flow")) {
    const settings = { sourceTypes: process.argv.includes("--sparse")
      ? ["warmup", "exercise", "assignment", "passage", "piece"]
      : ["warmup", "exercise", "assignment", "passage", "piece", "theory"], categories: null,
      pieceStatuses: ["in_progress", "ready"], pieceIds: null, fixedPieceIds: [], assignments: "all", dueWithinDays: 7, defaultMinutes: 10, preferVariety: true };
    runLocalPsql(`insert into public.guided_practice_settings (ensemble_id, settings) values ('${f.ensembleId}', '${JSON.stringify(settings)}');`, container);
  }
  runLocalPsql(`update public.pieces set status='in_progress' where id='${f.pieceId}'; update public.voice_groups set name='Amber voices', short_name='Amber' where id='${f.voiceGroupId}';`, container);
  runLocalPsql(`update public.pieces set category='Canons' where id='${f.pieceId}';
    update public.pieces set category='Popular Songs' where id='${f.musicXmlPieceId}';
    update public.pieces set category='Traditionals' where id='${f.bothPieceId}';`, container);
  async function upsert(table, rows) {
    for (const row of rows) {
      const columns = Object.keys(row);
      const json = JSON.stringify(row).replaceAll("'", "''");
      runLocalPsql(`insert into public.${table} (${columns.join(",")}) select ${columns.join(",")} from json_populate_record(null::public.${table}, '${json}') on conflict (id) do update set ${columns.filter(key => key !== "id").map(key => `${key}=excluded.${key}`).join(",")};`, container);
    }
  }
  await upsert("learning_resources", [
    { id: "96000000-0000-4000-8000-000000000011", title: "Gentle warmup", slug: "guided-warmup", category: "Warmups", resource_type: "external_link", external_url: "https://example.com/warmup", description: "Breathe gently and hum comfortably.", is_visible: true },
    { id: "96000000-0000-4000-8000-000000000012", title: "Vowel exercise", slug: "guided-vowels", category: "Choir Practice", resource_type: "external_link", external_url: "https://example.com/exercise", description: "Sing a comfortable vowel on one note.", is_visible: true },
  ]);
  await upsert("practice_sections", [{ id: "96000000-0000-4000-8000-000000000013", piece_id: f.pieceId, title: "Guided bars 1–2", start_measure: 1, end_measure: 2, audio_file_id: f.traditionalFileId, audio_start_seconds: 0, audio_end_seconds: 4, default_tempo_percent: 80, is_active: true }]);
  runLocalPsql(`begin;
    delete from public.practice_assignment_voice_groups where practice_assignment_id='96000000-0000-4000-8000-000000000015';
    update public.practice_assignments set audience_scope='all' where id='96000000-0000-4000-8000-000000000015';
    commit;`, container);
  await upsert("practice_assignments", [{ id: "96000000-0000-4000-8000-000000000015", ensemble_id: f.ensembleId, piece_id: f.pieceId, title: "Guided current assignment", description: "Sing the phrase gently, then try the whole piece.", audience_scope: "all", is_active: true }]);
  // Reset only this fixture's audiences, including after the voice-audience test.
  runLocalPsql(`begin;
    delete from public.ensemble_piece_file_voice_groups where ensemble_id='${f.ensembleId}';
    delete from public.ensemble_practice_section_voice_groups where ensemble_id='${f.ensembleId}';
    update public.ensemble_piece_file_audiences set audience_scope='all' where ensemble_id='${f.ensembleId}';
    update public.ensemble_practice_section_audiences set audience_scope='all' where ensemble_id='${f.ensembleId}';
    commit;`, container);
  if (process.argv.includes("--voice-audience")) {
    runLocalPsql(`begin;
      update public.ensemble_piece_file_audiences set audience_scope='selected'
      where ensemble_id='${f.ensembleId}' and piece_file_id in ('${f.pdfFileId}','${f.traditionalFileId}','${f.musicXmlFileId}');
      insert into public.ensemble_piece_file_voice_groups (ensemble_id, audience_id, voice_group_id)
      select ensemble_id, id, '${f.voiceGroupId}' from public.ensemble_piece_file_audiences
      where ensemble_id='${f.ensembleId}' and audience_scope='selected' on conflict do nothing;
      update public.ensemble_practice_section_audiences set audience_scope='selected'
      where ensemble_id='${f.ensembleId}' and practice_section_id='96000000-0000-4000-8000-000000000013';
      insert into public.ensemble_practice_section_voice_groups (ensemble_id, audience_id, voice_group_id)
      select ensemble_id, id, '${f.voiceGroupId}' from public.ensemble_practice_section_audiences
      where ensemble_id='${f.ensembleId}' and audience_scope='selected' on conflict do nothing;
      update public.practice_assignments set audience_scope='selected' where id='96000000-0000-4000-8000-000000000015';
      insert into public.practice_assignment_voice_groups (ensemble_id, practice_assignment_id, voice_group_id)
      values ('${f.ensembleId}', '96000000-0000-4000-8000-000000000015', '${f.voiceGroupId}') on conflict do nothing;
      commit;
    `, container);
  }
  if (process.argv.includes("--new-flow")) runLocalPsql(`update public.pieces set status='ready' where id='${f.pieceId}';`, container);
  if (process.argv.includes("--sparse")) {
    runLocalPsql(`
      update public.practice_assignments set is_active=false where id='96000000-0000-4000-8000-000000000015';
      update public.practice_sections set is_active=false where id='96000000-0000-4000-8000-000000000013';
      update public.learning_resources set is_visible=false where id='96000000-0000-4000-8000-000000000012';
      update public.pieces set status='archived' where id in ('${f.musicXmlPieceId}','${f.bothPieceId}');
    `, container);
  }
  if (process.argv.includes("--archived")) {
    runLocalPsql(`update public.pieces set status='archived' where id='${f.musicXmlPieceId}';
      update public.ensemble_pieces set status='active' where id='${f.musicXmlEnsemblePieceId}';`, container);
  }
  console.log("Guided Practice local fixture ready.");
}
if (process.argv[1]?.endsWith("guided-practice-fixture.mjs")) await prepareGuidedPracticeFixture();
