import type { PlaybackFileMetadata } from "@/lib/playback-import";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  AdminFileList,
  AdminPieceReferenceRecordingList,
  AdminPracticeSectionList,
  PieceForm,
  PieceReferenceRecordingForm,
  PracticeSectionForm,
  UploadFileForm,
} from "@/components/AdminForms";
import { WorkspaceToolbar } from "@/components/workspace/Workspace";
import type { VoiceGroupAudienceLink } from "@/lib/voice-groups";
import type {
  Ensemble,
  EnsemblePieceFileAudience,
  Piece,
  PieceFile,
  PieceReferenceRecording,
  PracticeSection,
  Project,
  MusicXmlPartMappingRow,
  MusicXmlPlaybackAnalysis,
  VoiceGroup,
} from "@/types/database";

export type AdminPieceTab =
  | "details"
  | "files"
  | "passages"
  | "reference-recordings";

type PieceFileWithAudience = PieceFile & PlaybackFileMetadata & {
  ensemble_piece_file_audiences?: Array<
    Pick<
      EnsemblePieceFileAudience,
      "audience_scope" | "ensemble_id"
    > & {
      voice_group_audience_links?: VoiceGroupAudienceLink[];
    }
  >;
  musicxml_part_mappings?: MusicXmlPartMappingRow[];
  musicxml_playback_analyses?: MusicXmlPlaybackAnalysis | MusicXmlPlaybackAnalysis[] | null;
  signedUrl?: string | null;
};

type PracticeSectionWithAudience = PracticeSection;

const tabs: ReadonlyArray<{ key: AdminPieceTab; labelKey: string }> = [
  { key: "details", labelKey: "admin.pieceTabs.details" },
  { key: "files", labelKey: "admin.files" },
  { key: "passages", labelKey: "pieces.difficultPassages" },
  { key: "reference-recordings", labelKey: "pieces.referenceRecordings" },
];

/**
 * Tabbed editor for a single piece.
 *
 * One tab renders at a time so the page stays navigable: details, files,
 * difficult passages and reference recordings are four separate editing
 * surfaces, and stacking them all produced a page several screens long.
 *
 * `basePath` is the organization-scoped piece URL, so the tab state lives in
 * the query string and the component stays free of route knowledge.
 */
