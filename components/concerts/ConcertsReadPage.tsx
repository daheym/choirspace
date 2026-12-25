import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import {
  ConcertCard,
  type ConcertReadNavigation,
} from "@/components/ConcertDetails";
import { PageHeader } from "@/components/PageHeader";
import { WorkspaceEmptyState } from "@/components/workspace/Workspace";
import {
  loadPublishedConcerts,
  type ConcertsReadContext,
} from "@/lib/concerts/read-model";

export async function ConcertsReadPage({
  archiveHref,
  context,
  listHref,
  navigation,
  period,
}: {
  archiveHref: string;
  context: ConcertsReadContext;
  listHref: string;
  navigation: ConcertReadNavigation;
  period: "upcoming" | "past";
}) {
  const [t, concerts] = await Promise.all([
    getTranslations("concerts"),
    loadPublishedConcerts(context, period),
  ]);
  const isArchive = period === "past";
  const canLinkPieces =
    context.choirContext.role !== "guest" ||
    context.choirContext.guestCanViewSheetMusic;

  return (
    <div className={isArchive ? "space-y-5" : "space-y-4"}>
      {isArchive ? (
        <BackLink href={listHref}>{t("backToConcerts")}</BackLink>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader title={isArchive ? t("archive") : t("title")}>
          <p className="text-slate-600">
            {isArchive ? t("archiveDescription") : t("description")}
          </p>
        </PageHeader>
        <Link
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800"
          href={isArchive ? listHref : archiveHref}
        >
          {isArchive ? t("nextConcert") : t("archive")}
        </Link>
      </div>
      {concerts.length > 0 ? (
        <div className="space-y-4">
          {concerts.map((concert) => (
            <ConcertCard
              canLinkPieces={canLinkPieces}
              key={concert.id}
              navigation={navigation}
              project={concert}
              title={isArchive ? "Past Concert" : undefined}
            />
          ))}
        </div>
      ) : (
        <WorkspaceEmptyState icon="users">
          {isArchive ? t("noPast") : t("noUpcoming")}
        </WorkspaceEmptyState>
      )}
    </div>
  );
}
