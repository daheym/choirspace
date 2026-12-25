import "server-only";

import { AUTH_USER_DEPENDENCIES } from "./auth-user-dependency-catalog";

export { AUTH_USER_DEPENDENCIES } from "./auth-user-dependency-catalog";

export const AUTH_CASCADE_TABLES = [
  {
    table: "public.user_piece_activity",
    column: "user_id",
    deletionApproved: true,
    note:
      "Practice activity is removed when the member leaves the choir.",
  },
  {
    table: "public.user_resource_activity",
    column: "user_id",
    deletionApproved: true,
    note:
      "Learning-resource usage. Deleted during member removal "
      + "and additionally swept on its own retention schedule by the existing "
      + "cleanup-member-resource-activity job.",
  },
  {
    table: "public.user_activity_summary",
    column: "user_id",
    deletionApproved: true,
    note:
      "Compact live-engagement view, documented in its own migration as not an "
      + "event log. Deleted during member removal.",
  },
  {
    table: "public.pdf_annotation_layers",
    column: "owner_user_id",
    deletionApproved: true,
    note: "Personal layer cascades with its owner. Shared layers have no owner and survive creator removal.",
  },
  {
    table: "public.pdf_annotations",
    column: "user_id",
    deletionApproved: true,
    note:
      "Personal immutable marks, not organization history. The final Auth "
      + "deletion cascades only the exact user's annotations; lifecycle tests "
      + "prove another user's marks on the same PDF remain.",
  },
] as const;

export const AUTH_ANONYMIZED_ACTIVITY_TABLES = [
  {
    table: "public.rehearsal_attendance",
    column: "user_id",
    anonymizationApproved: true,
    note:
      "on delete set null, and anonymized during member removal before the "
      + "membership row is deleted (private.anonymize_organization_member_"
      + "attendance). The row survives with its rehearsal, attended status, and "
      + "voice_group_label_snapshot intact; anonymized_at is one-way and an "
      + "anonymized row is immutable. A global deletion can no longer erase or "
      + "silently detach an organization's rehearsal history.",
  },
  {
    table: "public.measure_time_maps",
    column: "imported_by",
    anonymizationApproved: true,
    note:
      "Authorship attribution on a shared artefact; losing it is the intended "
      + "behaviour of set null and costs no member history. Named created_by "
      + "here until the Batch B audit checked the live catalog; the column has "
      + "always been imported_by.",
  },
  {
    table: "public.organization_audit_events",
    column: "actor_user_id",
    anonymizationApproved: true,
    note:
      "on delete set null, verified against the live catalog. The organization "
      + "keeps the event, its action, its opaque actor_membership_id, and its "
      + "metadata; only the live link to a deleted Auth identity resolves to "
      + "null. PostgreSQL's referential set-null action does not fire the "
      + "append-only trigger, so the guard does not block it.",
  },
  {
    table: "private.identity_audit_events",
    column: "actor_user_id",
    anonymizationApproved: true,
    note:
      "on delete set null. Purpose-built to outlive its actor, and the table "
      + "the deletion service writes its own evidence to. target_id has no "
      + "foreign key at all, so the deleted identity survives there as opaque "
      + "technical evidence.",
  },
  {
    table: "public.choir_invitations",
    column: "auth_user_id",
    anonymizationApproved: true,
    note:
      "on delete set null, and therefore NOT a structural guarantee: an open "
      + "invitation would be silently stranded by a deletion. This is why "
      + "'zero open invitations anywhere' is an explicit condition of the "
      + "global predicate and is rechecked immediately before the Auth Admin "
      + "call.",
  },
] as const;

export const AUTH_BLOCKING_DEPENDENCIES = [
  {
    table: "public.organization_memberships",
    column: "user_id",
    deleteAction: "no action",
    note:
      "The structural backstop the whole design rests on: the database itself "
      + "refuses to delete an identity that still holds a membership in any "
      + "organization, in any status. Even a bug in the predicate cannot get "
      + "past it.",
  },
  {
    table: "public.profiles",
    column: "id",
    deleteAction: "no action",
    note:
      "Retained one-way compatibility projection of organization_memberships. "
      + "Deleted by the same trigger that removes the membership row, so it is "
      + "gone before an identity can become a candidate. Checked explicitly by "
      + "the predicate so drift is reported as a decision, not a constraint "
      + "violation.",
  },
] as const;

export const PROTECTED_HISTORICAL_TABLES = [
  "public.rehearsal_attendance",
  "public.organization_audit_events",
  "public.measure_time_maps",
] as const;

export const ATTENDANCE_ANONYMIZATION_APPROVED = true;

export const GLOBAL_AUTH_DELETION_CAPABILITY_RELEASED = true;

export class GlobalAuthDeletionDisabledError extends Error {
  constructor(readonly reason: string) {
    super("global_auth_deletion_disabled");
    this.name = "GlobalAuthDeletionDisabledError";
  }
}

/**
 * The single runtime entry point every deletion path must pass.
 *
 * Deliberately throws rather than returning a boolean: a gate that can be
 * ignored by not reading its result is not a gate. It is the classification
 * half only — `assertGlobalAuthIdentityDeletionExecutionEnabled` in
 * `global-identity-deletion.ts` is the deployment half, and the worker calls
 * both, in that order, before it claims anything.
 */
export function assertGlobalAuthDeletionAllowed(): void {
  const unsupportedDependency = AUTH_USER_DEPENDENCIES.find(
    (entry) => entry.classification === "UNSUPPORTED_BLOCKER",
  );
  if (unsupportedDependency) {
    throw new GlobalAuthDeletionDisabledError(
      `unsupported auth.users dependency ${unsupportedDependency.schema}.${unsupportedDependency.table}.${unsupportedDependency.column}`,
    );
  }

  const unclassifiedCascade = AUTH_CASCADE_TABLES.find(
    (entry) => !entry.deletionApproved,
  );
  if (unclassifiedCascade) {
    throw new GlobalAuthDeletionDisabledError(
      `retention decision pending for ${unclassifiedCascade.table}`,
    );
  }

  const unapprovedAnonymization = AUTH_ANONYMIZED_ACTIVITY_TABLES.find(
    (entry) => !entry.anonymizationApproved,
  );
  if (unapprovedAnonymization) {
    throw new GlobalAuthDeletionDisabledError(
      `anonymization not approved for ${unapprovedAnonymization.table}`,
    );
  }

  if (!ATTENDANCE_ANONYMIZATION_APPROVED) {
    throw new GlobalAuthDeletionDisabledError(
      "attendance anonymization has no approved implementation",
    );
  }

  if (!GLOBAL_AUTH_DELETION_CAPABILITY_RELEASED) {
    throw new GlobalAuthDeletionDisabledError(
      "the global Auth deletion service is not released",
    );
  }
}
