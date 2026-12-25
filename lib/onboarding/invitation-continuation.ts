import "server-only";

import { createClient } from "@/lib/supabase/server";

export const INVITATION_CONTINUATION_PATH = "/auth/invitation";

/**
 * The one open admin invitation the *authenticated* identity may still resume.
 *
 * An invited recipient whose membership is still `pending` has not been
 * refused anything -- their invitation simply has not been consumed yet -- so
 * every decision point that would otherwise park a historical pending
 * membership on the approval page asks this first.
 *
 * There is no trust in a URL here and no privileged client: the read runs on
 * the caller's own request client, and the deployed `Recipients read their
 * valid invitation` policy already restricts it to `auth_user_id = auth.uid()`
 * **and** an `email_normalized` equal to the address in the caller's JWT. That
 * is the "invitation belongs to this identity" check, enforced by the database
 * rather than restated here. The filters below narrow it further to an
 * invitation that is actually resumable, and only an opaque invitation id ever
 * leaves this function.
 */
export async function resolveInvitationContinuationPath(): Promise<string | null> {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;

  if (!userId) {
    return null;
  }

  const { data, error } = await supabase
    .from("choir_invitations")
    .select("id, expires_at")
    .eq("auth_user_id", userId)
    .eq("onboarding_method", "admin_invite")
    .eq("delivery_status", "sent")
    .is("accepted_at", null)
    .is("cancelled_at", null)
    .order("invited_at", { ascending: false })
    .limit(1);

  const invitation = data?.[0];
  if (error || !invitation) {
    return null;
  }

  // The RLS policy already rejects an expired invitation, but the boundary is
  // repeated here so a resumable link is decided by one rule that is visible in
  // the application too, rather than only by the row disappearing.
  if (
    invitation.expires_at &&
    new Date(invitation.expires_at).getTime() <= Date.now()
  ) {
    return null;
  }

  return `${INVITATION_CONTINUATION_PATH}?invitation=${encodeURIComponent(invitation.id)}`;
}
