import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  localDatabaseContainer,
  runLocalPsql,
} from "./local-database-check.mjs";

const root = process.cwd();
const dbContainer = localDatabaseContainer();
const read = (relativePath) =>
  readFileSync(path.join(root, relativePath), "utf8").replace(/\r\n/gu, "\n");
import { baseline as migration, functionSql } from "./lib/schema-contract.mjs";
const harness = read(
  "supabase/tests/phase6_5h2_ensemble_onboarding_assignments_harness.sql",
);
const onboarding = read("lib/actions/member-onboarding.ts");
const memberActions = read("lib/actions/admin.ts");
const formModel = read("lib/member-onboarding.ts");
const assignmentFields = read("components/admin/EnsembleAssignmentFields.tsx");
const directory = read("components/admin/AdminMemberDirectory.tsx");
const directoryModel = read("lib/admin/members.ts");
const profileAction = read("lib/actions/scoped-profile.ts");
const tenantAccess = read("lib/access/organization-access.ts");
const memberHome = `${read("lib/member-home-view-model.ts")}\n${read("lib/member-home-view-model-core.ts")}`;
const english = JSON.parse(read("messages/en.json"));
const german = JSON.parse(read("messages/de.json"));

assert.match(harness, /^\\set ON_ERROR_STOP on/mu);
assert.match(harness, /\bbegin;/u);
assert.match(harness, /rollback;[\s\S]*residue_rollback/u);
assert.doesNotMatch(
  harness,
  /(?:postgresql|postgres):\/\/|supabase\.co|fhkuezyltkmnylljjaoy|slbjlzmvhkxumrvzpwqi|^commit;$/imu,
);

assert.match(migration, /CREATE TABLE public\.choir_invitation_ensemble_assignments/u);
assert.match(migration, /choir_invitation_ensemble_assignments_invitation_ensemble_key UNIQUE \(invitation_id, ensemble_id\)/u);
assert.match(migration, /choir_invitation_ensemble_assignments_invitation_fkey FOREIGN KEY \(invitation_id\)/u);
assert.match(migration, /choir_invitation_ensemble_assignments_voice_group_fkey FOREIGN KEY \(ensemble_id, voice_group_id\)/u);
assert.match(migration, /ensure_active_voice_group_reference/u);
assert.match(migration, /ALTER TABLE public\.choir_invitation_ensemble_assignments ENABLE ROW LEVEL SECURITY/u);
assert.match(migration, /Organization managers read invitation Ensemble intent/u);
assert.doesNotMatch(migration, /^reset role;$/gimu);

for (const operation of [
  "create_ensemble_aware_organization_invitation",
  "ensure_ensemble_onboarding_membership",
  "apply_ensemble_onboarding_membership_state",
  "approve_member_with_ensemble_assignments",
  "update_member_ensemble_participation",
  "reactivate_member_with_ensemble_assignments",
  "update_profile_display_name",
  "accept_member_invitation",
]) {
  const body = migrationFunction(operation);
  assert.match(body, /SECURITY DEFINER\s+SET search_path TO ''/u);
  assert.match(body, /target_(?:membership|invitation)_id/u);
  assert.doesNotMatch(body, /target_organization_id/u);
}
assert.match(migrationFunction("accept_member_invitation"), /for update/u);
assert.match(migrationFunction("accept_member_invitation"), /replace_organization_member_ensemble_assignments/u);
assert.match(migrationFunction("accept_member_invitation"), /accepted_at = pg_catalog\.now\(\)/u);
assert.match(migrationFunction("update_member_ensemble_participation"), /replace_organization_member_ensemble_assignments/u);
assert.match(migrationFunction("reactivate_member_with_ensemble_assignments"), /ensemble\.status = 'active'/u);

assert.match(onboarding, /create_ensemble_aware_organization_invitation/u);
assert.match(onboarding, /ensure_ensemble_onboarding_membership/u);
assert.match(onboarding, /apply_ensemble_onboarding_membership_state/u);
assert.match(onboarding, /choir_invitation_ensemble_assignments/u);
assert.match(onboarding, /target_ensemble_assignments/u);
assert.match(memberActions, /approve_member_with_ensemble_assignments/u);
assert.match(memberActions, /update_member_ensemble_participation/u);
assert.match(memberActions, /reactivate_member_with_ensemble_assignments/u);
assert.match(formModel, /parseEnsembleAssignments/u);
assert.match(assignmentFields, /singleEnsembleAutomatic/u);
assert.match(assignmentFields, /voiceGroups\.map/u);
assert.match(directory, /formatAssignments/u);
assert.match(directoryModel, /choir_invitation_ensemble_assignments/u);
assert.match(profileAction, /update_profile_display_name/u);

