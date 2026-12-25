import { getTranslations } from "next-intl/server";
import { OfflineSnapshot } from "@/components/OfflineSnapshot";
import { WorkspacePageHeader } from "@/components/workspace/Workspace";
import { PRODUCT_NAME } from "@/config/product";

export default async function OfflinePage() {
  const t = await getTranslations("offline");

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <WorkspacePageHeader
        description={t("overview.description")}
        eyebrow={PRODUCT_NAME}
        title={t("title")}
      />
      <OfflineSnapshot />
    </main>
  );
}
