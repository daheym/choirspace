import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { BackLink } from "@/components/BackLink";
import { PageHeader } from "@/components/PageHeader";
import { WorkspaceEmptyState } from "@/components/workspace/Workspace";
import { formatDateTime } from "@/lib/format";
import {
  loadDifficultPassagesData,
  type PracticeReadContext,
} from "@/lib/practice/read-model";
import type { Piece, PracticeSection } from "@/types/database";

type DifficultPassageWithPiece = PracticeSection & {
  pieces: Pick<Piece, "title" | "slug" | "status"> | null;
};

export async function DifficultPassagesReadPage({
  backHref,
  context,
  pieceHref,
}: {
  backHref: string;
  context: PracticeReadContext;
  pieceHref: ((slug: string, passageId: string) => string) | null;
}) {
  const t = await getTranslations("practice");
  const locale = await getLocale();
  const { difficultPassages } = await loadDifficultPassagesData(
    context,
  );

  const passages = (difficultPassages ?? []) as DifficultPassageWithPiece[];

  return (
      <div className="space-y-6">
        <BackLink href={backHref}>{t("title")}</BackLink>

        <PageHeader title={t("difficultPassages")}>
          <p className="text-slate-600">
            {t("allPassagesDescription")}
          </p>
        </PageHeader>

        {passages.length > 0 ? (
          <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
            {passages.map((passage) =>
              passage.pieces ? (
                <OptionalPassageLink
                  className="block min-h-20 border-l-4 border-l-[var(--workspace-accent)] px-4 py-4 hover:bg-[var(--workspace-surface-muted)]"
                  href={pieceHref?.(passage.pieces.slug, passage.id) ?? null}
                  key={passage.id}
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                        {passage.pieces.title}
                      </p>
                      <h2 className="mt-1 font-semibold text-slate-950">
                        {passage.title}
                      </h2>
                      <p className="mt-1 text-sm text-slate-500">
                        {passage.start_measure || passage.end_measure
                          ? t("bars", {
                              start: String(passage.start_measure ?? "?"),
                              end: String(passage.end_measure ?? "?"),
                            })
                          : t("difficultPassages")}
                      </p>
                    </div>
                    {passage.created_at ? (
                      <span className="shrink-0 rounded-full bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                        {t("added", { date: formatDateTime(passage.created_at, locale) })}
                      </span>
                    ) : null}
                  </div>
                  {passage.description ? (
                    <p className="mt-3 text-sm leading-6 text-slate-600">
                      {passage.description}
                    </p>
                  ) : null}
                </OptionalPassageLink>
              ) : null,
            )}
          </div>
        ) : (
          <WorkspaceEmptyState icon="target">{t("noDifficultPassages")}</WorkspaceEmptyState>
        )}
      </div>
  );
}

function OptionalPassageLink({
  children,
  className,
  href,
}: {
  children: ReactNode;
  className: string;
  href: string | null;
}) {
  return href ? (
    <Link className={className} href={href}>{children}</Link>
  ) : (
    <div className={className}>{children}</div>
  );
}
