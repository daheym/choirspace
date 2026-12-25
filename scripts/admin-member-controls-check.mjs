import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const json = (file) => JSON.parse(read(file));
const must = (condition, message) => assert.ok(condition, message);

const controls = read("components/admin/AdminMemberControls.tsx");
const directory = read("components/admin/AdminMemberDirectory.tsx");
const adminActions = read("lib/actions/admin.ts");
const scopedActions = read("lib/actions/scoped-admin-control-plane.ts");
const accountPage = read("app/account/delete/page.tsx");
const globalForm = read("components/account/AccountDeletionForm.tsx");
const confirmation = read("components/ConfirmationDialogSubmitButton.tsx");

// Admin surface: all mutations still go through the server action wrappers and
// the scoped control-plane capability, never through client-side lifecycle code.
must(controls.includes("deactivateScopedMemberAction"), "deactivate control missing");
must(controls.includes("reactivateScopedMemberAction"), "reactivate control missing");
must(controls.includes("removeScopedMemberAction"), "remove control missing");
must(controls.includes("cancelScopedMemberInvitationAction"), "withdraw control missing");
must(controls.includes('member.status === "active"'), "active-state controls missing");
must(controls.includes('member.status === "inactive"'), "inactive-state controls missing");
must(controls.includes('member.status === "pending"'), "pending-state controls missing");
must(/const canRemove =\s*member\.role !== "owner" &&\s*!isSelf &&\s*actorMayManageTargetAdmin/u.test(controls), "remove gate missing");
must(
  /\{role === "guest" \? \([\s\S]*guest_can_view_sheet_music[\s\S]*guest_access_expires_at[\s\S]*\) : null\}/u.test(
    controls,
  ),
  "guest-only controls are not gated by the selected Guest role",
);
must(
  controls.includes('className="contents"'),
  "member edit forms do not participate in the compact action layout",
);
must(
  controls.includes('className="order-2 flex flex-wrap gap-2"'),
  "member lifecycle controls are not consolidated into one action row",
);
must(
  /if \(\s*!showAuthorityNotice[\s\S]*!hasCompactActions[\s\S]*\) \{\s*return null;/u.test(
    controls,
  ),
  "empty member-action sections are still rendered",
);
const compactActionStart = controls.indexOf("{hasCompactActions ? (");
const compactActionEnd = controls.indexOf("</div>\n        ) : null}", compactActionStart);
const compactActions = controls.slice(compactActionStart, compactActionEnd);
const orderedActionMarkers = [
  "{canDeactivate ? (",
  "{canRemove ? (",
  "{canReject ? (",
  "<AdminInvitationControls",
  "{canTransferOwnership ? (",
];
let previousActionIndex = -1;
for (const marker of orderedActionMarkers) {
  const actionIndex = compactActions.indexOf(marker);
  must(actionIndex > previousActionIndex, `${marker} is out of order`);
  previousActionIndex = actionIndex;
}
must(
  !/<div>\s*<AdminMemberControls[\s\S]*?<\/div>/u.test(directory),
  "the directory keeps an empty wrapper when a member has no actions",
);
must(scopedActions.includes('"membership_administration"'), "scoped admin capability missing");
must(/requireAdmin\(\s*"membership_administration"/u.test(adminActions), "server admin authorization missing");
must(/rpc\("remove_organization_member", \{\s*target_membership_id: membershipId,/u.test(adminActions), "exact member target missing");
must(!adminActions.includes("target_organization_id"), "unexpected choir selector");
must(adminActions.includes('target.role === "owner"') && adminActions.includes("target.user_id === choirContext.userId"), "owner or self guard missing");

must(!controls.includes("window.confirm"), "lifecycle controls still use browser confirm");
must(confirmation.includes("showModal"), "destructive confirmation is not modal-based");
must(!confirmation.includes("window.confirm"), "confirmation component uses browser confirm");

must(!accountPage.includes("LeaveOrganizationForm"), "choir selection appeared on delete page");
must(accountPage.includes("AccountDeletionForm"), "global deletion form missing");
must(globalForm.includes("requestAccountDeletionAction"), "global deletion server action missing");
must(globalForm.includes("password"), "global re-authentication form missing");
must(globalForm.includes("confirm_account_deletion"), "typed global confirmation form missing");

const en = json("messages/en.json");
const de = json("messages/de.json");
for (const [locale, messages] of [["en", en], ["de", de]]) {
  must(messages.admin.removeMember, `${locale}: remove label missing`);
  must(messages.admin.deactivateMember, `${locale}: deactivate label missing`);
  must(messages.admin.reactivateMember, `${locale}: reactivate label missing`);
  must(messages.admin.memberOnboarding.actions.cancel, `${locale}: invitation label missing`);
  must(messages.admin.confirm.removeMember.includes("attendance") || messages.admin.confirm.removeMember.toLowerCase().includes("anwesenheit"), `${locale}: removal attendance wording missing`);
  must(messages.admin.feedback.member_action_last_owner, `${locale}: owner feedback missing`);
  must(messages.accountDeletion.blocked.soleOwner, `${locale}: owner guard missing`);
  for (const notice of [messages.accountDeletion.scopeWarning, messages.accountDeletion.pending.description]) {
    assert.match(notice, locale === "de" ? /Betreiber/u : /operator/u);
    assert.doesNotMatch(notice, /short waiting period|kurzen Wartezeit/iu);
  }
}
assert.equal(en.admin.removeMember, "Remove member");
assert.equal(de.admin.removeMember, "Mitglied entfernen");

console.log("Admin/Member Controls integration checks passed.");
