import { MobileDisclosure } from "@/components/admin/MobileDisclosure";
import { notFound } from "next/navigation";
import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import {
  AdminPieceManagementTabs,
  adminPieceTab,
} from "@/components/admin/AdminPieceManagementTabs";
import { DeletePieceForm } from "@/components/AdminForms";
import { T } from "@/components/T";
import { WorkspaceStat } from "@/components/workspace/Workspace";
import { loadAdminPieceDetail } from "@/lib/admin/content";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

const pieceHeaderActionClass =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg px-3 py-2 text-center text-sm font-semibold shadow-sm";
const previewLinkClass = `${pieceHeaderActionClass} border border-slate-200 bg-white text-slate-800`;
const primaryLinkClass = `${pieceHeaderActionClass} bg-teal-700 text-white`;
const deleteButtonClass = `${pieceHeaderActionClass} h-full border border-red-200 bg-white text-red-700`;

export default async function AdminPiecePage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; pieceSlug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ organizationId, pieceSlug }, { tab }] = await Promise.all([
    params,
    searchParams,
  ]);
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminPieceDetail(context, pieceSlug);

  if (!model) {
    notFound();
  }

  const [
    { data: projects },
    { data: projectLinks },
    { data: voiceGroups },
    { data: ensembles },
    { data: ensembleLinks },
  ] = await Promise.all([
    context.supabase.from("projects").select("*").order("title"),
    context.supabase.from("project_pieces").select("project_id").eq("piece_id", model.piece.id),
    context.supabase.from("voice_groups").select("*").order("sort_order").order("name"),
    context.supabase.from("ensembles").select("*").eq("status", "active").order("sort_order").order("name"),
    context.supabase.from("ensemble_pieces").select("ensemble_id").eq("piece_id", model.piece.id).eq("status", "active"),
  ]);
  const audioFiles = model.files.filter((file) => file.file_type === "audio");
  const musicXmlFiles = model.files.filter((file) => file.file_type === "musicxml");
  const piecePath = buildOrganizationScopedPath(context.organizationId, [
    "admin",
    "pieces",
    model.piece.slug,
  ]);
  const sheetMusicCount = model.files.filter(
    (file) =>
      file.file_type === "pdf" ||
      (file.file_type === "musicxml" && file.is_sheet_music),
  ).length;
  const playbackCount = model.files.filter(
    (file) =>
      file.file_type === "audio" ||
      (file.file_type === "musicxml" && file.is_musicxml_playback),
  ).length;
  const practicePath = buildOrganizationScopedPath(context.organizationId, [
    "admin",
    "practice",
    "new",
  ]);

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <BackLink
          href={buildOrganizationScopedPath(context.organizationId, [
            "admin",
            "pieces",
          ])}
        >
          <T id="admin.backToAdminPieces" />
        </BackLink>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-80">
            <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
              <T id="admin.pieceAdmin" />
            </p>
            <h1 className="mt-1 text-xl font-bold [overflow-wrap:anywhere] sm:text-2xl text-slate-950">
              {model.piece.title}
            </h1>
            <p className="mt-1 hidden text-sm text-slate-600 sm:block">
              <T id="admin.pieceAdminDescription" />
            </p>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:shrink-0">
            <Link className={previewLinkClass} href={`${piecePath}/preview`}>
              <T id="admin.memberView" />
            </Link>
            <Link
              className={primaryLinkClass}
              href={`${practicePath}?piece_id=${model.piece.id}`}
            >
              <T id="admin.assignPractice" />
            </Link>
            <Link
              className={previewLinkClass}
              href={`${piecePath}/measure-map`}
            >
              <T id="admin.measureMap.shortTitle" />
            </Link>
            <DeletePieceForm
              className={deleteButtonClass}
              piece={model.piece}
            />
          </div>
        </div>
        <MobileDisclosure label={<T id="admin.materialSummary" />}>
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5">
            <WorkspaceStat
              compactOnMobile
              label={<T id="admin.files" />}
              value={model.files.length}
            />
            <WorkspaceStat
              compactOnMobile
              label={<T id="pieces.sheetMusic" />}
              value={sheetMusicCount}
            />
            <WorkspaceStat
              compactOnMobile
              label={<T id="pieces.playbacks" />}
              value={playbackCount}
            />
            <WorkspaceStat
              compactOnMobile
              label={<T id="pieces.referenceRecordings" />}
              value={model.referenceRecordings.length}
            />
            <WorkspaceStat
              compactOnMobile
              label={<T id="admin.passages" />}
              value={model.sections.length}
            />
          </div>
        </MobileDisclosure>
      </header>
      <AdminPieceManagementTabs
        activeTab={adminPieceTab(tab)}
        audioFiles={audioFiles}
        basePath={piecePath}
        files={[...model.files]}
        measureMaps={model.maps.map((map) => ({
          audioFileTitle:
            audioFiles.find((file) => file.id === map.audio_file_id)?.title ??
            null,
          entryCount: map.entry_count,
          id: map.id,
          isActive: map.is_active,
        }))}
        musicXmlFiles={musicXmlFiles}
        piece={model.piece}
        ensembles={ensembles ?? []}
        projects={projects ?? []}
        referenceRecordings={[...model.referenceRecordings]}
        sections={[...model.sections]}
        selectedEnsembleIds={(ensembleLinks ?? []).map((link) => link.ensemble_id)}
        selectedProjectIds={(projectLinks ?? []).map((link) => link.project_id)}
        voiceGroups={voiceGroups ?? []}
      />
    </div>
  );
}