export async function AdminPieceManagementTabs({
  activeTab,
  audioFiles,
  basePath,
  files,
  measureMaps,
  musicXmlFiles,
  piece,
  ensembles,
  projects,
  referenceRecordings,
  sections,
  selectedEnsembleIds,
  selectedProjectIds,
  voiceGroups,
}: {
  activeTab: AdminPieceTab;
  audioFiles: PieceFileWithAudience[];
  basePath: string;
  files: PieceFileWithAudience[];
  measureMaps: Array<{
    audioFileTitle: string | null;
    entryCount: number;
    id: string;
    isActive: boolean;
  }>;
  musicXmlFiles: PieceFileWithAudience[];
  piece: Piece;
  ensembles: Ensemble[];
  projects: Project[];
  referenceRecordings: PieceReferenceRecording[];
  sections: PracticeSectionWithAudience[];
  selectedEnsembleIds: string[];
  selectedProjectIds: string[];
  voiceGroups: VoiceGroup[];
}) {
  const [admin, pieces] = await Promise.all([
    getTranslations("admin"),
    getTranslations("pieces"),
  ]);
  const label = (labelKey: string) =>
    labelKey.startsWith("admin.")
      ? admin(labelKey.slice("admin.".length))
      : pieces(labelKey.slice("pieces.".length));
  const countForTab = (tab: AdminPieceTab) => {
    if (tab === "files") {
      return files.length;
    }
    if (tab === "passages") {
      return sections.length;
    }
    if (tab === "reference-recordings") {
      return referenceRecordings.length;
    }
    return null;
  };
  const selectedEnsembleIdSet = new Set(selectedEnsembleIds);
  const pieceVoiceGroups = voiceGroups.filter(
    (voiceGroup) =>
      voiceGroup.ensemble_id !== null &&
      selectedEnsembleIdSet.has(voiceGroup.ensemble_id),
  );
  const audienceContexts = ensembles
    .filter((ensemble) => selectedEnsembleIdSet.has(ensemble.id))
    .map((ensemble) => ({
      ensemble,
      voiceGroups: voiceGroups.filter(
        (voiceGroup) => voiceGroup.ensemble_id === ensemble.id,
      ),
    }));

  return (
    <div className="space-y-5">
      <WorkspaceToolbar className="max-sm:p-2">
        <nav
          aria-label={admin("pieceTabs.label")}
          className="grid w-full grid-cols-2 gap-1 text-xs font-semibold sm:flex sm:flex-wrap sm:text-sm"
        >
          {tabs.map((tab) => {
            const count = countForTab(tab.key);

            return (
              <Link
                aria-current={activeTab === tab.key ? "page" : undefined}
                className={`inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg px-1 py-2 text-center hyphens-auto [overflow-wrap:anywhere] sm:px-3 ${
                  activeTab === tab.key
                    ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
                    : "text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface)]"
                }`}
                href={tabHref(basePath, tab.key)}
                key={tab.key}
                scroll={false}
              >
                {label(tab.labelKey)}
                {count === null ? null : ` (${count})`}
              </Link>
            );
          })}
        </nav>
      </WorkspaceToolbar>

      {activeTab === "details" ? (
        <section
          className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5"
          id="details"
        >
          <PieceForm
            ensembles={ensembles}
            piece={piece}
            projects={projects}
            selectedEnsembleIds={selectedEnsembleIds}
            selectedProjectIds={selectedProjectIds}
          />
        </section>
      ) : null}

      {activeTab === "files" ? (
        <section className="space-y-5" id="files">
          <div className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold text-slate-950">
                {admin("uploadFiles")}
              </h2>
              <Link
                className="inline-flex min-h-11 items-center rounded-lg border border-teal-700 px-4 py-2 text-sm font-semibold text-teal-800"
                href={`${basePath}/bulk-import`}
              >
                {admin("bulkPlayback.entryAction")}
              </Link>
            </div>
            <UploadFileForm
              audienceContexts={audienceContexts}
              measureMaps={measureMaps}
              piece={piece}
            />
          </div>
          <div className="space-y-4">
            <h2 className="text-xl font-semibold text-slate-950">
              {admin("files")}
            </h2>
            <AdminFileList
              audienceContexts={audienceContexts}
              files={files}
              piece={piece}
              voiceGroups={pieceVoiceGroups}
            />
          </div>
        </section>
      ) : null}

      {activeTab === "passages" ? (
        <section className="space-y-5" id="passages">
          <div className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
            <h2 className="text-xl font-semibold text-slate-950">
              {admin("addDifficultPassage")}
            </h2>
            <PracticeSectionForm
              audienceContexts={audienceContexts}
              audioFiles={audioFiles}
              musicXmlFiles={musicXmlFiles}
              piece={piece}
            />
          </div>
          <div className="space-y-4">
            <h2 className="text-xl font-semibold text-slate-950">
              {pieces("difficultPassages")}
            </h2>
            <AdminPracticeSectionList
              audienceContexts={audienceContexts}
              audioFiles={audioFiles}
              musicXmlFiles={musicXmlFiles}
              piece={piece}
              sections={sections}
            />
          </div>
        </section>
      ) : null}

      {activeTab === "reference-recordings" ? (
        <section className="space-y-5" id="reference-recordings">
          <div className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
            <h2 className="text-xl font-semibold text-slate-950">
              {admin("addReferenceRecording")}
            </h2>
            <PieceReferenceRecordingForm piece={piece} />
          </div>
          <div className="space-y-4">
            <h2 className="text-xl font-semibold text-slate-950">
              {pieces("referenceRecordings")}
            </h2>
            <AdminPieceReferenceRecordingList
              piece={piece}
              recordings={referenceRecordings}
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function adminPieceTab(tab: string | undefined): AdminPieceTab {
  return tabs.some((item) => item.key === tab)
    ? (tab as AdminPieceTab)
    : "details";
}

function tabHref(basePath: string, tab: AdminPieceTab) {
  return tab === "details" ? basePath : `${basePath}?tab=${tab}`;
}
