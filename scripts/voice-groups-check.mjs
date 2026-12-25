import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

async function importTypeScriptModule(relativePath) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [relativePath],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
  });

  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}

const voiceGroups = await importTypeScriptModule("lib/voice-groups.ts");
import { baseline as migration, functionSql, tableSql, policySql } from "./lib/schema-contract.mjs";
const groupA = "10000000-0000-4000-8000-000000000001";
const groupB = "10000000-0000-4000-8000-000000000002";

// Untargeted rehearsals default to all ensemble participants.
assert.match(tableSql("public.rehearsals"), /audience_scope text DEFAULT 'all'::text NOT NULL/u);

// 2. Sectionals and all selected audiences require at least one group.
assert.equal(
  voiceGroups.validateVoiceAudience({
    audienceScope: "all",
    rehearsalType: "sectional",
    voiceGroupIds: [],
  }).error,
  "sectional_requires_selected",
);
assert.equal(
  voiceGroups.validateVoiceAudience({
    audienceScope: "selected",
    rehearsalType: "sectional",
    voiceGroupIds: [],
  }).error,
  "selected_requires_group",
);
assert.match(migration, /Sectional rehearsals require selected voice groups/);

// 3-6. Member and admin visibility semantics.
assert.equal(visible("selected", groupA, [groupA], false), true);
assert.equal(visible("selected", groupB, [groupA], false), false);
assert.equal(visible("selected", null, [groupA], false), false);
assert.equal(visible("all", null, [], false), true);
assert.equal(visible("selected", groupB, [groupA], true), true);
assert.equal(
  voiceGroups.isVoiceAudienceVisibleToMember(
    {
      audience_scope: "selected",
      practice_assignment_voice_groups: [
        {
          voice_group_id: groupA,
          voice_groups: {
            id: groupA,
            name: "Alto",
            short_name: null,
            sort_order: 10,
            is_active: true,
          },
        },
      ],
    },
    groupB,
  ),
  false,
);

// 7. Renaming changes display only; IDs remain the persisted relationship.
const renamedAudience = {
  audience_scope: "selected",
  rehearsal_voice_groups: [
    {
      voice_group_id: groupA,
      voice_groups: {
        id: groupA,
        name: "Sopran 1 renamed",
        short_name: "S1",
        sort_order: 10,
        is_active: true,
      },
    },
  ],
};
assert.deepEqual(voiceGroups.audienceVoiceGroupIds(renamedAudience), [groupA]);
assert.equal(voiceGroups.voiceAudienceLabel(renamedAudience, "Whole choir"), "S1");

// 8. Database references continue to block permanent deletion while the
// Organization-level management surface is no longer part of runtime.
assert.match(migration, /REFERENCES public\.voice_groups\(ensemble_id, id\) ON DELETE RESTRICT/u);

// 9. Inactive groups are excluded from new choices but retained when selected historically.
const inactive = {
  id: groupA,
  name: "Historical group",
  short_name: null,
  sort_order: 10,
  is_active: false,
};
assert.deepEqual(voiceGroups.selectableVoiceGroups([inactive]), []);
assert.deepEqual(voiceGroups.selectableVoiceGroups([inactive], [groupA]), [inactive]);
assert.match(migration, /Inactive voice groups cannot be selected for new assignments/);


// There is no global voice list or fixed SATB backfill on a new installation.
assert.doesNotMatch(migration, /^insert into public\.voice_groups/imu);
assert.match(tableSql("public.voice_groups"), /ensemble_id uuid NOT NULL/u);

// 12. Every member rehearsal surface selects audiences and relies on the same RLS policy.
for (const filePath of [
  "lib/rehearsals/read-model.ts",
  "lib/calendar/read-model.ts",
  "lib/member-home-view-model.ts",
  "lib/pwa-offline-data.ts",
]) {
  const source = read(filePath);
  assert.match(source, /rehearsal_voice_groups/);
  assert.doesNotMatch(source, /voice\.eq|assignmentVoiceFilter|sectionVoiceFilter/);
}
assert.match(policySql("Phase 6.5E read rehearsals", "public.rehearsals"), /private\.current_user_readable_rehearsals/u);
assert.match(
  read("lib/actions/calendar-batch.ts"),
  /create_rehearsal_batch_with_audience/,
);
functionSql("public.create_rehearsal_batch_with_audience");

