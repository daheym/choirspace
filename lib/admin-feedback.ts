export const adminFeedbackMessages = {
  assignment_created: "assignment_created",
  assignment_deleted: "assignment_deleted",
  calendar_event_created: "calendar_event_created",
  calendar_event_deleted: "calendar_event_deleted",
  file_deleted: "file_deleted",
  learning_created: "learning_created",
  learning_deleted: "learning_deleted",
  map_deleted: "map_deleted",
  member_approved: "member_approved",
  member_deactivated: "member_deactivated",
  member_deleted: "member_deleted",
  member_reactivated: "member_reactivated",
  member_rejected: "member_rejected",
  member_removed: "member_removed",
  member_updated: "member_updated",
  member_invited: "member_invited",
  member_created: "member_created",
  guest_created: "guest_created",
  invitation_resent: "invitation_resent",
  invitation_cancelled: "invitation_cancelled",
  invitation_deleted: "invitation_deleted",
  invitation_resend_failed: "invitation_resend_failed",
  invitation_resend_accepted: "invitation_resend_accepted",
  invitation_resend_cooldown: "invitation_resend_cooldown",
  invitation_cancel_failed: "invitation_cancel_failed",
  invitation_delete_failed: "invitation_delete_failed",
  member_action_active_membership_conflict: "member_action_active_membership_conflict",
  member_action_admin_management_restricted: "member_action_admin_management_restricted",
  member_action_invitation_conflict: "member_action_invitation_conflict",
  member_action_last_owner: "member_action_last_owner",
  member_action_permission_denied: "member_action_permission_denied",
  member_action_stale: "member_action_stale",
  member_action_unavailable: "member_action_unavailable",
  member_action_failed: "member_action_failed",
  passage_deleted: "passage_deleted",
  piece_created: "piece_created",
  piece_deleted: "piece_deleted",
  piece_status_updated: "piece_status_updated",
  reference_recording_deleted: "reference_recording_deleted",
  project_created: "project_created",
  project_deleted: "project_deleted",
  recording_deleted: "recording_deleted",
  recording_saved: "recording_saved",
  rehearsal_created: "rehearsal_created",
  rehearsal_deleted: "rehearsal_deleted",
} as const;

export type AdminFeedbackKey = keyof typeof adminFeedbackMessages;

export const adminFeedbackErrorKeys = new Set<AdminFeedbackKey>([
  "invitation_resend_failed",
  "invitation_cancel_failed",
  "invitation_delete_failed",
  "member_action_active_membership_conflict",
  "member_action_admin_management_restricted",
  "member_action_invitation_conflict",
  "member_action_last_owner",
  "member_action_permission_denied",
  "member_action_stale",
  "member_action_unavailable",
  "member_action_failed",
]);

// A cooldown is not a failure: nothing was lost or broken, the admin just
// needs to wait a moment before Supabase Auth will accept another send to
// the same address. It gets its own neutral tone instead of the error tone.
export const adminFeedbackInfoKeys = new Set<AdminFeedbackKey>([
  "invitation_resend_cooldown",
  // Not a failure either: the invitation already did its job. Resending would
  // rebuild onboarding state on top of a membership that is already active.
  "invitation_resend_accepted",
]);

export function adminFeedbackUrl(path: string, feedback: AdminFeedbackKey) {
  return `${path}${path.includes("?") ? "&" : "?"}feedback=${feedback}`;
}

function lifecycleErrorDetails(error: unknown) {
  if (typeof error === "string") return { code: "", message: error };
  if (error instanceof Error) return { code: "", message: error.message };
  if (error && typeof error === "object") {
    const candidate = error as { code?: unknown; message?: unknown };
    return {
      code: typeof candidate.code === "string" ? candidate.code : "",
      message: typeof candidate.message === "string" ? candidate.message : "",
    };
  }
  return { code: "", message: "" };
}

/** Maps lifecycle refusals to safe, localized feedback without exposing RPC text. */
export function adminLifecycleFeedbackKey(error: unknown): AdminFeedbackKey {
  const { code, message } = lifecycleErrorDetails(error);
  const text = `${code} ${message}`.toLowerCase();

  if (text.includes("admin_management_restricted_to_owner")) {
    return "member_action_admin_management_restricted";
  }

  if (
    code === "PGRST202" ||
    code === "42883" ||
    text.includes("member removal capability")
  ) {
    return "member_action_unavailable";
  }
  if (text.includes("last_owner") || (text.includes("owner") && text.includes("transfer"))) {
    return "member_action_last_owner";
  }
  if (
    text.includes("active_membership_conflict") ||
    text.includes("membership_exists") ||
    text.includes("active membership") ||
    (text.includes("already has") && text.includes("membership")) ||
    (text.includes("bereits") && text.includes("mitgliedschaft"))
  ) {
    return "member_action_active_membership_conflict";
  }
  if (text.includes("invitation_lifecycle_conflict")) {
    return "member_action_invitation_conflict";
  }
  if (
    code === "P0002" ||
    text.includes("membership was not found") ||
    text.includes("invitation was not found") ||
    text.includes("not available") ||
    text.includes("stale")
  ) {
    return "member_action_stale";
  }
  if (
    code === "42501" ||
    text.includes("not authorized") ||
    text.includes("permission denied") ||
    text.includes("unauthorized")
  ) {
    return "member_action_permission_denied";
  }
  return "member_action_failed";
}
