import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { PageHeader } from "@/components/PageHeader";
import {
  RehearsalCard,
  type RehearsalReadNavigation,
} from "@/components/RehearsalDetails";
import { WorkspaceEmptyState } from "@/components/workspace/Workspace";
import {
  loadVisibleRehearsals,
  type RehearsalsReadContext,
} from "@/lib/rehearsals/read-model";

export async function RehearsalsReadPage({
  archiveHref,
  context,
  listHref,
  navigation,
  period,
}: {
  archiveHref: string;
  context: RehearsalsReadContext;
  listHref: string;
  navigation: RehearsalReadNavigation;
  period: "upcoming" | "past";
}) {
  const [t, rehearsals] = await Promise.all([
    getTranslations("rehearsals"),
    loadVisibleRehearsals(context, period),
  ]);
  const isArchive = period === "past";
  const lastRehearsalIndex = isArchive
    ? rehearsals.findIndex((rehearsal) => !rehearsal.is_cancelled)
    : -1;

  return (
    <div className={isArchive ? "space-y-5" : "space-y-4"}>
      {isArchive ? (
        <BackLink href={listHref}>{t("backToRehearsals")}</BackLink>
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
          {isArchive ? t("nextRehearsal") : t("archive")}
        </Link>
      </div>

      {rehearsals.length > 0 ? (
        <div className="space-y-4">
          {rehearsals.map((rehearsal, index) => (
            <RehearsalCard
              key={rehearsal.id}
              navigation={navigation}
              rehearsal={rehearsal}
              title={
                isArchive
                  ? index === lastRehearsalIndex
                    ? "Last Rehearsal"
                    : "Archived Rehearsal"
                  : index === 0
                    ? "Next Rehearsal"
                    : "Upcoming Rehearsal"
              }
            />
          ))}
        </div>
      ) : (
        <WorkspaceEmptyState icon="microphone">
          {isArchive ? t("noArchivedNotes") : t("noRehearsals")}
        </WorkspaceEmptyState>
      )}
    </div>
  );
}
