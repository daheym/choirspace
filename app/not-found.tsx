import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { WorkspacePageHeader } from "@/components/workspace/Workspace";

export default async function NotFoundPage() {
  const t = await getTranslations("states");

  return (
    <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-10 sm:px-6 lg:px-8">
      <WorkspacePageHeader
        description={t("notFoundDescription")}
        eyebrow={t("notFoundEyebrow")}
        title={t("notFoundTitle")}
      />
      <Link
        className="inline-flex min-h-11 items-center rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)]"
        href="/"
      >
        {t("backHome")}
      </Link>
    </main>
  );
}
