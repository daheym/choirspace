/**
 * Authoritative release-time classification of every foreign key that targets
 * `auth.users` in the final schema. The release check compares all structural
 * fields with PostgreSQL in both directions, so a new dependency remains
 * unsupported until it is consciously added here.
 */
export const AUTH_USER_DEPENDENCY_CLASSIFICATIONS = [
  "SAFE_CASCADE",
  "SAFE_SET_NULL",
  "MUST_BE_ABSENT_BEFORE_DELETE",
  "EXPECTED_QUEUE_INTERNAL",
  "UNSUPPORTED_BLOCKER",
] as const;

export type AuthUserDependencyClassification =
  (typeof AUTH_USER_DEPENDENCY_CLASSIFICATIONS)[number];

export type AuthUserDependency = Readonly<{
  schema: string;
  table: string;
  column: string;
  constraint: string;
  deleteAction: "CASCADE" | "SET NULL" | "NO ACTION" | "RESTRICT";
  nullable: boolean;
  classification: AuthUserDependencyClassification;
  meaning: string;
}>;

export const AUTH_USER_DEPENDENCIES: readonly AuthUserDependency[] = [
  { schema: "auth", table: "identities", column: "user_id", constraint: "identities_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "GoTrue provider identity owned by the Auth user." },
  { schema: "auth", table: "mfa_factors", column: "user_id", constraint: "mfa_factors_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "GoTrue MFA factor owned by the Auth user." },
  { schema: "auth", table: "oauth_authorizations", column: "user_id", constraint: "oauth_authorizations_user_id_fkey", deleteAction: "CASCADE", nullable: true, classification: "SAFE_CASCADE", meaning: "GoTrue OAuth authorization owned by the Auth user." },
  { schema: "auth", table: "oauth_consents", column: "user_id", constraint: "oauth_consents_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "GoTrue OAuth consent owned by the Auth user." },
  { schema: "auth", table: "one_time_tokens", column: "user_id", constraint: "one_time_tokens_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "GoTrue one-time token owned by the Auth user." },
  { schema: "auth", table: "sessions", column: "user_id", constraint: "sessions_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "GoTrue session owned by the Auth user." },
  { schema: "auth", table: "webauthn_challenges", column: "user_id", constraint: "webauthn_challenges_user_id_fkey", deleteAction: "CASCADE", nullable: true, classification: "SAFE_CASCADE", meaning: "GoTrue WebAuthn challenge owned by the Auth user." },
  { schema: "auth", table: "webauthn_credentials", column: "user_id", constraint: "webauthn_credentials_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "GoTrue WebAuthn credential owned by the Auth user." },
  { schema: "private", table: "account_deletion_requests", column: "user_id", constraint: "account_deletion_requests_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "Completed self-service deletion request owned by the identity." },
  { schema: "private", table: "auth_identity_evaluation_queue", column: "user_id", constraint: "auth_identity_evaluation_queue_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "EXPECTED_QUEUE_INTERNAL", meaning: "Worker queue row intentionally disappears with the Auth identity after durable audit is written." },
  { schema: "private", table: "identity_audit_events", column: "actor_user_id", constraint: "identity_audit_events_actor_user_id_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Account deletion evidence and opaque target survive while the live actor link is anonymized." },
  { schema: "public", table: "choir_invitations", column: "auth_user_id", constraint: "choir_invitations_auth_user_id_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Invitation identity link; open invitations are separately required to be absent." },
  { schema: "public", table: "choir_invitations", column: "invited_by", constraint: "choir_invitations_invited_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Invitation issuer attribution may anonymize without deleting the invitation." },
  { schema: "public", table: "measure_time_maps", column: "imported_by", constraint: "measure_time_maps_imported_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Shared timing map survives while importer attribution is anonymized." },
  { schema: "public", table: "organization_audit_events", column: "actor_user_id", constraint: "organization_audit_events_actor_user_id_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Choir audit evidence survives while its live actor link is anonymized." },
  { schema: "public", table: "organization_memberships", column: "approved_by", constraint: "organization_memberships_approved_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Membership approval attribution may anonymize without deleting the membership." },
  { schema: "public", table: "organization_memberships", column: "deactivated_by", constraint: "organization_memberships_deactivated_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Membership deactivation attribution may anonymize without deleting the membership." },
  { schema: "public", table: "organization_memberships", column: "rejected_by", constraint: "organization_memberships_rejected_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Membership rejection attribution may anonymize without deleting the membership." },
  { schema: "public", table: "organization_memberships", column: "user_id", constraint: "organization_memberships_user_id_fkey", deleteAction: "NO ACTION", nullable: false, classification: "MUST_BE_ABSENT_BEFORE_DELETE", meaning: "Any membership, in any state, structurally blocks global identity deletion." },
  { schema: "public", table: "pdf_annotation_layers", column: "owner_user_id", constraint: "pdf_annotation_layers_owner_user_id_fkey", deleteAction: "CASCADE", nullable: true, classification: "SAFE_CASCADE", meaning: "Personal layer owned only by the deleting user. Shared layers have no owner and survive creator deletion." },
  { schema: "public", table: "pdf_annotations", column: "user_id", constraint: "pdf_annotations_user_id_fkey", deleteAction: "CASCADE", nullable: true, classification: "SAFE_CASCADE", meaning: "Personal PDF annotation owned only by the deleting user; another user's annotations are isolated." },
  { schema: "public", table: "playback_sets", column: "created_by", constraint: "playback_sets_created_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Shared playback set survives while creator attribution is anonymized." },
  { schema: "public", table: "profiles", column: "approved_by", constraint: "profiles_approved_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Compatibility profile approval attribution may anonymize." },
  { schema: "public", table: "profiles", column: "deactivated_by", constraint: "profiles_deactivated_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Compatibility profile deactivation attribution may anonymize." },
  { schema: "public", table: "profiles", column: "id", constraint: "profiles_id_fkey", deleteAction: "NO ACTION", nullable: false, classification: "MUST_BE_ABSENT_BEFORE_DELETE", meaning: "A surviving compatibility profile structurally blocks global identity deletion." },
  { schema: "public", table: "profiles", column: "rejected_by", constraint: "profiles_rejected_by_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Compatibility profile rejection attribution may anonymize." },
  { schema: "public", table: "rehearsal_attendance", column: "user_id", constraint: "rehearsal_attendance_user_id_fkey", deleteAction: "SET NULL", nullable: true, classification: "SAFE_SET_NULL", meaning: "Attendance history is anonymized before member removal and survives global deletion." },
  { schema: "public", table: "user_activity_summary", column: "user_id", constraint: "user_activity_summary_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "Live per-user engagement summary, removed from the choir before global deletion." },
  { schema: "public", table: "user_piece_activity", column: "user_id", constraint: "user_piece_activity_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "Live per-user practice activity, removed from the choir before global deletion." },
  { schema: "public", table: "user_resource_activity", column: "user_id", constraint: "user_resource_activity_user_id_fkey", deleteAction: "CASCADE", nullable: false, classification: "SAFE_CASCADE", meaning: "Live per-user resource activity, removed from the choir before global deletion." },
] as const;
