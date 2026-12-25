import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { PageHeader } from "@/components/PageHeader";
import { PieceCard } from "@/components/PieceCard";
import {
  WorkspaceEmptyState,
  WorkspaceToolbar,
} from "@/components/workspace/Workspace";
import {
  loadPiecesOverviewData,
  type PiecesReadContext,
} from "@/lib/pieces/read-model";
import {
  pieceListView,
  PIECE_CATEGORIES,
  type PieceListView,
} from "@/lib/pieces";
import type { UserPieceActivity } from "@/types/database";

export type PiecesReadNavigation = Readonly<{
  detailHref: (pieceSlug: string, view: PieceListView) => string;
  homeHref: string | null;
  listHref: (view: PieceListView) => string;
}>;

type PiecesReadPageProps = {
  context: PiecesReadContext;
  navigation: PiecesReadNavigation;
  requestedView?: string;
};

type VisiblePiece = NonNullable<
  Awaited<ReturnType<typeof loadPiecesOverviewData>>["pieces"]
>[number];

type PieceRow = VisiblePiece & {
  hasPracticeTask: boolean;
  lastOpenedAt: string | null;
};

export async function PiecesReadPage({
  context,
  navigation,
  requestedView,
}: PiecesReadPageProps) {
  const activeView = pieceListView(requestedView);
  const [{ activity, assignments, pieces }, t, navigationT] = await Promise.all([
    loadPiecesOverviewData(context),
    getTranslations("pieces"),
    getTranslations("navigation"),
  ]);
  const activityByPieceId = new Map(
    ((activity ?? []) as UserPieceActivity[]).map((item) => [item.piece_id, item]),
  );
  const assignmentPieceIds = new Set(
    (assignments ?? [])
      .map((assignment) => assignment.piece_id)
      .filter((pieceId): pieceId is string => Boolean(pieceId)),
  );
  const pieceRows = (pieces ?? []).map((piece) => ({
    ...piece,
    hasPracticeTask: assignmentPieceIds.has(piece.id),
    lastOpenedAt: activityByPieceId.get(piece.id)?.last_opened_at ?? null,
  }));
  const learningPieces = pieceRows.filter(
    (piece) => piece.status === "in_progress",
  );
  const tabs: Array<{
    labelKey: "current" | "byCategory" | "all";
    view: PieceListView;
  }> = [
    { labelKey: "current", view: "recent" },
    { labelKey: "byCategory", view: "category" },
    { labelKey: "all", view: "all" },
  ];

  return (
    <div className="space-y-5">
      {navigation.homeHref ? (
        <BackLink href={navigation.homeHref}>{navigationT("home")}</BackLink>
      ) : null}
      <PageHeader title={t("title")}>
        <p>{t("description")}</p>
      </PageHeader>
      <WorkspaceToolbar>
        <nav className="flex w-full flex-wrap gap-1" aria-label={t("viewsLabel")}>
          {tabs.map((tab) => (
            <Link
              aria-current={activeView === tab.view ? "page" : undefined}
              className={`inline-flex min-h-11 items-center justify-center rounded-lg px-1 py-2 text-sm font-semibold max-sm:grow sm:px-3 ${
                activeView === tab.view
                  ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
                  : "text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface)]"
              }`}
              href={navigation.listHref(tab.view)}
              prefetch={false}
              key={tab.view}
            >
              {t(tab.labelKey)}
            </Link>
          ))}
        </nav>
      </WorkspaceToolbar>
      {activeView === "category" ? (
        <PiecesByCategory
          navigation={navigation}
          pieces={pieceRows}
          view={activeView}
        />
      ) : (
        <PieceList
          emptyText={
            activeView === "recent" ? t("noLearningPieces") : t("noPieces")
          }
          navigation={navigation}
          pieces={activeView === "recent" ? learningPieces : pieceRows}
          view={activeView}
        />
      )}
    </div>
  );
}

function PieceList({
  emptyText,
  navigation,
  pieces,
  view,
}: {
  emptyText: string;
  navigation: PiecesReadNavigation;
  pieces: PieceRow[];
  view: PieceListView;
}) {
  if (pieces.length === 0) {
    return <WorkspaceEmptyState icon="music">{emptyText}</WorkspaceEmptyState>;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
      <ul className="divide-y divide-[var(--workspace-border)]">
        {pieces.map((piece) => (
          <li key={piece.id}>
            <PieceCard
              href={navigation.detailHref(piece.slug, view)}
              piece={piece}
              showCategory={view !== "category"}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

async function PiecesByCategory({
  navigation,
  pieces,
  view,
}: {
  navigation: PiecesReadNavigation;
  pieces: PieceRow[];
  view: PieceListView;
}) {
  const t = await getTranslations("pieces");

  return (
    <div className="space-y-6">
      {PIECE_CATEGORIES.map((category) => {
        const categoryPieces = pieces.filter((piece) => piece.category === category);

        return (
          <section className="space-y-3" key={category}>
            <h2 className="text-xl font-semibold text-slate-950">{category}</h2>
            <PieceList
              emptyText={t("noCategoryPieces", {
                category: category.toLowerCase(),
              })}
              navigation={navigation}
              pieces={categoryPieces}
              view={view}
            />
          </section>
        );
      })}
    </div>
  );
}