const runtime = [
  onboarding,
  memberActions,
  formModel,
  assignmentFields,
  directory,
  directoryModel,
  profileAction,
  tenantAccess,
  memberHome,
].join("\n");
assert.doesNotMatch(runtime, /legacyOnboardingVoiceGroup/u);
assert.doesNotMatch(runtime, /choirContext\.voiceGroupId/u);
assert.doesNotMatch(runtime, /showInVoiceGroup/u);
assert.doesNotMatch(
  `${tenantAccess}\n${directoryModel}\n${profileAction}`,
  /organization_memberships[\s\S]{0,100}voice_group_id|show_in_voice_group/u,
);

for (const messages of [english, german]) {
  assert.equal(typeof messages.admin.memberOnboarding.ensembleAssignments, "string");
  assert.equal(typeof messages.admin.memberOnboarding.singleEnsembleAutomatic, "string");
  assert.equal(typeof messages.admin.memberOnboarding.multipleEnsemblesRequired, "string");
  assert.equal(typeof messages.admin.memberOnboarding.messages.invalid_ensemble_assignments, "string");
}

const sql = runPsql(harness);
for (const marker of [
  "single_ensemble_member_automatic",
  "single_ensemble_guest_automatic",
  "multi_required_admin_zero",
  "assignment_integrity_negatives",
  "acceptance_atomic_idempotent",
  "direct_create_multiple_assignments",
  "approval_rejects_invitation_membership",
  "approval_edit_role_invariants",
  "reactivation_explicit",
  "resend_intent_stable",
  "archived_ensemble_acceptance_conflict",
  "invitation_assignment_rls",
  "residue_rollback",
]) {
  assert.match(sql.stdout, new RegExp(`PHASE6_5H2\\|PASS\\|${marker}`, "u"));
}

const catalog = runPsql(String.raw`\set ON_ERROR_STOP on
do $catalog$
declare operation text; signature regprocedure;
begin
  foreach operation in array array[
    'public.create_ensemble_aware_organization_invitation(uuid,text,text,text,jsonb,boolean,timestamptz,text,timestamptz)',
    'public.ensure_ensemble_onboarding_membership(uuid,uuid,text,text,text,boolean)',
    'public.apply_ensemble_onboarding_membership_state(uuid,uuid,text,text,text)',
    'public.approve_member_with_ensemble_assignments(uuid,text,jsonb,boolean,timestamptz,text)',
    'public.update_member_ensemble_participation(uuid,text,jsonb,boolean,timestamptz)',
    'public.reactivate_member_with_ensemble_assignments(uuid,jsonb)',
    'public.update_profile_display_name(uuid,text)',
    'public.accept_member_invitation(uuid)'
  ] loop
    signature := operation::regprocedure;
    if not exists (
         select 1 from pg_proc
         where oid = signature
           and prosecdef
           and proowner = 'phase3_control_plane_owner'::regrole
           and 'search_path=""' = any(coalesce(proconfig, array[]::text[]))
       )
       or has_function_privilege('public', signature, 'EXECUTE')
       or has_function_privilege('anon', signature, 'EXECUTE')
       or has_function_privilege('service_role', signature, 'EXECUTE')
       or not has_function_privilege('authenticated', signature, 'EXECUTE') then
      raise exception '% privilege drift', operation;
    end if;
  end loop;
  if not exists (
       select 1 from pg_proc
       where oid = 'private.get_visible_ensemble_voice_group_members(uuid,uuid)'::regprocedure
         and proowner = 'phase3_authorization_owner'::regrole
         and prosecdef
         and 'search_path=""' = any(coalesce(proconfig, array[]::text[]))
     )
     or not has_function_privilege(
       'authenticated',
       'private.get_visible_ensemble_voice_group_members(uuid,uuid)',
       'EXECUTE'
     )
     or has_table_privilege('authenticated', 'public.choir_invitation_ensemble_assignments', 'INSERT,UPDATE,DELETE')
     or not has_table_privilege('authenticated', 'public.choir_invitation_ensemble_assignments', 'SELECT')
     or has_schema_privilege('phase3_control_plane_owner', 'public', 'CREATE')
     or has_schema_privilege('phase3_control_plane_owner', 'private', 'CREATE')
     or has_schema_privilege('phase3_authorization_owner', 'private', 'CREATE')
     or exists (
       select 1 from pg_auth_members
       where member = 'postgres'::regrole
         and grantor = 'postgres'::regrole
         and roleid in (
           'phase3_control_plane_owner'::regrole,
           'phase3_authorization_owner'::regrole
         )
     ) then
    raise exception 'H2 final catalog residue';
  end if;
end;
$catalog$;
select 'PHASE6_5H2|PASS|final_catalog_contract';`);
assert.match(catalog.stdout, /PHASE6_5H2\|PASS\|final_catalog_contract/u);

console.log("Phase 6.5H2 Ensemble-aware onboarding checks passed");

function migrationFunction(name) {
  return functionSql("public." + name);
}

function runPsql(input) {
  return { stdout: runLocalPsql(input, dbContainer, root) };
}
