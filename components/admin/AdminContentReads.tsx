import { resourceTypeMessageId } from "@/lib/admin/resource-type";
import { T } from "@/components/T";
import { MobileDisclosure } from "@/components/admin/MobileDisclosure";
import { PracticeFilters } from "@/components/practice/PracticeFilters";
import { AssignmentDueChip } from "@/components/practice/AssignmentDueChip";
import type { ReactNode } from "react";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import {
  recordingSortOrders,
  selectAdminRecordings,
  splitAdminPracticeAssignments,
  type RecordingListFilters,
} from "@/lib/admin/list-views";
import { AdminActionMenu } from "@/components/AdminActionMenu";
import { AdminPieceStatusForm } from "@/components/AdminPieceStatusForm";
import { AdminPracticeAssignmentStatusForm } from "@/components/AdminPracticeAssignmentStatusForm";
import {
  DeletePieceForm,
  DeletePracticeAssignmentForm,
} from "@/components/AdminForms";
import { BackLink } from "@/components/BackLink";
import { MusicXmlViewer } from "@/components/MusicXmlViewer";
import { MusicXmlPracticePlayer } from "@/components/MusicXmlPracticePlayer";
import { musicXmlPlaybackTempoSettings } from "@/lib/musicxml-playback/tempo";
import { isMusicXmlScoreFollowingEligible } from "@/lib/musicxml-playback/eligibility";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import {
  WorkspaceEmptyState,
  WorkspaceList,
  WorkspaceModule,
  WorkspacePageHeader,
  WorkspaceSection,
  WorkspaceSectionHeader,
  WorkspaceStat,
  WorkspaceStatusChip,
  WorkspaceToolbar,
} from "@/components/workspace/Workspace";
import { formatDate, formatDateTime, statusLabel } from "@/lib/format";
import {
  pieceListView,
  PIECE_CATEGORIES,
  PIECE_STATUSES,
} from "@/lib/pieces";
import { isRehearsalType } from "@/lib/rehearsals";
import { voiceAudienceLabel } from "@/lib/voice-groups";
import type {
  AdminLearningModel,
  AdminPieceDetailModel,
  AdminPiecesModel,
  AdminPracticeDetailModel,
  AdminPracticeModel,
  AdminRecordingDetailModel,
  AdminRecordingsModel,
} from "@/lib/admin/content";
import type { LearningResourceDetail } from "@/lib/learning/read-model";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { buildEnsembleAdminPracticePath } from "@/lib/access/ensemble-route";

// `min-w-0 flex-1` makes the link fill the row when it sits beside an action
// menu, so the menu is pushed to the trailing edge instead of hugging the text.
// It is inert on rows that are not flex containers.
const listItemClass =
  "block min-w-0 flex-1 px-4 py-3 outline-none hover:bg-[var(--workspace-surface-muted)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--workspace-focus)]";
const listItemContentClass = "min-w-0 flex-1 px-4 py-3";

/** Let mobile text use the whole row; keep desktop actions at the trailing edge. */
const listRowClass = "flex flex-col items-stretch sm:flex-row sm:items-start sm:gap-2";
const listRowActionsClass = "shrink-0 self-end px-4 pb-3 sm:self-start sm:py-3 sm:pl-0 sm:pr-3";
const actionMenuLinkClass =
  "block whitespace-nowrap rounded-md px-3 py-2.5 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]";
const actionMenuDangerClass =
  "min-h-10 w-full rounded-md px-3 py-2.5 text-left text-sm font-semibold text-[var(--workspace-danger)] hover:bg-[var(--workspace-danger-soft)]";
/** Primary per-row action, sitting left of the row's overflow menu. */
const rowPrimaryActionClass =
  "inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] hover:bg-[var(--workspace-accent-hover)]";

export type AdminPiecesView = "all" | "category" | "recent" | "status";

/** `status` is admin-only; the rest are the shared member-facing piece views. */
export function adminPiecesView(value: string | undefined): AdminPiecesView {
  return value === "status" ? "status" : pieceListView(value);
}

