import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { assertLocalMigrationHistory, localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";

const root = process.cwd();
const read = (relativePath) => readFileSync(path.join(root, relativePath), "utf8");
import { baseline as migration, functionSql, tableSql } from "./lib/schema-contract.mjs";
const harness = read("supabase/tests/phase6_5g_practice_learning_harness.sql");
const practiceRuntime = [
  "lib/practice/read-model.ts",
  "lib/actions/scoped-practice.ts",
  "lib/member-home-view-model.ts",
  "lib/pwa-offline-data.ts",
  "components/practice/PracticeReadPage.tsx",
].map(read).join("\n");
const adminRuntime = [
  "lib/actions/admin.ts",
  "lib/actions/scoped-admin-mutations.ts",
  "lib/admin/content.ts",
].map(read).join("\n");
const databaseTypes = `${read("types/database.ts")}\n${read("types/database.generated.ts")}`;
const docs = `${read("docs/development/ENSEMBLES.md")}\n${read("docs/V2_PROGRESS.md")}`;

assert.match(harness, /^\\set ON_ERROR_STOP on/mu);
assert.match(harness, /\bbegin;/u);
assert.match(harness, /rollback;[\s\S]*residue_rollback/u);
assert.doesNotMatch(harness, /(?:postgresql|postgres):\/\/|supabase\.co|\bcommit\b/iu);

assert.match(tableSql("public.practice_assignments"), /ensemble_id uuid NOT NULL/u);
assert.match(migration, /practice_assignments_organization_ensemble_piece_fkey/u);
assert.match(migration, /practice_assignments_organization_ensemble_rehearsal_fkey/u);
assert.match(migration, /practice_assignment_voice_groups_ensemble_voice_group_fkey/u);
functionSql("public.save_practice_assignment_with_audience");
functionSql("public.complete_practice_assignment");
functionSql("private.can_read_practice_assignment");
assert.doesNotMatch(migration, /CREATE TABLE public\.learning_resource_ensembles/u);
const visibility = functionSql("private.current_user_readable_practice_assignments");
assert.match(visibility, /not exists \([\s\S]*?from public\.user_resource_activity as activity/u);
assert.match(visibility, /activity\.user_id = \(select private\.current_auth_user_id\(\)\)/u);
assert.match(visibility, /assignment\.due_at <= \(select pg_catalog\.now\(\)\)/u);
tableSql("public.ensemble_practice_section_audiences");
tableSql("public.ensemble_practice_section_voice_groups");
functionSql("public.set_ensemble_practice_section_audiences");
functionSql("private.can_read_ensemble_practice_section");
assert.match(migration, /visible to the entire Assignment audience/u);
assert.match(functionSql("private.current_user_readable_shared_practice_sections"), /audience\.audience_scope = 'selected'/u);
assert.match(functionSql("private.current_user_readable_shared_practice_sections"), /audience\.ensemble_piece_id = readable_piece\.ensemble_piece_id/u);
assert.match(migration, /ensemble_practice_section_voice_groups as link/u);

for (const route of [
  "app/o/[organizationId]/e/[ensembleId]/practice/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/practice/difficult-passages/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/practice/assignments/[assignmentId]/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/admin/practice/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/admin/practice/archive/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/admin/practice/new/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/admin/practice/assignments/[assignmentId]/page.tsx",
]) {
  assert.equal(existsSync(path.join(root, route)), true, `${route} is missing`);
}

assert.match(practiceRuntime, /ensembleId/u);
assert.match(practiceRuntime, /memberVoiceGroupId/u);
assert.match(practiceRuntime, /ensemble_piece_file_audiences!inner/u);
assert.doesNotMatch(practiceRuntime, /choirContext\.voiceGroupId/u);
assert.doesNotMatch(practiceRuntime, /\bpractice_section_voice_groups\b/u);
assert.match(practiceRuntime, /ensemble_practice_section_audiences/u);
assert.match(practiceRuntime, /ensemble_practice_section_voice_groups/u);
assert.match(adminRuntime, /save_practice_task/u);
assert.match(tableSql("public.practice_assignments"), /practice_section_id uuid/u);
functionSql("public.save_practice_assignment_with_loop");
assert.match(adminRuntime, /requireEnsembleAdmin/u);
assert.match(adminRuntime, /scopedEnsembleFormMutation\(savePracticeAssignmentAction/u);
assert.match(read("lib/pwa.ts"), /offlineSnapshotSchemaVersion = 7/u);
assert.match(read("lib/pwa.ts"), /workedOn: boolean/u);
assert.match(read("lib/pwa-offline-data.ts"), /workedOnAssignmentIds/u);
assert.match(read("components/OfflineSnapshot.tsx"), /isOfflinePracticeAssignmentVisible/u);
assert.match(read("components/OfflineSnapshot.tsx"), /visiblePracticeAssignments/u);
assert.match(read("lib/pwa.ts"), /ensembleId: string/u);
assert.match(databaseTypes, /save_practice_assignment_with_audience/u);
assert.match(databaseTypes, /get_visible_ensemble_voice_group_members/u);
assert.match(databaseTypes, /set_ensemble_practice_section_audiences/u);

for (const contract of [
  "An assignment belongs to one ensemble",
  "Learning resources are shared across the choir",
  "offline snapshot",
  "selected voice groups",
]) {
  assert.ok(docs.includes(contract), `missing documentation contract: ${contract}`);
}

const container = localDatabaseContainer();
assertLocalMigrationHistory(container, root);
const sqlResult = runLocalPsql(harness, container, root);
for (const marker of [
  "same_ensemble_and_inactive_member_integrity",
  "manual_passage_per_ensemble_audience_saved",
  "manual_passage_inactive_member_write_denied",
  "member_voice_target_shared_section_learning",
  "exact_ensemble_passage_audience_metadata",
  "selected_assignment_voice_group_and_overdue_visibility",
  "completed_assignment_due_cutoff",
  "same_ensemble_opposite_voice_group_denied",
  "manual_passage_voice_group_visibility",
  "shared_section_multi_ensemble_targeting",
  "multi_ensemble_progress_isolation",
  "guest_practice_denied",
  "owner_zero_association_control_plane",
  "assignment_loop_linkage",
  "assignment_loop_audience_alignment",
  "archived_ensemble_write_denied",
  "function_hardening",
  "residue_rollback",
]) {
  assert.ok(
    sqlResult.includes(`PHASE6_5G|PASS|${marker}`),
    `missing marker ${marker}\n${sqlResult}`,
  );
}

console.log("Phase 6.5G Ensemble Practice and Learning Resource checks passed");
