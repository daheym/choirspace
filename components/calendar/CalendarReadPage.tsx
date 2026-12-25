import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { CalendarList } from "@/components/CalendarList";
import { PageHeader } from "@/components/PageHeader";
import {
  loadMemberCalendarItems,
  type CalendarReadContext,
} from "@/lib/calendar/read-model";

export type CalendarReadNavigation = Readonly<{
  archiveHref: string;
  concertHref: (concertId: string) => string;
  listHref: string;
  rehearsalHref: (ensembleId: string, rehearsalId: string) => string;
}>;

export async function CalendarReadPage({
  context,
  navigation,
  period,
  renderActivity,
}: {
  context: CalendarReadContext;
  navigation: CalendarReadNavigation;
  period: "upcoming" | "past";
  renderActivity?: () => ReactNode;
}) {
  const [t, loadedItems] = await Promise.all([
    getTranslations("calendar"),
    loadMemberCalendarItems(context, period),
  ]);
  const items = loadedItems.map((item) => ({
    ...item,
    href:
      item.type === "rehearsal"
        ? item.ensembleId
          ? navigation.rehearsalHref(item.ensembleId, item.id)
          : null
        : item.type === "concert"
          ? navigation.concertHref(item.id)
          : null,
  }));
  const isArchive = period === "past";

  return (
    <div className={isArchive ? "space-y-5" : "space-y-4"}>
      {renderActivity?.()}
      {isArchive ? (
        <BackLink href={navigation.listHref}>{t("backToCalendar")}</BackLink>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader title={isArchive ? t("archive") : t("title")}>
          <p className="text-slate-600">
            {isArchive ? t("archiveDescription") : t("description")}
          </p>
        </PageHeader>
        <Link
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800"
          href={isArchive ? navigation.listHref : navigation.archiveHref}
        >
          {isArchive ? t("upcomingDates") : t("archive")}
        </Link>
      </div>

      <CalendarList
        emptyText={isArchive ? t("noPast") : undefined}
        items={items}
      />
    </div>
  );
}
