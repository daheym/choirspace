import { BackLink } from "@/components/BackLink";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { OfflineSnapshot } from "@/components/OfflineSnapshot";
import { PageHeader } from "@/components/PageHeader";
import { canUseOfflineMode } from "@/lib/offline/access";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getOrganizationRouteContextOrNotFound } from "../_route-context";

export default async function OrganizationOfflinePage({ params }: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const [context, t] = await Promise.all([
    getOrganizationRouteContextOrNotFound(organizationId),
    getTranslations("offline"),
  ]);
  if (!canUseOfflineMode(context.choirContext.role)) notFound();

  return (
    <div className="space-y-6">
      <BackLink href={buildOrganizationScopedPath(organizationId, ["profile"])}>
        {t("overview.backToProfile")}
      </BackLink>
      <PageHeader title={t("title")}><p>{t("overview.description")}</p></PageHeader>
      <OfflineSnapshot partition={{
        membershipId: context.choirContext.membershipId,
        organizationId: context.choirContext.organizationId,
        userId: context.choirContext.userId,
      }} />
    </div>
  );
}
