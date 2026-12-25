import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LogoutForm } from "@/components/LogoutForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";
import { getAccountDeletionLock } from "@/lib/account-deletion/pending-lock";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("accountDeletion.pending");
  return { title: t("title") };
}

/**
 * Where a closed account lands, and where every locked session is sent.
 *
 * Reachable without a session on purpose: the deletion request revokes every
 * session for the identity, so the person arrives here signed out. A session
 * that is still holding an unexpired access token arrives here too, and is
 * offered the sign-out that clears its cookies and local caches.
 *
 * Membership deletion has committed. The cleanup worker removes the
 * sign-in identity once the remaining reference checks pass.
 */
export default async function AccountDeletedPage() {
  const [{ pending }, t, buttons] = await Promise.all([
    getAccountDeletionLock(),
    getTranslations("accountDeletion.pending"),
    getTranslations("buttons"),
  ]);

  // An authenticated session with no pending request has no business here; a
  // signed-out visitor sees the closing copy, which is where the deletion flow
  // leaves the person once every session has been revoked.
  if (!pending) {
    const supabase = await createClient();
    const { data: claimsData } = await supabase.auth.getClaims();
    if (claimsData?.claims.sub) {
      redirect("/");
    }
  }

  return (
    <WorkspaceAuthShell description={t("description")} title={t("title")}>
      <p className="rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-4 py-3 text-sm leading-6 text-[var(--workspace-text-muted)]">
        {t("retentionNote")}
      </p>
      {pending ? (
        <LogoutForm buttonClassName="mt-5 min-h-11 w-full rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60">
          {buttons("signOut")}
        </LogoutForm>
      ) : (
        <Link
          className="mt-5 inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--workspace-border)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)]"
          href="/login"
        >
          {t("backToSignIn")}
        </Link>
      )}
    </WorkspaceAuthShell>
  );
}
