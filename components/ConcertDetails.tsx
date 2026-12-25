import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { ConcertSetlistItem } from "@/lib/concerts/program";
import { formatDateTime } from "@/lib/format";
import type { Project } from "@/types/database";

export type ConcertReadNavigation = Readonly<{
  detailHref: (concertId: string) => string;
  modeHref?: (concertId: string) => string;
  pieceHref: ((pieceSlug: string) => string) | null;
}>;

type ConcertCardProps = {
  canLinkPieces?: boolean;
  compact?: boolean;
  navigation: ConcertReadNavigation;
  project: Project & { program: readonly ConcertSetlistItem[] };
  title?: "Next Concert" | "Past Concert";
};

export async function ConcertCard({
  canLinkPieces = true,
  compact = false,
  navigation,
  project,
  title = "Next Concert",
}: ConcertCardProps) {
  const t = await getTranslations("concerts");
  const locale = await getLocale();
  const titleLabel = title === "Past Concert" ? t("pastConcert") : t("nextConcert");

  return (
    <section className="rounded-xl border border-t-4 border-slate-200 border-t-[var(--workspace-accent)] bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
            {titleLabel}
          </p>
          <h2 className="mt-2 text-xl font-semibold text-slate-950">
            {project.title}
          </h2>
          {project.starts_at ? (
            <p className="mt-1 text-slate-700">{formatDateTime(project.starts_at, locale)}</p>
          ) : null}
          {project.location ? (
            <p className="mt-1 text-slate-700">{project.location}</p>
          ) : null}
        </div>
        <Link
          className="shrink-0 rounded-md border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800"
          href={navigation.detailHref(project.id)}
        >
          {t("view")}
        </Link>
      </div>

      {!compact && project.description ? (
        <p className="mt-4 text-sm leading-6 text-slate-600">{project.description}</p>
      ) : null}

      {project.program.length > 0 ? (
        <div className="mt-5 space-y-2">
          <h3 className="text-sm font-semibold text-slate-950">{t("setlist")}</h3>
          <ConcertSetlist
            canLinkPieces={canLinkPieces}
            navigation={navigation}
            setlist={project.program}
          />
        </div>
      ) : null}
    </section>
  );
}

export async function ConcertSetlist({
  canLinkPieces = true,
  navigation,
  setlist,
}: {
  canLinkPieces?: boolean;
  navigation: ConcertReadNavigation;
  setlist: readonly ConcertSetlistItem[];
}) {
  const t = await getTranslations("concertMode");
  return (
    <ol className="divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
      {setlist.map((item) => (
        <li
          className={`flex min-h-11 gap-2 px-3 text-sm ${item.pieces ? "items-center" : "flex-col items-start py-2 sm:flex-row sm:items-center"}`}
          key={item.id}
        >
          {item.pieces ? (
            canLinkPieces && navigation.pieceHref ? (
              <Link
                className="flex min-h-11 min-w-0 flex-1 items-center py-2 font-medium text-slate-900 underline-offset-2 hover:underline"
                href={navigation.pieceHref(item.pieces.slug)}
              >
                {item.pieces.title}
              </Link>
            ) : (
              <span className="min-w-0 flex-1 py-2 font-medium text-slate-900">{item.pieces.title}</span>
            )
          ) : (
            <>
              <span className="max-w-full rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold uppercase [overflow-wrap:anywhere] tracking-wide text-slate-600">
                {t(item.item_type === "song" ? "songWithoutScore" : "nonMusicalItem")}
              </span>
              <span className="min-w-0 font-medium text-slate-700 [overflow-wrap:anywhere]">{item.title}</span>
            </>
          )}
          {item.is_encore ? (
            <span className="shrink-0 rounded-full bg-teal-50 px-2 py-1 text-xs font-semibold text-teal-800">
              {t("encore")}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
