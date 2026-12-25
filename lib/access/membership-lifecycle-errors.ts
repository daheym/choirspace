export type MembershipLifecycleMessageKey =
  | "admin_management_restricted"
  | "invitation_lifecycle_conflict"
  | "last_owner"
  | "membership_not_found"
  | "permission_denied"
  | "active_membership_conflict";

const LIFECYCLE_TOKENS: ReadonlyArray<
  readonly [string, MembershipLifecycleMessageKey]
> = [
  ["admin_management_restricted_to_owner", "admin_management_restricted"],
  ["invitation_lifecycle_conflict", "invitation_lifecycle_conflict"],
  ["last_owner_requires_transfer", "last_owner"],
  ["Owner status changes require the ownership path", "last_owner"],
  ["Membership was not found", "membership_not_found"],
  ["Invitation was not found", "membership_not_found"],
  ["active_membership_conflict", "active_membership_conflict"],
  ["membership_exists", "active_membership_conflict"],
  ["permission denied", "permission_denied"],
  ["not authorized", "permission_denied"],
];

function errorText(error: unknown) {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const { message } = error as { message: unknown };
    return typeof message === "string" ? message : "";
  }
  return "";
}

export function membershipLifecycleMessageKey(
  error: unknown,
): MembershipLifecycleMessageKey | null {
  const text = errorText(error);
  if (!text) return null;

  for (const [token, key] of LIFECYCLE_TOKENS) {
    if (text.includes(token)) return key;
  }

  return null;
}