// 12a. Member-facing surfaces rely on Ensemble-scoped RLS instead of a
// component-side global Voice Group visibility decision.
for (const filePath of [
  "components/practice/PracticeReadPage.tsx",
  "components/practice/DifficultPassagesReadPage.tsx",
  "components/PieceMemberPreview.tsx",
  "components/RehearsalDetails.tsx",
  "lib/member-home-view-model-core.ts",
  "lib/pwa-offline-data.ts",
]) {
  assert.doesNotMatch(read(filePath), /choirContext\.voiceGroupId/u);
  if (filePath.endsWith("/PieceMemberPreview.tsx")) {
    assert.match(read(filePath), /isVoiceAudienceVisibleToMember\(file, memberVoiceGroupId\)/u);
  } else {
    assert.doesNotMatch(read(filePath), /isVoiceAudienceVisibleToMember/u);
  }
}
assert.doesNotMatch(
  read("app/practice/page.tsx"),
  /\.order\("created_at", \{ ascending: false \}\)\s*\.limit\(1\)/,
);
assert.match(
  read("app/o/[organizationId]/e/[ensembleId]/practice/page.tsx"),
  /memberVoiceGroupId:\s*routeContext\.ensembleMembership\?\.voiceGroupId \?\? null/,
);
assert.match(
  read("app/o/[organizationId]/e/[ensembleId]/practice/difficult-passages/page.tsx"),
  /memberVoiceGroupId:\s*routeContext\.ensembleMembership\?\.voiceGroupId \?\? null/,
);

// Verify the final schema directly. The installation has no legacy columns.
for (const name of ["profiles", "practice_assignments", "practice_sections", "piece_files"]) {
  assert.doesNotMatch(tableSql("public." + name), /^\s+voice\s+/mu);
}
assert.doesNotMatch(migration, /CREATE FUNCTION private\.sync_(?:profile_legacy_voice|legacy_content_voice_audience)/u);
assert.match(migration, /CREATE INDEX practice_assignments_organization_ensemble_active_due_idx/u);
assert.match(migration, /CREATE INDEX practice_sections_active_measure_idx/u);
assert.doesNotMatch(read("types/database.ts"), /^\s+voice\??:/m);
assert.match(migration, /CREATE EXTENSION IF NOT EXISTS pg_cron/u);

// 14. Organization settings no longer own Voice Groups; the canonical new
// control plane always requires an explicit Ensemble.
const containedSettingsControls = read(
  "components/organization/OrganizationSettingsControls.tsx",
);
const containedSettingsActions = read("lib/actions/organization-settings.ts");
assert.doesNotMatch(containedSettingsControls, /VoiceGroupManager/u);
assert.doesNotMatch(
  containedSettingsActions,
  /saveVoiceGroupAction|setVoiceGroupActiveAction|deleteVoiceGroupAction|reorderVoiceGroupsAction/u,
);
assert.match(containedSettingsControls, /disabled=\{!controlsEnabled\}/);
assert.match(containedSettingsControls, /inert=\{!controlsEnabled\}/);
for (const rpc of [
  "create_ensemble_voice_group",
  "update_ensemble_voice_group",
  "set_ensemble_voice_group_active",
  "reorder_ensemble_voice_groups",
]) {
  assert.match(functionSql("public." + rpc), /target_ensemble_id uuid/u);
}

const en = JSON.parse(read("messages/en.json"));
const de = JSON.parse(read("messages/de.json"));
assert.equal(en.memberHome.rehearsalTypes.sectional, "Sectional");
assert.equal(de.memberHome.rehearsalTypes.sectional, "Stimmprobe");
assert.equal(de.admin.batchCalendar.rehearsalTypes.sectional, "Stimmprobe");
assert.equal(
  en.voiceGroups.management.deleteBlocked,
  "This group is still in use and cannot be deleted. Deactivate it or remove its references first.",
);

console.log("voice-group and audience checks passed");

function visible(audienceScope, memberVoiceGroupId, selectedVoiceGroupIds, isAdmin) {
  return voiceGroups.isVoiceAudienceVisible({
    audienceScope,
    isAdmin,
    memberVoiceGroupId,
    selectedVoiceGroupIds,
  });
}

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}
