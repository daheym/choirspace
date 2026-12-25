import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { localDatabaseContainer } from "./local-database-check.mjs";
import { build } from "esbuild";

const root = process.cwd();
const read = (relativePath) =>
  readFileSync(path.join(root, relativePath), "utf8");

import { baseline, functionSql, tableSql } from "./lib/schema-contract.mjs";
const harness = read("supabase/tests/guided_rehearsal_wrap_up_harness.sql");
const core = read("lib/rehearsal-wrap-up-core.ts");
const loader = read("lib/rehearsal-wrap-up.ts");
const action = read("lib/actions/rehearsal-wrap-up.ts");
const legacyArchiveAction = read("lib/actions/admin.ts");
const component = read("components/rehearsals/RehearsalWrapUp.tsx");
const rehearsalDetail = read(
  "app/o/[organizationId]/e/[ensembleId]/admin/rehearsals/[rehearsalId]/page.tsx",
);
const rehearsalList = read("components/admin/AdminPlanningReads.tsx");
const rehearsalReadModel = read("lib/rehearsals/read-model.ts");
const practiceReads = `${read("lib/practice/read-model.ts")}\n${read(
  "lib/pieces/read-model.ts",
)}`;
const docs = `${read("docs/development/ENSEMBLES.md")}\n${read(
  "docs/V2_PROGRESS.md",
)}`;

for (const route of [
  "app/o/[organizationId]/e/[ensembleId]/admin/rehearsals/[rehearsalId]/wrap-up/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/rehearsals/[rehearsalId]/page.tsx",
]) {
  assert.equal(existsSync(path.join(root, route)), true, `${route} is missing`);
}

assert.match(harness, /^\\set ON_ERROR_STOP on/mu);
assert.match(harness, /\bbegin;/u);
assert.match(harness, /rollback;[\s\S]*residue_rollback/u);
assert.doesNotMatch(harness, /(?:postgresql|postgres):\/\/|supabase\.co|\bcommit\b/iu);

