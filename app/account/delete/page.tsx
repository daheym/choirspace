import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountDeletionForm } from "@/components/account/AccountDeletionForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";
import {
  ACCOUNT_DELETION_PENDING_PATH,
  getAccountDeletionLock,
} from "@/lib/account-deletion/pending-lock";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("accountExit");
  return { title: t("pageTitle") };
}

export default async function AccountExitPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();

  if (!claimsData?.claims.sub) {
    redirect(`/login?next=${encodeURIComponent("/account/delete")}`);
  }

  const lock = await getAccountDeletionLock();

  if (lock.pending) {
    redirect(ACCOUNT_DELETION_PENDING_PATH);
  }

  // The exit service is not part of this database. Offering the page would
  // promise something the deployment cannot do, so the route simply does not
  // exist here.
  if (!lock.capabilityAvailable) {
    notFound();
  }

  const [t, accountDeletion] = await Promise.all([
    getTranslations("accountExit"),
    getTranslations("accountDeletion"),
  ]);
  return (
    <WorkspaceAuthShell description={t("pageDescription")} title={t("pageTitle")}>
      <div className="space-y-5">
        <AccountDeletionForm />
        <Link
          className="inline-flex text-sm font-semibold text-[var(--workspace-accent)]"
          href="/"
        >
          {accountDeletion("back")}
        </Link>
      </div>
    </WorkspaceAuthShell>
  );
}