export async function AdminPiecesReadPage({
  actions,
  model,
  view = "recent",
}: {
  actions?: ReactNode;
  model: AdminPiecesModel;
  view?: AdminPiecesView;
}) {
  const [navigation, admin, piecesT, common] = await Promise.all([
    getTranslations("navigation"),
    getTranslations("admin"),
    getTranslations("pieces"),
    getTranslations("common"),
  ]);
  const listHref = adminPath(model.organizationId, "pieces");
  const tabs = [
    { label: piecesT("current"), value: "recent" },
    { label: piecesT("byCategory"), value: "category" },
    { label: admin("byStatus"), value: "status" },
    { label: common("all"), value: "all" },
  ] as const;

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        actions={actions}
        description={admin("piecesDescription")}
        title={navigation("pieces")}
      />
      <WorkspaceToolbar>
        <nav
          aria-label={piecesT("viewsLabel")}
          className="flex flex-wrap gap-1 text-sm font-semibold"
        >
          {tabs.map((tab) => (
            <Link
              aria-current={view === tab.value ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-lg px-3 py-2 ${
                view === tab.value
                  ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
                  : "text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface)]"
              }`}
              href={tab.value === "recent" ? listHref : `${listHref}?view=${tab.value}`}
              key={tab.value}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </WorkspaceToolbar>

      {view === "category" ? (
        <div className="space-y-6">
          {PIECE_CATEGORIES.map((category) => (
            <section className="space-y-3" key={category}>
              <h2 className="text-xl font-semibold text-[var(--workspace-text)]">
                {category}
              </h2>
              <AdminPieceList
                admin={admin}
                emptyText={admin("noCategoryPieces")}
                organizationId={model.organizationId}
                pieces={model.pieces.filter(
                  (summary) => summary.piece.category === category,
                )}
                piecesT={piecesT}
              />
            </section>
          ))}
        </div>
      ) : view === "status" ? (
        <div className="space-y-6">
          {PIECE_STATUSES.map((pieceStatus) => (
            <section className="space-y-3" key={pieceStatus}>
              <h2 className="text-xl font-semibold text-[var(--workspace-text)]">
                {statusLabel(pieceStatus, (key) => piecesT(`status.${key}`))}
              </h2>
              <AdminPieceList
                admin={admin}
                emptyText={admin("noStatusPieces")}
                organizationId={model.organizationId}
                pieces={model.pieces.filter(
                  (summary) => summary.piece.status === pieceStatus,
                )}
                piecesT={piecesT}
              />
            </section>
          ))}
        </div>
      ) : (
        <AdminPieceList
          admin={admin}
          emptyText={
            view === "recent"
              ? piecesT("noLearningPieces")
              : admin("noPiecesCreateFirst")
          }
          organizationId={model.organizationId}
          pieces={
            view === "recent"
              ? model.pieces.filter(
                  (summary) => summary.piece.status === "in_progress",
                )
              : model.pieces
          }
          piecesT={piecesT}
          showVisibilityBadge={view === "recent"}
        />
      )}
    </div>
  );
}

async function AdminPieceList({
  admin,
  emptyText,
  organizationId,
  pieces,
  piecesT,
  showVisibilityBadge = false,
}: {
  admin: Awaited<ReturnType<typeof getTranslations<"admin">>>;
  emptyText: string;
  organizationId: string;
  pieces: AdminPiecesModel["pieces"];
  piecesT: Awaited<ReturnType<typeof getTranslations<"pieces">>>;
  showVisibilityBadge?: boolean;
}) {
  const buttons = await getTranslations("buttons");

  if (pieces.length === 0) {
    return <WorkspaceEmptyState icon="music">{emptyText}</WorkspaceEmptyState>;
  }

  return (
    <WorkspaceList>
      {pieces.map(({ piece, ...counts }) => {
        const piecePath = adminPath(organizationId, "pieces", piece.slug);

        return (
          <li className={listRowClass} key={piece.id}>
            {/*
              The row is not one large link: the counts below are their own deep
              links into the piece tabs, and anchors cannot nest.
            */}
            <div className="min-w-0 flex-1 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-[var(--workspace-text)]">
                      <Link
                        className="rounded-sm outline-none hover:text-[var(--workspace-accent-text)] focus-visible:ring-2 focus-visible:ring-[var(--workspace-focus)]"
                        href={piecePath}
                      >
                        {piece.title}
                      </Link>
                    </h2>
                    <PieceStatusChip piecesT={piecesT} status={piece.status} />
                    {showVisibilityBadge && piece.is_visible !== true ? (
                      <WorkspaceStatusChip tone="warning">
                        {admin("hiddenFromMembers")}
                      </WorkspaceStatusChip>
                    ) : null}
                  </div>
                  {piece.composer ? (
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {piece.composer}
                    </p>
                  ) : null}
                  {piece.category ? (
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {piecesT("categoryLabel")}: {piece.category}
                    </p>
                  ) : null}
                  {counts.projectTitles.length > 0 ? (
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {piecesT("concertRelationships")}: {counts.projectTitles.join(", ")}
                    </p>
                  ) : null}
                  <nav
                    aria-label={piece.title}
                    className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--workspace-text-muted)]"
                  >
                    <Link
                      className="rounded-sm underline decoration-[var(--workspace-border-strong)] underline-offset-2 hover:text-[var(--workspace-accent-text)]"
                      href={`${piecePath}?tab=files#files`}
                    >
                      {counts.fileCount} {admin("files")}
                    </Link>
                    <span aria-hidden="true">&middot;</span>
                    <Link
                      className="rounded-sm underline decoration-[var(--workspace-border-strong)] underline-offset-2 hover:text-[var(--workspace-accent-text)]"
                      href={`${piecePath}?tab=passages#passages`}
                    >
                      {counts.activePassageCount} {admin("passages")}
                    </Link>
                    <span aria-hidden="true">&middot;</span>
                    <Link
                      className="rounded-sm underline decoration-[var(--workspace-border-strong)] underline-offset-2 hover:text-[var(--workspace-accent-text)]"
                      href={adminPath(organizationId, "practice")}
                    >
                      {counts.activeAssignmentCount} {admin("assignments")}
                    </Link>
                  </nav>
                </div>
              </div>
            </div>
            <div className={`${listRowActionsClass} flex items-center gap-2`}>
              <Link
                className={rowPrimaryActionClass}
                href={`${piecePath}/preview`}
              >
                {buttons("view")}
              </Link>
              <AdminActionMenu>
                <Link
                  className={actionMenuLinkClass}
                  href={`${adminPath(organizationId, "practice", "new")}?piece_id=${piece.id}`}
                >
                  {admin("createAssignment")}
                </Link>
                <Link className={actionMenuLinkClass} href={piecePath}>
                  {admin("managePiece")}
                </Link>
                <div className="rounded-md px-3 py-2.5 hover:bg-[var(--workspace-surface-muted)]">
                  <AdminPieceStatusForm
                    pieceId={piece.id}
                    status={piece.status}
                  />
                </div>
                <div className="mt-1 border-t border-[var(--workspace-border)] pt-1">
                  <DeletePieceForm
                    className={actionMenuDangerClass}
                    piece={piece}
                  />
                </div>
              </AdminActionMenu>
            </div>
          </li>
        );
      })}
    </WorkspaceList>
  );
}

