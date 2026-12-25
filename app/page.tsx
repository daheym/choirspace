import { ACCOUNT_DELETION_PENDING_PATH, isAccountDeletionPending } from "@/lib/account-deletion/pending-lock";
import { redirect } from "next/navigation";
import { getUserAndProfile } from "@/lib/auth";
import { resolveInvitationContinuationPath } from "@/lib/onboarding/invitation-continuation";
import { buildOrganizationRootPath } from "@/lib/access/organization-route";

export default async function Home() {
  if (await isAccountDeletionPending()) redirect(ACCOUNT_DELETION_PENDING_PATH);

  const { status, choirContext } = await getUserAndProfile({
    allowGuests: true,
    allowPendingInactive: true,
  });

  if (choirContext) {
    redirect(buildOrganizationRootPath(choirContext.organizationId));
  }

  const invitationContinuation = await resolveInvitationContinuationPath();
  if (invitationContinuation) {
    redirect(invitationContinuation);
  }

  if (status === "pending") {
    redirect("/pending-approval");
  }

  redirect("/inactive-account");
}
