import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ChoirContext } from "@/lib/access/organization-access";

export async function AccountSetupNotice({
  accountSetupStatus,
}: Pick<ChoirContext, "accountSetupStatus">) {
  if (
    !["setup_required", "delivery_failed"].includes(accountSetupStatus)
  ) return null;
  const t = await getTranslations("auth");
  return (
    <aside className="mx-auto my-3 flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--workspace-warning)] bg-[var(--workspace-warning-soft)] p-4 text-sm">
      <p>{t("unfinishedAccountSetup")}</p>
      <Link
        className="font-semibold text-[var(--workspace-accent-text)] underline"
        href="/account-setup"
      >
        {t("finishAccountSetup")}
      </Link>
    </aside>
  );
}