function PieceStatusChip({
  piecesT,
  status,
}: {
  piecesT: Awaited<ReturnType<typeof getTranslations<"pieces">>>;
  status?: string | null;
}) {
  const tone =
    status === "ready" ? "success" : status === "archived" ? "neutral" : "accent";
  const key =
    status === "ready"
      ? "status.ready"
      : status === "archived"
        ? "status.archived"
        : "status.learning";

  return <WorkspaceStatusChip tone={tone}>{piecesT(key)}</WorkspaceStatusChip>;
}

export async function AdminPieceDetailReadPage({
  model,
}: {
  model: AdminPieceDetailModel;
}) {
  const [t, navigation, locale] = await Promise.all([
    getTranslations("adminRead"),
    getTranslations("navigation"),
    getLocale(),
  ]);
  const { piece } = model;

  return (
    <div className="space-y-6">
      <BackLink href={adminPath(model.organizationId, "pieces")}>
        {t("backToPieces")}
      </BackLink>
      <WorkspacePageHeader
        description={[piece.composer, piece.arranger, piece.category]
          .filter(Boolean)
          .join(" · ")}
        eyebrow={navigation("pieces")}
        title={piece.title}
      >
        <div className="mt-3 flex flex-wrap gap-2">
          <VisibilityChip visible={piece.is_visible === true} />
          <WorkspaceStatusChip>{piece.status ?? t("notConfigured")}</WorkspaceStatusChip>
        </div>
      </WorkspacePageHeader>

      <section className="grid gap-4 sm:grid-cols-3">
        <WorkspaceStat label={t("files")} value={model.files.length} />
        <WorkspaceStat label={t("passages")} value={model.sections.length} />
        <WorkspaceStat label={t("assignments")} value={model.assignments.length} />
      </section>

      {piece.practice_note ? (
        <ReadOnlyText title={t("practiceNotes")} value={piece.practice_note} />
      ) : null}

      <WorkspaceSection>
        <WorkspaceSectionHeader title={t("files")} />
        {model.files.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {model.files.map((file) => (
              <WorkspaceModule key={file.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-[var(--workspace-text)]">
                      {file.title}
                    </h3>
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {file.file_type}
                    </p>
                  </div>
                  {file.signedUrl && ["pdf", "musicxml"].includes(file.file_type) ? (
                    <Link
                      className="text-sm font-semibold text-[var(--workspace-accent-text)] underline underline-offset-2"
                      href={adminPath(
                        model.organizationId,
                        "pieces",
                        piece.slug,
                        "files",
                        file.id,
                        "preview",
                      )}
                    >
                      {t("openPreview")}
                    </Link>
                  ) : file.signedUrl && file.file_type === "audio" ? null : (
                    <WorkspaceStatusChip tone="warning">
                      {t("previewUnavailable")}
                    </WorkspaceStatusChip>
                  )}
                </div>
                {file.file_type === "audio" && file.signedUrl ? (
                  <audio className="mt-4 w-full" controls preload="metadata" src={file.signedUrl} />
                ) : null}
              </WorkspaceModule>
            ))}
          </div>
        ) : (
          <WorkspaceEmptyState>{t("empty")}</WorkspaceEmptyState>
        )}
      </WorkspaceSection>

      <CompactContentSection
        empty={t("empty")}
        items={model.sections.map((section) => ({
          id: section.id,
          meta: section.is_active ? t("active") : t("inactive"),
          title: section.title,
          text: section.description,
        }))}
        title={t("passages")}
      />
      <CompactContentSection
        empty={t("empty")}
        items={model.assignments.map((assignment) => ({
          id: assignment.id,
          meta: assignment.due_at
            ? t("due", { date: formatDateTime(assignment.due_at, locale) })
            : audienceLabel(assignment.audience_scope, t),
          title: assignment.title,
          text: assignment.description,
        }))}
        title={t("assignments")}
      />
      <CompactContentSection
        empty={t("empty")}
        items={model.maps.map((map) => ({
          id: map.id,
          meta: t("entriesCount", {
            count: map.measure_time_map_entries?.length ?? 0,
          }),
          title: map.source,
          text: map.playback_order_string,
        }))}
        title={t("measureMaps")}
      />
      <AudioItems
        empty={t("empty")}
        items={[...model.referenceRecordings, ...model.recordings]}
        title={t("recordings")}
      />
    </div>
  );
}