assert.match(tableSql("public.practice_assignments"), /source_rehearsal_id uuid/u);
assert.match(tableSql("public.rehearsal_practice_sections"), /target_voice_group_id uuid/u);
assert.match(functionSql("public.save_rehearsal_wrap_up"), /SECURITY DEFINER[\s\S]*private\.can_manage_rehearsal/u);
assert.match(baseline, /ALTER FUNCTION public\.save_rehearsal_wrap_up\(.*\) OWNER TO phase3_control_plane_owner;/u);
assert.match(baseline, /REVOKE ALL ON FUNCTION public\.save_rehearsal_wrap_up\(/u);
assert.doesNotMatch(baseline, /CREATE TABLE public\.rehearsal_ensembles/u);

assert.match(core, /validateRehearsalWrapUpDraft/u);
assert.match(core, /new Set\(pieceIds\)/u);
assert.match(loader, /archive_summary/u);
assert.match(loader, /summary:\s*rehearsal\.archive_summary \?\? ""/u);
assert.doesNotMatch(
  loader,
  /summary:[\s\S]{0,160}(?:planned_notes|description)/u,
);
assert.match(loader, /hasActuallyRehearsedPieces/u);
assert.match(loader, /source_rehearsal_id/u);
assert.match(action, /runCanonicalEnsembleAdminMutation/u);
assert.match(action, /save_rehearsal_wrap_up/u);
assert.match(action, /buildEnsembleScopedPath/u);
assert.doesNotMatch(action, /service_role|SUPABASE_SERVICE_ROLE_KEY/u);
assert.match(legacyArchiveAction, /persistedPracticeSectionTargets/u);
assert.match(legacyArchiveAction, /target_voice_group_id:/u);

for (const step of [
  "steps.summary",
  "steps.assignments",
  "steps.passages",
  "steps.review",
]) {
  assert.ok(component.includes(step), `missing wizard step ${step}`);
}
assert.match(component, /crypto\.randomUUID\(\)/u);
assert.match(component, /sm:grid-cols-2/u);
assert.match(component, /min-h-1[12]/u);
assert.match(component, /data-attendance-roster/u);
assert.doesNotMatch(component, /overflow-x-auto/u);
assert.match(rehearsalDetail, /!rehearsal\.is_cancelled[\s\S]*wrapUpHref/u);
assert.match(
  rehearsalList,
  /!rehearsal\.is_cancelled[\s\S]*adminRehearsalPath\(model, rehearsal\.id, "wrap-up"\)/u,
);

assert.match(rehearsalReadModel, /source_rehearsal_fke/u);
assert.match(rehearsalReadModel, /target_voice_group_id/u);
assert.match(practiceReads, /filterVisiblePracticeSections/u);
assert.match(
  practiceReads,
  /ensemble_practice_section_audiences_section_fkey/u,
);

const english = JSON.parse(read("messages/en.json"));
const german = JSON.parse(read("messages/de.json"));
for (const locale of [english, german]) {
  assert.equal(typeof locale.rehearsalWrapUp.title, "string");
  assert.equal(typeof locale.rehearsalWrapUp.steps.review, "string");
  assert.equal(typeof locale.rehearsals.wrapUpPublished, "string");
}

for (const contract of [
  "Guided Rehearsal Wrap-up",
  "practice_assignments",
  "rehearsal_practice_sections",
  "rehearsals.ensemble_id",
]) {
  assert.ok(docs.includes(contract), `missing documentation contract: ${contract}`);
}

const detailsHarness = read("supabase/tests/rehearsal_wrap_up_details_harness.sql");
const audiencesHarness = read("supabase/tests/rehearsal_wrap_up_audiences_harness.sql");
const coreBundle = await build({
  entryPoints: ["lib/rehearsal-wrap-up-core.ts"], bundle: true,
  platform: "node", format: "esm", write: false,
});
const { validateRehearsalWrapUpDraft } = await import(
  `data:text/javascript;base64,${Buffer.from(coreBundle.outputFiles[0].text).toString("base64")}`
);
const uuid = (n) => `8a400000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const assignment = {
  id: uuid(10), title: "Shared task", description: "", dueAt: "",
  pieceId: "", targetRehearsalId: "", audienceScope: "selected",
  voiceGroupIds: [uuid(1), uuid(2)],
};
const draft = {
  summary: "Recap", pieceIds: [], sections: [], attendance: [],
  privateNotes: "", workedOnNotes: "", correctionNotes: "", homeworkNotes: "", pieceNotes: {},
};
const validateAssignment = (value) => validateRehearsalWrapUpDraft({ ...draft, assignments: [value] });
assert.deepEqual(validateAssignment(assignment).value.assignments[0], assignment);
assert.equal(validateAssignment({ ...assignment, audienceScope: "all", voiceGroupIds: [] }).ok, true);
for (const invalid of [
  { audienceScope: "selected", voiceGroupIds: [] },
  { audienceScope: "selected", voiceGroupIds: [uuid(1), uuid(1).toUpperCase()] },
  { audienceScope: "all", voiceGroupIds: [uuid(1)] },
  { audienceScope: null, voiceGroupIds: [] },
  { audienceScope: undefined, voiceGroupIds: [] },
  { audienceScope: "all", voiceGroupIds: undefined },
  { audienceScope: "wrong", voiceGroupIds: [] },
  { audienceScope: "selected", voiceGroupIds: null },
  { audienceScope: "selected", voiceGroupIds: [null] },
  { audienceScope: "selected", voiceGroupIds: ["wrong"] },
  { audienceScope: "selected", voiceGroupIds: Array.from({ length: 51 }, (_, i) => uuid(i + 1)) },
]) {
  assert.deepEqual(validateAssignment({ ...assignment, ...invalid }), { ok: false, error: "assignment_invalid" });
}
const legacy = { ...assignment };
delete legacy.audienceScope;
delete legacy.voiceGroupIds;
assert.deepEqual(validateAssignment({ ...legacy, voiceGroupId: uuid(1) }).value.assignments[0], {
  ...legacy, audienceScope: "selected", voiceGroupIds: [uuid(1)],
});
assert.equal(validateAssignment({ ...legacy, voiceGroupId: "" }).value.assignments[0].audienceScope, "all");
const privateNotesHarness = read("supabase/tests/rehearsal_private_notes_harness.sql");
// Exercise the classic editor's real field guard too: its scoped action rejects
// new fields unless they are explicitly approved, before reaching the database.
const scopedActions = read("lib/actions/scoped-admin-mutations.ts");
const archiveFields = scopedActions.match(
  /saveScopedRehearsalArchiveNotesAction = scopedEnsembleFormMutation\(saveRehearsalArchiveNotesAction, mutationFieldsWithPatterns\((\[[^\]]+\])/u,
);
assert.ok(archiveFields, "Archive editor field policy is missing");
const inputBundle = await build({
  entryPoints: ["lib/actions/admin-mutation-input.ts"],
  bundle: true, format: "esm", write: false,
  plugins: [{ name: "server-only-test", setup(builder) {
    builder.onResolve({ filter: /^server-only$/ }, () => ({ path: "server-only", namespace: "test" }));
    builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "", loader: "js" }));
  } }],
});
const guard = await import(`data:text/javascript;base64,${Buffer.from(inputBundle.outputFiles[0].text).toString("base64")}`);
const archivePolicy = guard.mutationFields(...JSON.parse(archiveFields[1]));
const archiveForm = new FormData();
archiveForm.set("id", "8a800000-0000-4000-8000-000000000001");
archiveForm.set("private_notes", "Leadership only");
assert.doesNotThrow(() => guard.assertApprovedMutationFields(archiveForm, archivePolicy));
archiveForm.set("organization_id", "injected");
assert.throws(() => guard.assertApprovedMutationFields(archiveForm, archivePolicy), /unsupported field/u);
const sqlResult = runPsql(
  harness.replace("rollback;", () => `${detailsHarness}\n${privateNotesHarness}\n${audiencesHarness}\nrollback;`),
);
assert.ok(sqlResult.stdout.includes("WRAP_UP|PASS|details_atomic_save"));
assert.ok(sqlResult.stdout.includes("WRAP_UP|PASS|multi_group_audiences_and_authorization"));
assert.ok(sqlResult.stdout.includes("WRAP_UP|PASS|private_notes_authorization_and_atomic_save"));
for (const marker of [
  "authorized_canonical_multiple_items",
  "invalid_payload_and_cross_ensemble_denied",
  "idempotent_retry",
  "member_voice_group_visibility",
  "reopen_edit",
  "member_publish_denied",
  "inactive_member_denied",
  "function_hardening",
  "residue_rollback",
]) {
  assert.ok(
    sqlResult.stdout.includes(`WRAP_UP|PASS|${marker}`),
    `missing marker ${marker}\n${sqlResult.stdout}`,
  );
}

console.log("Guided rehearsal wrap-up checks passed");

function runPsql(input) {
  const result = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      localDatabaseContainer(),
      "psql",
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      "-At",
    ],
    {
      cwd: root,
      encoding: "utf8",
      input,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    },
  );
  assert.equal(
    result.status,
    0,
    (result.stderr || result.stdout || "Wrap-up SQL harness failed").trim(),
  );
  return result;
}
