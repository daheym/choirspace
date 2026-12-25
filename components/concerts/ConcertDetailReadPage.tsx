import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import {
  ConcertSetlist,
  type ConcertReadNavigation,
} from "@/components/ConcertDetails";
import { RecordingCard } from "@/components/RecordingCard";
import {
  loadPublishedConcertDetailById,
  loadPublishedConcertDetailBySlug,
  type ConcertsReadContext,
} from "@/lib/concerts/read-model";
import { formatDateTime } from "@/lib/format";

type ConcertSelector =
  | Readonly<{ kind: "id"; value: string }>
  | Readonly<{ kind: "slug"; value: string }>;

export async function ConcertDetailReadPage({
  archiveHref,
  context,
  listHref,
  navigation,
  renderActivity,
  selector,
}: {
  archiveHref: string;
  context: ConcertsReadContext;
  listHref: string;
  navigation: ConcertReadNavigation;
  renderActivity?: (concertId: string) => ReactNode;
  selector: ConcertSelector;
}) {
  const [t, locale, detail] = await Promise.all([
    getTranslations("concerts"),
    getLocale(),
    selector.kind === "id"
      ? loadPublishedConcertDetailById(context, selector.value)
      : loadPublishedConcertDetailBySlug(context, selector.value),
  ]);

  if (!detail) {
    notFound();
  }

  const { concert, program, recordings } = detail;
  const isPastConcert = concert.starts_at
    ? concert.starts_at < new Date().toISOString()
    : false;
  const canLinkPieces =
    context.choirContext.role !== "guest" ||
    context.choirContext.guestCanViewSheetMusic;
  const hasProgramPieces = program.some((item) => item.item_type === "piece");
  const canStartConcertMode = canLinkPieces && (
    context.choirContext.role !== "guest" ||
    program.some((item) => item.item_type === "piece" && item.pieces !== null)
  );

  return (
    <article className="space-y-8">
      {renderActivity?.(concert.id)}
      <header className="space-y-3">
        <BackLink href={isPastConcert ? archiveHref : listHref}>
          {isPastConcert ? t("backToArchive") : t("backToConcerts")}
        </BackLink>
        <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
          {t("concert")}
        </p>
        <h1 className="text-3xl font-bold text-slate-950">{concert.title}</h1>
        {concert.starts_at ? (
          <p className="text-slate-600">
            {formatDateTime(concert.starts_at, locale)}
          </p>
        ) : null}
        {concert.location ? (
          <p className="text-slate-600">{concert.location}</p>
        ) : null}
        {canStartConcertMode && navigation.modeHref && hasProgramPieces ? (
          <div className="grid grid-cols-2 gap-2 pt-2 sm:flex">
            <Link
              className="inline-flex min-h-12 min-w-0 items-center justify-center rounded-lg bg-teal-700 px-2 py-3 text-center text-sm font-semibold text-white hover:bg-teal-800 sm:px-5 sm:text-base"
              href={navigation.modeHref(concert.id)}
            >
              {t("startConcertMode")}
            </Link>
            <Link
              className="inline-flex min-h-12 min-w-0 items-center justify-center rounded-lg border border-teal-700 px-2 py-3 text-center text-sm font-semibold text-teal-800 hover:bg-teal-50 sm:px-5 sm:text-base"
              href={`${navigation.modeHref(concert.id)}?prepare=1`}
            >
              {t("prepareOffline")}
            </Link>
          </div>
        ) : context.choirContext.role === "guest" && !canStartConcertMode ? (
          <div className="space-y-2 pt-2">
            <button
              aria-describedby="concert-mode-unavailable"
              className="inline-flex min-h-12 items-center rounded-lg bg-slate-200 px-5 py-3 font-semibold text-slate-500"
              disabled
              type="button"
            >
              {t("startConcertMode")}
            </button>
            <p className="text-sm text-slate-600" id="concert-mode-unavailable">
              {t("guestConcertModeUnavailable")}
            </p>
          </div>
        ) : null}
      </header>

      {concert.description ? (
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-950">{t("notes")}</h2>
          <p className="mt-2 leading-7 text-slate-700">
            {concert.description}
          </p>
        </section>
      ) : null}

      <ConcertSection title={t("recordings")}>
        {recordings.length > 0 ? (
          recordings.map((recording) => (
            <RecordingCard
              key={recording.id}
              navigation={{
                concertHref: navigation.detailHref,
                pieceHref: canLinkPieces ? navigation.pieceHref : null,
              }}
              recording={recording}
            />
          ))
        ) : (
          <EmptyText text={t("noRecordings")} />
        )}
      </ConcertSection>

      <ConcertSection title={t("setlist")}>
        {program.length > 0 ? (
          <ConcertSetlist canLinkPieces={canLinkPieces} navigation={navigation} setlist={program} />
        ) : (
          <EmptyText text={t("noSetlist")} />
        )}
      </ConcertSection>
    </article>
  );
}

function ConcertSection({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold text-slate-950">{title}</h2>
      {children}
    </section>
  );
}

function EmptyText({ text }: { text: string }) {
  return (
    <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
      {text}
    </p>
  );
}