export async function AdminPieceFilePreviewReadPage({
  file,
  organizationId,
  pieceSlug,
  pieceTitle,
}: {
  file: AdminPieceDetailModel["files"][number];
  organizationId: string;
  pieceSlug: string;
  pieceTitle: string;
}) {
  const t = await getTranslations("adminRead");

  return (
    <div className="space-y-6">
      <BackLink href={adminPath(organizationId, "pieces", pieceSlug)}>
        {t("backToPiece")}
      </BackLink>
      <WorkspacePageHeader
        description={pieceTitle}
        eyebrow={file.file_type === "musicxml" ? t("musicXmlPreview") : t("pdfPreview")}
        title={file.title}
      />
      {file.signedUrl ? (
        file.file_type === "musicxml" ? (
          file.is_musicxml_playback ? (
            <MusicXmlPracticePlayer
              {...musicXmlPlaybackTempoSettings(file)}
              adminDiagnostics
              scoreFollowingEnabled={file.is_musicxml_score_following && isMusicXmlScoreFollowingEligible({
                isAdmin: true,
              })}
              sourceFileId={file.id}
              sourceFileName={file.storage_path.split("/").at(-1)}
              sourceRevision={`${file.storage_path}:${file.created_at ?? "unknown"}`}
              src={file.signedUrl}
              title={file.title}
            />
          ) : (
            <MusicXmlViewer src={file.signedUrl} title={file.title} />
          )
        ) : (
          <PdfViewer files={[{ id: file.id, signedUrl: file.signedUrl, title: file.title }]} />
        )
      ) : (
        <WorkspaceEmptyState>{t("previewUnavailable")}</WorkspaceEmptyState>
      )}
    </div>
  );
}

export async function AdminPracticeReadPage({
  actions,
  model,
  pieceId = "",
  voiceGroupId = "",
  view = "active",
}: {
  actions?: ReactNode;
  model: AdminPracticeModel;
  pieceId?: string;
  voiceGroupId?: string;
  view?: "active" | "due";
}) {
  const [t, navigation, admin, practiceT, audienceT, buttons, locale] =
    await Promise.all([
      getTranslations("adminRead"),
      getTranslations("navigation"),
      getTranslations("admin"),
      getTranslations("practice"),
      getTranslations("voiceGroups.audience"),
      getTranslations("buttons"),
      getLocale(),
    ]);

  const pieces = Array.from(new Map(model.assignments.flatMap(({ assignment }) =>
    assignment.piece_id && assignment.pieces ? [[assignment.piece_id, { id: assignment.piece_id, title: assignment.pieces.title }] as const] : [],
  )).values()).sort((a, b) => a.title.localeCompare(b.title));
  const voiceGroups = Array.from(new Map(model.assignments.flatMap(({ assignment }) =>
    (assignment.practice_assignment_voice_groups ?? []).flatMap((link) =>
      link.voice_groups ? [[link.voice_group_id, { id: link.voice_group_id, title: link.voice_groups.name }] as const] : [],
    ),
  )).values()).sort((a, b) => a.title.localeCompare(b.title));
  const filteredAssignments = model.assignments.filter(({ assignment }) =>
    (!pieceId || assignment.piece_id === pieceId) &&
    (!voiceGroupId || assignment.audience_scope === "all" ||
      assignment.practice_assignment_voice_groups?.some((link) => link.voice_group_id === voiceGroupId)),
  );
  const groupedAssignments = splitAdminPracticeAssignments(
    filteredAssignments.map(({ assignment }) => assignment),
    model.asOf,
  );
  const visibleAssignmentIds = new Set(
    groupedAssignments[view].map(({ id }) => id),
  );
  const assignments = filteredAssignments.filter(({ assignment }) =>
    visibleAssignmentIds.has(assignment.id),
  );
  const practiceViewParams = new URLSearchParams();
  if (pieceId) practiceViewParams.set("piece", pieceId);
  if (voiceGroupId) practiceViewParams.set("voiceGroup", voiceGroupId);
  const practiceViewSearchParams = practiceViewParams.toString()
    ? practiceViewParams
    : undefined;
  const activeHref = buildEnsembleAdminPracticePath(
    model.organizationId,
    model.ensembleId,
    [],
    practiceViewSearchParams,
  );
  const dueHref = buildEnsembleAdminPracticePath(
    model.organizationId,
    model.ensembleId,
    ["archive"],
    practiceViewSearchParams,
  );

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        actions={actions}
        description={admin("practiceDescription")}
        title={navigation("practice")}
      />
      <WorkspaceToolbar>
        <nav aria-label={t("practiceViews")} className="flex flex-wrap gap-1">
          <PracticeViewTab
            active={view === "active"}
            href={activeHref}
            label={t("practiceActiveCount", {
              count: groupedAssignments.active.length,
            })}
          />
          <PracticeViewTab
            active={view === "due"}
            href={dueHref}
            label={t("practiceDueCount", {
              count: groupedAssignments.due.length,
            })}
          />
        </nav>
      </WorkspaceToolbar>
      <p className="text-sm text-[var(--workspace-text-muted)]">{t("activityHelp")}</p>
      <PracticeFilters pieces={pieces} pieceId={pieceId} voiceGroups={voiceGroups} voiceGroupId={voiceGroupId} />
      {assignments.length > 0 ? (
        <WorkspaceList>
          {assignments.map(({ assignment, completedCount, openedCount }) => (
            <li className={listRowClass} key={assignment.id}>
              <div className={listItemContentClass}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="min-w-0 font-semibold text-[var(--workspace-text)] [overflow-wrap:anywhere]">
                        {assignment.title}
                      </h2>
                      <ActiveChip active={assignment.is_active === true} />
                      {assignment.due_at ? (
                        <AssignmentDueChip dueAt={assignment.due_at} locale={locale} t={practiceT} />
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {voiceAudienceLabel(assignment, audienceT("all"))}
                    </p>
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {assignment.pieces
                        ? `${admin("pieceLabel")} ${assignment.pieces.title}`
                        : t("notLinked")}
                    </p>
                    {assignment.rehearsals ? (
                      <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                        {admin("rehearsalLabel")}{" "}
                        {admin(
                          `batchCalendar.rehearsalTypes.${
                            assignment.rehearsals.type &&
                            isRehearsalType(assignment.rehearsals.type)
                              ? assignment.rehearsals.type
                              : "regular"
                          }`,
                        )}{" "}
                        &ndash; {formatDateTime(assignment.rehearsals.starts_at, locale)}
                      </p>
                    ) : null}
                  </div>
                  <p className="text-sm text-[var(--workspace-text-muted)]">
                    {t("engagementCounts", { completed: completedCount, opened: openedCount })}
                  </p>
                </div>
              </div>
              <div className={`${listRowActionsClass} flex items-center gap-2`}>
                <Link
                  className={rowPrimaryActionClass}
                  href={buildEnsembleAdminPracticePath(
                    model.organizationId,
                    model.ensembleId,
                    ["assignments", assignment.id],
                  )}
                >
                  {buttons("edit")}
                </Link>
                <AdminActionMenu>
                  <div className="rounded-md px-3 py-2.5 hover:bg-[var(--workspace-surface-muted)]">
                    <AdminPracticeAssignmentStatusForm
                      assignmentId={assignment.id}
                      isActive={assignment.is_active === true}
                    />
                  </div>
                  <div className="mt-1 border-t border-[var(--workspace-border)] pt-1">
                    <DeletePracticeAssignmentForm
                      assignment={assignment}
                      className={actionMenuDangerClass}
                    />
                  </div>
                </AdminActionMenu>
              </div>
            </li>
          ))}
        </WorkspaceList>
      ) : (
        <WorkspaceEmptyState icon="headphones">{t("noAssignmentsInView")}</WorkspaceEmptyState>
      )}
    </div>
  );
}

function PracticeViewTab({
  active,
  href,
  label,
}: {
  active: boolean;
  href: string;
  label: string;
}) {
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold ${
        active
          ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
          : "text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface)]"
      }`}
      href={href}
    >
      {label}
    </Link>
  );
}

export async function AdminPracticeDetailReadPage({
  actions,
  model,
}: {
  actions?: ReactNode;
  model: AdminPracticeDetailModel;
}) {
  const t = await getTranslations("adminRead");
  const locale = await getLocale();
  const { assignment } = model;

  return (
    <div className="space-y-6">
      <BackLink
        href={buildEnsembleAdminPracticePath(
          model.organizationId,
          model.ensembleId,
        )}
      >
        {t("backToPractice")}
      </BackLink>
      <WorkspacePageHeader
        actions={actions}
        description={assignment.description}
        eyebrow={t("assignments")}
        title={assignment.title}
      >
        <div className="mt-3 flex flex-wrap gap-2">
          <ActiveChip active={assignment.is_active === true} />
          <WorkspaceStatusChip>
            {audienceLabel(assignment.audience_scope, t)}
          </WorkspaceStatusChip>
        </div>
      </WorkspacePageHeader>
      <section className="grid grid-cols-2 gap-4 [overflow-wrap:anywhere]">
        <WorkspaceStat label={t("opened")} value={model.openedCount} />
        <WorkspaceStat label={t("completed")} value={model.completedCount} />
      </section>
      <p className="text-sm text-[var(--workspace-text-muted)]">{t("activityHelp")}</p>
      <WorkspaceModule>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Detail label={t("linkedPiece")} value={assignment.pieces?.title ?? t("notLinked")} />
          <Detail
            label={t("linkedRehearsal")}
            value={assignment.rehearsals?.starts_at
              ? formatDateTime(assignment.rehearsals.starts_at, locale)
              : t("notLinked")}
          />
          <Detail
            label={t("dueDate")}
            value={assignment.due_at ? formatDateTime(assignment.due_at, locale) : t("notConfigured")}
          />
          <Detail label={t("audience")} value={audienceLabel(assignment.audience_scope, t)} />
        </dl>
      </WorkspaceModule>
    </div>
  );
}

export async function AdminLearningReadPage({
  actions,
  model,
  showResources = true,
}: {
  actions?: ReactNode;
  model: AdminLearningModel;
  showResources?: boolean;
}) {
  const [t, navigation, admin] = await Promise.all([
    getTranslations("adminRead"),
    getTranslations("navigation"),
    getTranslations("admin"),
  ]);

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        actions={actions}
        description={admin("learningDescription")}
        title={navigation("learning")}
      />
      {showResources && model.resources.length > 0 ? (
        <WorkspaceList>
          {model.resources.map((resource) => (
            <li key={resource.id}>
              <Link
                className={listItemClass}
                href={adminPath(model.organizationId, "learning", resource.slug)}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-[var(--workspace-text)]">
                      {resource.title}
                    </h2>
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {resource.category} · <T id={resourceTypeMessageId(resource.resource_type)} />
                    </p>
                  </div>
                  <VisibilityChip visible={resource.is_visible === true} />
                </div>
              </Link>
            </li>
          ))}
        </WorkspaceList>
      ) : showResources ? (
        <WorkspaceEmptyState icon="bookOpen">{t("empty")}</WorkspaceEmptyState>
      ) : null}
    </div>
  );
}

export async function AdminLearningDetailReadPage({
  actions,
  detail,
  organizationId,
}: {
  actions?: ReactNode;
  detail: LearningResourceDetail;
  organizationId: string;
}) {
  const t = await getTranslations("adminRead");
  const { resource } = detail;
  const previewLinks = [
    { href: detail.signedPdfUrl, label: t("pdfPreview") },
    { href: detail.signedMusicXmlUrl, label: t("musicXmlPreview") },
  ].filter((item): item is { href: string; label: string } => Boolean(item.href));

  return (
    <div className="space-y-6">
      <BackLink href={adminPath(organizationId, "learning")}>
        {t("backToLearning")}
      </BackLink>
      <WorkspacePageHeader
        actions={actions}
        description={resource.description}
        eyebrow={resource.category}
        title={resource.title}
      >
        <div className="mt-3 flex flex-wrap gap-2">
          <VisibilityChip visible={resource.is_visible === true} />
          <WorkspaceStatusChip><T id={resourceTypeMessageId(resource.resource_type)} /></WorkspaceStatusChip>
        </div>
      </WorkspacePageHeader>
      <WorkspaceModule>
        <div className="flex flex-wrap gap-3">
          {previewLinks.map((link) => (
            <a
              className="inline-flex min-h-11 items-center rounded-lg border border-[var(--workspace-border-strong)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)]"
              href={link.href}
              key={link.label}
              rel="noreferrer"
              target="_blank"
            >
              {link.label}
            </a>
          ))}
          {resource.external_url ? (
            <a
              className="inline-flex min-h-11 items-center rounded-lg border border-[var(--workspace-border-strong)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)]"
              href={resource.external_url}
              rel="noreferrer"
              target="_blank"
            >
              {t("externalResource")}
            </a>
          ) : null}
        </div>
        {previewLinks.length === 0 && !resource.external_url && !detail.signedAudioUrl ? (
          <p className="text-sm text-[var(--workspace-text-muted)]">
            {t("previewUnavailable")}
          </p>
        ) : null}
        {detail.signedAudioUrl ? (
          <audio className="mt-4 w-full" controls preload="metadata" src={detail.signedAudioUrl} />
        ) : null}
      </WorkspaceModule>
    </div>
  );
}

export async function AdminRecordingsReadPage({
  actions,
  model,
  filters = { piece: "", concert: "", sort: "recent" },
}: {
  actions?: ReactNode;
  model: AdminRecordingsModel;
  filters?: RecordingListFilters;
}) {
  const [t, navigation, admin, locale, list] = await Promise.all([
    getTranslations("adminRead"),
    getTranslations("navigation"),
    getTranslations("admin"),
    getLocale(),
    getTranslations("admin.recordingFilters"),
  ]);
  const recordings = selectAdminRecordings(model.recordings, filters, locale);
  const pieces = [...new Map(model.recordings.flatMap((recording) =>
    recording.piece_id && recording.pieces ? [[recording.piece_id, recording.pieces.title] as const] : []
  )).entries()].sort((a, b) => a[1].localeCompare(b[1], locale));
  const concerts = [...new Map(model.recordings.flatMap((recording) =>
    recording.project_id && recording.projects ? [[recording.project_id, recording.projects.title] as const] : []
  )).entries()].sort((a, b) => a[1].localeCompare(b[1], locale));
  const selectClass = "mt-1 block min-h-11 w-full rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3 py-2 text-sm";

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        actions={actions}
        description={admin("recordingsDescription")}
        title={navigation("recordings")}
      />
      <WorkspaceToolbar>
        <MobileDisclosure label={list("toggle")} alwaysOpen={Boolean(filters.piece || filters.concert || filters.sort !== "recent")}>
          <form action={adminPath(model.organizationId, "recordings")} className="grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-4" method="get">
            <label className="min-w-0 text-sm font-semibold">
              {list("piece")}
              <select className={selectClass} defaultValue={filters.piece} key={`piece-${filters.piece}`} name="piece">
                <option value="">{list("allPieces")}</option>
                {pieces.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-sm font-semibold">
              {list("concert")}
              <select className={selectClass} defaultValue={filters.concert} key={`concert-${filters.concert}`} name="concert">
                <option value="">{list("allConcerts")}</option>
                {concerts.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-sm font-semibold">
              {list("sort")}
              <select className={selectClass} defaultValue={filters.sort} key={`sort-${filters.sort}`} name="sort">
                {recordingSortOrders.map((order) => <option key={order} value={order}>{list(`orders.${order}`)}</option>)}
              </select>
            </label>
            <div className="flex items-end gap-3">
              <button className="min-h-11 rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)]" type="submit">{list("apply")}</button>
              <Link className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]" href={adminPath(model.organizationId, "recordings")}>{list("reset")}</Link>
            </div>
          </form>
        </MobileDisclosure>
      </WorkspaceToolbar>
      <p className="text-sm text-[var(--workspace-text-muted)]">{list("count", { count: recordings.length, total: model.recordings.length })}</p>
      {recordings.length > 0 ? (
        <WorkspaceList>
          {recordings.map((recording) => (
            <li key={recording.id}>
              <Link
                className={listItemClass}
                href={adminPath(model.organizationId, "recordings", recording.id)}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-[var(--workspace-text)]">
                      {recording.title}
                    </h2>
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {t("concert")}: {recording.projects?.title ?? t("notLinked")}
                    </p>
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {t("linkedPiece")}: {recording.pieces?.title ?? t("notLinked")}
                    </p>
                  </div>
                  <VisibilityChip visible={recording.is_published} />
                </div>
              </Link>
            </li>
          ))}
        </WorkspaceList>
      ) : (
        <WorkspaceEmptyState icon="playCircle">{t("empty")}</WorkspaceEmptyState>
      )}
    </div>
  );
}

export async function AdminRecordingDetailReadPage({
  actions,
  model,
}: {
  actions?: ReactNode;
  model: AdminRecordingDetailModel;
}) {
  const t = await getTranslations("adminRead");
  const [locale, types] = await Promise.all([getLocale(), getTranslations("admin.recordings.types")]);
  const { recording } = model;

  return (
    <div className="space-y-6">
      <BackLink href={adminPath(model.organizationId, "recordings")}>
        {t("backToRecordings")}
      </BackLink>
      <WorkspacePageHeader
        actions={actions}
        description={recording.description}
        eyebrow={t("recordings")}
        title={recording.title}
      >
        <div className="mt-3 flex flex-wrap gap-2">
          <VisibilityChip visible={recording.is_published} />
          <WorkspaceStatusChip>{types(recording.recording_type === "external_link" ? "externalLink" : recording.recording_type)}</WorkspaceStatusChip>
        </div>
      </WorkspacePageHeader>
      <WorkspaceModule>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Detail label={t("concert")} value={recording.projects?.title ?? t("notLinked")} />
          <Detail label={t("linkedPiece")} value={recording.pieces?.title ?? t("notLinked")} />
          <Detail
            label={t("recordingDate")}
            value={recording.recording_date ? formatDate(recording.recording_date, locale) : t("notConfigured")}
          />
        </dl>
        {recording.signedUrl ? (
          <audio className="mt-5 w-full" controls preload="metadata" src={recording.signedUrl} />
        ) : recording.external_url ? (
          <a
            className="mt-5 inline-flex text-sm font-semibold text-[var(--workspace-accent-text)] underline underline-offset-2"
            href={recording.external_url}
            rel="noreferrer"
            target="_blank"
          >
            {t("externalResource")}
          </a>
        ) : (
          <p className="mt-5 text-sm text-[var(--workspace-text-muted)]">
            {t("previewUnavailable")}
          </p>
        )}
      </WorkspaceModule>
    </div>
  );
}

async function CompactContentSection({
  empty,
  items,
  title,
}: {
  empty: string;
  items: Array<{ id: string; meta: string; text?: string | null; title: string }>;
  title: string;
}) {
  return (
    <WorkspaceSection>
      <WorkspaceSectionHeader title={title} />
      {items.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((item) => (
            <WorkspaceModule key={item.id}>
              <h3 className="font-semibold text-[var(--workspace-text)]">{item.title}</h3>
              <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">{item.meta}</p>
              {item.text ? (
                <p className="mt-3 whitespace-pre-wrap text-sm text-[var(--workspace-text-muted)]">
                  {item.text}
                </p>
              ) : null}
            </WorkspaceModule>
          ))}
        </div>
      ) : (
        <WorkspaceEmptyState>{empty}</WorkspaceEmptyState>
      )}
    </WorkspaceSection>
  );
}

async function AudioItems({
  empty,
  items,
  title,
}: {
  empty: string;
  items: Array<{ id: string; signedUrl?: string | null; title: string }>;
  title: string;
}) {
  return (
    <WorkspaceSection>
      <WorkspaceSectionHeader title={title} />
      {items.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((item) => (
            <WorkspaceModule key={item.id}>
              <h3 className="font-semibold text-[var(--workspace-text)]">{item.title}</h3>
              {item.signedUrl ? (
                <audio className="mt-3 w-full" controls preload="metadata" src={item.signedUrl} />
              ) : null}
            </WorkspaceModule>
          ))}
        </div>
      ) : (
        <WorkspaceEmptyState>{empty}</WorkspaceEmptyState>
      )}
    </WorkspaceSection>
  );
}

function ReadOnlyText({ title, value }: { title: string; value: string }) {
  return (
    <WorkspaceModule>
      <h2 className="font-semibold text-[var(--workspace-text)]">{title}</h2>
      <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--workspace-text-muted)]">
        {value}
      </p>
    </WorkspaceModule>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-semibold text-[var(--workspace-text-muted)]">{label}</dt>
      <dd className="mt-1 text-[var(--workspace-text)]">{value}</dd>
    </div>
  );
}

function VisibilityChip({ visible }: { visible: boolean }) {
  return (
    <WorkspaceStatusChip tone={visible ? "success" : "warning"}>
      <TranslatedStatus messageKey={visible ? "visible" : "hidden"} />
    </WorkspaceStatusChip>
  );
}

function ActiveChip({ active }: { active: boolean }) {
  return (
    <WorkspaceStatusChip tone={active ? "success" : "neutral"}>
      <TranslatedStatus messageKey={active ? "active" : "inactive"} />
    </WorkspaceStatusChip>
  );
}

async function TranslatedStatus({ messageKey }: { messageKey: "active" | "hidden" | "inactive" | "visible" }) {
  const t = await getTranslations("adminRead");
  return t(messageKey);
}

function audienceLabel(
  audienceScope: string,
  t: Awaited<ReturnType<typeof getTranslations<"adminRead">>>,
) {
  return audienceScope === "selected" ? t("selectedVoices") : t("allMembers");
}

function adminPath(organizationId: string, ...segments: string[]) {
  return buildOrganizationScopedPath(organizationId, ["admin", ...segments]);
}
