"use client";

import type { PlaybackFileMetadata } from "@/lib/playback-import";

import { T } from "@/components/T";
import { PrivateRehearsalNotesField } from "@/components/rehearsals/PrivateRehearsalNotes";
import { VoiceGroupAudienceFields } from "@/components/VoiceGroupAudienceFields";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type {
  Ensemble,
  EnsemblePieceFileAudience,
  EnsemblePracticeSectionAudience,
  Piece,
  PieceFile,
  PieceReferenceRecording,
  PracticeAssignment,
  PracticeSection,
  Project,
  Rehearsal,
  LearningResource,
  MusicXmlPartMappingRow,
  MusicXmlPlaybackAnalysis,
  VoiceGroup,
} from "@/types/database";
import { MusicXmlUsageControls } from "@/components/admin/MusicXmlUsageControls";
import { AdminMusicXmlSetup } from "@/components/admin/AdminMusicXmlSetup";
import { musicXmlPlaybackAnalysisFromRelation } from "@/lib/musicxml-playback/analysis";
import type {
  RehearsalAttendanceCandidate,
  RehearsalFormerParticipant,
} from "@/lib/rehearsal-attendance-server";
import { adminFeedbackUrl } from "@/lib/admin-feedback";
import {
  beginScopedStorageUploadCleanupAction,
  createScopedPieceAction,
  deleteScopedLearningResourceAction,
  deleteScopedPieceAction,
  deleteScopedPieceFileAction,
  deleteScopedPieceReferenceRecordingAction,
  deleteScopedPracticeAssignmentAction,
  deleteScopedPracticeSectionAction,
  deleteScopedRehearsalAction,
  releaseScopedStorageUploadAction,
  reorderScopedPieceFilesAction,
  reorderScopedPieceReferenceRecordingsAction,
  replaceScopedPiecePlaybackAction,
  reserveScopedLearningResourceStorageUploadAction,
  reserveScopedPieceStorageUploadAction,
  saveScopedLearningResourceAction,
  saveScopedPieceFileAudienceAction,
  saveScopedPieceReferenceRecordingAction,
  saveScopedPracticeAssignmentAction,
  saveScopedPracticeSectionAction,
  saveScopedRehearsalAction,
  saveScopedRehearsalArchiveNotesAction,
  saveScopedRehearsalAttendanceAction,
  updateScopedPieceAction,
  updateScopedPieceFileMusicXmlUsageAction,
  uploadScopedPieceFileAction,
} from "@/lib/actions/scoped-admin-mutations";
import {
  useScopedAdminAction,
  useScopedEnsembleAdminAction,
  useScopedAdminOrganizationId,
} from "@/components/admin/ScopedAdminMutationProvider";
import type { StorageResourceKind } from "@/lib/actions/storage-lifecycle";
import {
  fileTypeLabel,
  formatDateTime,
  formatDateTimeInput,
  slugify,
  statusLabel,
} from "@/lib/format";
import {
  learningResourceIsMusicXmlExercise,
  learningResourceSupportsPdf,
} from "@/lib/learning-resources";
import { comparePiecesByTitle } from "@/lib/ordering";
import { PIECE_CATEGORIES } from "@/lib/pieces";
import { REHEARSAL_TYPES, rehearsalTypeLabel } from "@/lib/rehearsals";
import { SUPABASE_BUCKET } from "@/lib/supabase/config";
import {
  clearManagedResumeRecordsForTarget,
  removeUploadedPaths,
  uploadToSupabaseBucket,
} from "@/lib/supabase/resumable-upload";
import {
  clearManagedUploadTarget,
} from "@/lib/supabase/managed-storage";
import {
  AdminInlineFeedback,
  useAdminActionFeedback,
} from "@/components/AdminFeedback";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { PracticeTaskRangeFields } from "@/components/PracticeTaskRangeFields";
import { emptyTaskRange, type PracticeTaskRange, type PracticeTaskPlaybackOptions } from "@/lib/practice/task";
import { PracticeSectionMapFields } from "@/components/PracticeSectionMapFields";
import {
  SortableAdminList,
  type SortableAdminItem,
} from "@/components/SortableAdminList";
import type { MeasureMapEntry } from "@/lib/measure-maps";
import {
  audienceVoiceGroupIds,
  voiceAudienceLabel,
  type VoiceGroupAudienceLink,
} from "@/lib/voice-groups";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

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

export type PieceFileAudienceContext = Readonly<{
  ensemble: Ensemble;
  voiceGroups: VoiceGroup[];
}>;

type PracticeAssignmentWithAudience = PracticeAssignment & {
  practice_assignment_voice_groups?: VoiceGroupAudienceLink[];
};

export type PracticeSectionWithAudience = PracticeSection & {
  ensemble_practice_section_audiences?: Array<
    Pick<
      EnsemblePracticeSectionAudience,
      "audience_scope" | "ensemble_id"
    > & {
      voice_group_audience_links?: VoiceGroupAudienceLink[];
    }
  >;
};

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base outline-none focus:border-[var(--workspace-focus)]";
const textAreaClass =
  "mt-2 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 py-3 text-base outline-none focus:border-[var(--workspace-focus)]";
const maxChoirFileBytes = 50 * 1024 * 1024;
const defaultMusicXmlTempoBpm = 100;
const minMusicXmlTempoBpm = 40;
const maxMusicXmlTempoBpm = 200;
const pdfExtensions = [".pdf"];
const audioExtensions = [".mp3", ".wav", ".m4a", ".aac", ".ogg"];
const musicXmlExtensions = [".musicxml", ".mxl", ".xml"];
const textExtensions = [".txt", ".md", ".csv"];
const pieceFileExtensionsByType: Record<string, readonly string[]> = {
  pdf: pdfExtensions,
  audio: audioExtensions,
  musicxml: musicXmlExtensions,
  text: textExtensions,
  other: [
    ...pdfExtensions,
    ...audioExtensions,
    ...musicXmlExtensions,
    ...textExtensions,
  ],
};

function useUploadFeedback() {
  const t = useTranslations("admin");
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "info" | "success" | "error";
  } | null>(null);
  return {
    feedback,
    reset: () => setFeedback(null),
    progress: (name: string, progress: number) =>
      setFeedback({ tone: "info", message: t("uploadTransfer", { name, progress }) }),
    finalizing: () => setFeedback({ tone: "info", message: t("uploadFinalizing") }),
    saved: (message = t("uploadSaved")) => setFeedback({ tone: "success", message }),
    failed: (error: unknown) =>
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : t("uploadFailed") }),
  };
}

async function uploadChoirFile(
  file: File,
  storagePath: string,
  reservationToken: string,
  resourceKind: StorageResourceKind,
  onProgress: (progress: number) => void,
  declaredFileType?: string,
) {
  if (file.size > maxChoirFileBytes) {
    throw new Error("The file is larger than the 50 MB upload limit.");
  }

  await uploadToSupabaseBucket({
    bucket: SUPABASE_BUCKET,
    declaredFileType,
    file,
    onProgress,
    reservationToken,
    resourceKind,
    storagePath,
  });
}

type ReservedChoirUpload = Readonly<{
  objectName: string;
  reservationToken: string;
  resumeStorageKey: string;
  resourceKind: StorageResourceKind;
  organizationId: string;
}>;

type ReservedResourceUpload = ReservedChoirUpload & Readonly<{
  objectId: string;
  resourceId: string;
}>;

async function reserveAndUploadLearningResourceFile(
  file: File,
  input: Readonly<{
    fileName: string;
    resourceId?: string;
    resourceKind:
      | "learning_resource_pdf"
      | "learning_resource_musicxml"
      | "learning_resource_audio";
  }>,
  onProgress: (progress: number) => void,
  organizationId: string,
) {
  const prepared = await reserveScopedLearningResourceStorageUploadAction(
    organizationId,
    { ...input, reservedSizeBytes: file.size },
  );
  const reservation: ReservedResourceUpload = {
    ...prepared,
    resumeStorageKey: `choirspace-learning-resource-write-v1:${prepared.objectName}`,
    resourceKind: input.resourceKind,
    organizationId,
  };

  try {
    await uploadChoirFile(
      file,
      prepared.objectName,
      prepared.reservationToken,
      input.resourceKind,
      onProgress,
      input.resourceKind === "learning_resource_musicxml" ? "musicxml" : undefined,
    );
    return reservation;
  } catch (error) {
    await cleanupReservedChoirUploads([reservation]);
    throw error;
  }
}

async function reserveAndUploadPieceFile(
  file: File,
  input: Readonly<{
    fileName: string;
    pieceId: string;
    resourceId?: string;
    resourceKind: "piece_file" | "piece_reference_recording";
    declaredFileType?: string;
  }>,
  onProgress: (progress: number) => void,
  organizationId: string,
) {
  const prepared = await reserveScopedPieceStorageUploadAction(
    organizationId,
    { ...input, reservedSizeBytes: file.size },
  );
  const reservation: ReservedResourceUpload = {
    ...prepared,
    organizationId,
    resourceKind: input.resourceKind,
    resumeStorageKey: `choirspace-piece-write-v1:${prepared.objectName}`,
  };

  try {
    await uploadChoirFile(
      file,
      prepared.objectName,
      prepared.reservationToken,
      input.resourceKind,
      onProgress,
      input.declaredFileType,
    );
    return reservation;
  } catch (error) {
    await cleanupReservedChoirUploads([reservation]);
    throw error;
  }
}

function validateFileExtension(
  file: File,
  allowedExtensions: readonly string[],
  label: string,
) {
  const extension = fileExtension(file);

  if (!allowedExtensions.includes(extension)) {
    throw new Error(
      `${label} must use one of these extensions: ${allowedExtensions.join(", ")}.`,
    );
  }
}

function fileExtension(file: File) {
  const fileName = file.name.toLowerCase();
  const dotIndex = fileName.lastIndexOf(".");

  return dotIndex >= 0 ? fileName.slice(dotIndex) : "";
}

async function cleanupReservedChoirUploads(reservations: ReservedChoirUpload[]) {
  for (const reservation of reservations.toReversed()) {
    try {
      await beginScopedStorageUploadCleanupAction(reservation.organizationId, {
        bucket: SUPABASE_BUCKET,
        objectName: reservation.objectName,
        reservationToken: reservation.reservationToken,
      });
      await removeUploadedPaths(SUPABASE_BUCKET, [reservation.objectName]);
      await releaseScopedStorageUploadAction(reservation.organizationId, {
        bucket: SUPABASE_BUCKET,
        objectName: reservation.objectName,
        reservationToken: reservation.reservationToken,
      });
    } catch {
      // The exact reservation remains retryable and expires fail-closed.
    } finally {
      await clearManagedResumeRecordsForTarget({
        bucket: SUPABASE_BUCKET,
        objectName: reservation.objectName,
        resourceKind: reservation.resourceKind,
      });
      clearManagedUploadTarget(reservation.resumeStorageKey, reservation.objectName);
    }
  }
}

function completeReservedChoirUploads(reservations: readonly ReservedChoirUpload[]) {
  for (const reservation of reservations) {
    clearManagedUploadTarget(reservation.resumeStorageKey, reservation.objectName);
  }
}

const learningCategories = [
  "Reading Notes",
  "Rhythm",
  "Warmups",
  "Choir Practice",
  "Intervals",
  "Keys",
  "Dynamics",
  "Tempo",
  "Breathing",
  "Intonation",
];

export function PieceForm({
  ensembles = [],
  piece,
  projects = [],
  selectedEnsembleIds = [],
  selectedProjectIds = [],
}: {
  ensembles?: Ensemble[];
  piece?: Piece;
  projects?: Project[];
  selectedEnsembleIds?: string[];
  selectedProjectIds?: string[];
}) {
  const { feedback, saving, runWithFeedback } = useAdminActionFeedback();
  const admin = useTranslations("admin");
  const organizationId = useScopedAdminOrganizationId();
  const router = useRouter();
  const createPieceMutation = useScopedAdminAction(
    createScopedPieceAction,
  );
  const updatePieceMutation = useScopedAdminAction(
    updateScopedPieceAction,
  );
  const [selectedProjectIdsState, setSelectedProjectIdsState] = useState(
    () => new Set(selectedProjectIds),
  );
  const [now] = useState(() => Date.now());
  const upcomingProjects = projects.filter(
    (project) =>
      !project.starts_at || new Date(project.starts_at).getTime() >= now,
  );
  const historicalProjects = projects.filter(
    (project) =>
      project.starts_at && new Date(project.starts_at).getTime() < now,
  );
  const selectedHistoricalProjects = historicalProjects.filter((project) =>
    selectedProjectIdsState.has(project.id),
  );
  const unselectedHistoricalProjects = historicalProjects.filter(
    (project) => !selectedProjectIdsState.has(project.id),
  );

  function setProjectSelected(projectId: string, selected: boolean) {
    setSelectedProjectIdsState((current) => {
      const next = new Set(current);

      if (selected) {
        next.add(projectId);
      } else {
        next.delete(projectId);
      }

      return next;
    });
  }

  async function savePiece(formData: FormData) {
    if (!piece) {
      await createPieceMutation(formData);
      return;
    }

    const result = await runWithFeedback(
      updatePieceMutation,
      formData,
      admin("pieceSaved"),
      false,
    );
    if (!result) return;

    if (result.slug !== piece.slug) {
      router.replace(
        buildOrganizationScopedPath(organizationId, [
          "admin",
          "pieces",
          result.slug,
        ]),
      );
    } else {
      router.refresh();
    }
  }

  return (
    <form action={savePiece} className="space-y-4">
      {piece ? <input type="hidden" name="id" value={piece.id} /> : null}
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.title" /></span>
        <input className={inputClass} name="title" defaultValue={piece?.title} required />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.slug" /></span>
        <input className={inputClass} name="slug" defaultValue={piece?.slug} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.composer" /></span>
          <input className={inputClass} name="composer" defaultValue={piece?.composer ?? ""} />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.arrangement" /></span>
          <input className={inputClass} name="arranger" defaultValue={piece?.arranger ?? ""} />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.category" /></span>
          <select
            className={inputClass}
            name="category"
            defaultValue={piece?.category ?? "Popular Songs"}
          >
            {PIECE_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.status" /></span>
          <select className={inputClass} name="status" defaultValue={piece?.status ?? "in_progress"}>
            <option value="in_progress"><T id="pieces.status.learning" /></option>
            <option value="ready"><T id="pieces.status.ready" /></option>
            <option value="archived"><T id="pieces.status.archived" /></option>
          </select>
        </label>
      </div>
      <p className="text-sm text-slate-600">{admin("statusImpact")}</p>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-slate-800">
          <T id="admin.ensembleAssignments" />
        </legend>
        {ensembles.length > 0 ? (
          ensembles.map((ensemble) => (
            <label
              className="flex min-h-11 items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800"
              key={ensemble.id}
            >
              <input
                className="h-5 w-5 accent-teal-700"
                defaultChecked={selectedEnsembleIds.includes(ensemble.id)}
                name="ensemble_ids"
                type="checkbox"
                value={ensemble.id}
              />
              <span>{ensemble.name}</span>
            </label>
          ))
        ) : (
          <p className="text-sm text-slate-500"><T id="admin.noActiveEnsembles" /></p>
        )}
        <p className="text-xs text-slate-500"><T id="admin.ensembleAssignmentsHelp" /></p>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-slate-800"><T id="admin.concertsProjects" /></legend>
        {projects.length > 0 ? (
          <>
            {upcomingProjects.map((project) => (
              <PieceProjectOption
                checked={selectedProjectIdsState.has(project.id)}
                key={project.id}
                onCheckedChange={(checked) => setProjectSelected(project.id, checked)}
                project={project}
              />
            ))}
            {selectedHistoricalProjects.length > 0 ? (
              <>
                <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <T id="admin.selectedHistoricalConcerts" />
                </p>
                {selectedHistoricalProjects.map((project) => (
                  <PieceProjectOption
                    checked
                    key={project.id}
                    onCheckedChange={(checked) => setProjectSelected(project.id, checked)}
                    project={project}
                  />
                ))}
              </>
            ) : null}
            {unselectedHistoricalProjects.length > 0 ? (
              <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <summary className="cursor-pointer list-none text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
                  <T id="admin.selectHistoricalConcerts" />{" "}
                  <span className="font-normal text-slate-500">({unselectedHistoricalProjects.length})</span>
                </summary>
                <div className="mt-3 space-y-2">
                  {unselectedHistoricalProjects.map((project) => (
                    <PieceProjectOption
                      checked={selectedProjectIdsState.has(project.id)}
                      key={project.id}
                      onCheckedChange={(checked) => setProjectSelected(project.id, checked)}
                      project={project}
                    />
                  ))}
                </div>
              </details>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-slate-500"><T id="admin.noConcertsProjects" /></p>
        )}
      </fieldset>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="admin.practiceNote" /></span>
        <textarea
          className={textAreaClass}
          name="practice_note"
          rows={4}
          defaultValue={piece?.practice_note ?? ""}
        />
      </label>
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-teal-700"
          name="is_visible"
          type="checkbox"
          defaultChecked={piece?.is_visible ?? true}
        />
        <T id="admin.publishedForMembers" />
      </label>
      {feedback ? <AdminInlineFeedback feedback={feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="buttons.save" />}
      </button>
    </form>
  );
}

function PieceProjectOption({
  checked,
  onCheckedChange,
  project,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  project: Project;
}) {
  const locale = useLocale();
  return (
    <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-900">
      <input
        checked={checked}
        className="h-5 w-5 accent-teal-700"
        name="project_ids"
        onChange={(event) => onCheckedChange(event.target.checked)}
        type="checkbox"
        value={project.id}
      />
      <span>
        {project.title}
        {project.starts_at ? (
          <span className="ml-2 font-normal text-slate-500">
            {formatDateTime(project.starts_at, locale)}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export function LearningResourceForm({
  resource,
}: {
  resource?: LearningResource;
}) {
  const router = useRouter();
  const organizationId = useScopedAdminOrganizationId();
  const saveLearningResourceMutation = useScopedAdminAction(
    saveScopedLearningResourceAction,
  );
  const upload = useUploadFeedback();
  const [saving, setSaving] = useState(false);

  async function saveResource(formData: FormData) {
    const reservations: ReservedChoirUpload[] = [];
    const title = String(formData.get("title") ?? "").trim();
    const slug = slugify(String(formData.get("slug") || title));
    const resourceType = String(formData.get("resource_type") ?? "pdf");
    let resourceId = resource?.id;

    upload.reset();
    setSaving(true);

    try {
      if (!slug) {
        throw new Error("Title is required.");
      }

      const filesToUpload = [
        ...(learningResourceSupportsPdf(resourceType)
          ? [
              {
                allowedExtensions: pdfExtensions,
                field: "file",
                label: "PDF file",
                pathField: "uploaded_file_path",
                resourceKind: "learning_resource_pdf" as const,
                tokenField: "uploaded_file_reservation_token",
              },
            ]
          : []),
        ...(learningResourceIsMusicXmlExercise(resourceType)
          ? [
              {
                allowedExtensions: musicXmlExtensions,
                field: "musicxml_file",
                label: "MusicXML file",
                pathField: "uploaded_musicxml_file_path",
                resourceKind: "learning_resource_musicxml" as const,
                tokenField: "uploaded_musicxml_reservation_token",
              },
              {
                allowedExtensions: audioExtensions,
                field: "audio_file",
                label: "Audio file",
                pathField: "uploaded_audio_file_path",
                resourceKind: "learning_resource_audio" as const,
                tokenField: "uploaded_audio_reservation_token",
              },
            ]
          : []),
      ];

      for (const {
        allowedExtensions,
        field,
        label,
        pathField,
        resourceKind,
        tokenField,
      } of filesToUpload) {
        const file = formData.get(field);

        if (!(file instanceof File) || file.size === 0) {
          continue;
        }

        validateFileExtension(file, allowedExtensions, label);
        const reservation = await reserveAndUploadLearningResourceFile(
          file,
          { fileName: file.name, resourceId, resourceKind },
          (progress) => {
            upload.progress(file.name, progress);
          },
          organizationId,
        );
        resourceId = reservation.resourceId;
        reservations.push(reservation);
        formData.set(pathField, reservation.objectName);
        formData.set(tokenField, reservation.reservationToken);
      }

      if (!resource && resourceId) {
        formData.set("uploaded_resource_id", resourceId);
      }

      formData.delete("file");
      formData.delete("musicxml_file");
      formData.delete("audio_file");

      upload.finalizing();
      await saveLearningResourceMutation(formData);
      completeReservedChoirUploads(reservations);
      upload.saved();

      if (!resource) {
        router.push(adminFeedbackUrl(
          buildOrganizationScopedPath(organizationId, [
            "admin",
            "learning",
            slug,
          ]),
          "learning_created",
        ));
      }

      router.refresh();
    } catch (error) {
      await cleanupReservedChoirUploads(reservations);
      upload.failed(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form action={saveResource} className="space-y-4">
      {resource ? <p className="text-sm text-slate-600"><T id="admin.learningLayout" /></p> : null}
      {resource ? <input type="hidden" name="id" value={resource.id} /> : null}
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.title" /></span>
        <input
          className={inputClass}
          name="title"
          defaultValue={resource?.title}
          required
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.slug" /></span>
        <input className={inputClass} name="slug" defaultValue={resource?.slug} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.category" /></span>
          <select
            className={inputClass}
            name="category"
            defaultValue={resource?.category ?? "Reading Notes"}
          >
            {learningCategories.map((category) => (
              <option key={category} value={category}>
                {category === "Choir Practice" ? <T id="guidedPractice.types.exercise" /> : category}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.type" /></span>
          <select
            className={inputClass}
            name="resource_type"
            defaultValue={resource?.resource_type ?? "pdf"}
          >
            <option value="pdf"><T id="admin.resourceTypes.pdf" /></option>
            <option value="youtube"><T id="admin.resourceTypes.youtube" /></option>
            <option value="pdf_youtube"><T id="admin.resourceTypes.pdfYoutube" /></option>
            <option value="external_link"><T id="admin.resourceTypes.externalLink" /></option>
            <option value="article"><T id="admin.resourceTypes.article" /></option>
            <option value="exercise"><T id="admin.resourceTypes.exercise" /></option>
            <option value="musicxml_exercise"><T id="admin.musicXmlExercise" /></option>
          </select>
        </label>
      </div>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.description" /></span>
        <textarea
          className={textAreaClass}
          name="description"
          rows={4}
          defaultValue={resource?.description ?? ""}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800">
          <T id="admin.resourceLink" />
        </span>
        <input
          className={inputClass}
          name="external_url"
          placeholder="https://www.youtube.com/watch?v=..."
          defaultValue={resource?.external_url ?? ""}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800">
          <T id="admin.resourcePdf" />
        </span>
        <input
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
          name="file"
          type="file"
          accept="application/pdf"
        />
        {resource?.file_path ? (
          <span className="mt-2 block text-sm text-slate-500">
            <T id="admin.currentFile" /> · {resource.file_path}
          </span>
        ) : null}
      </label>
      <section className="space-y-4 rounded-lg border border-slate-200 p-4">
        <div>
          <h3 className="font-semibold text-slate-950"><T id="admin.musicXmlExercise" /></h3>
          <p className="mt-1 text-sm text-slate-600">
            <T id="admin.xmlFields" />
          </p>
        </div>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.musicXmlFile" /></span>
          <input
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
            name="musicxml_file"
            type="file"
            accept=".musicxml,.mxl,.xml,text/xml,application/xml,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml"
          />
          {resource?.musicxml_file_path ? (
            <span className="mt-2 block text-sm text-slate-500">
              <T id="admin.currentFile" /> · {resource.musicxml_file_path}
            </span>
          ) : null}
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">
            <T id="admin.fallbackAudio" />
          </span>
          <input
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
            name="audio_file"
            type="file"
            accept="audio/*"
          />
          {resource?.audio_file_path ? (
            <span className="mt-2 block text-sm text-slate-500">
              <T id="admin.currentFile" /> · {resource.audio_file_path}
            </span>
          ) : null}
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="text-sm font-semibold text-slate-800"><T id="admin.renderer" /></span>
            <select
              className={inputClass}
              name="musicxml_renderer"
              defaultValue={resource?.musicxml_renderer ?? "osmd"}
            >
              <option value="osmd"><T id="admin.renderers.osmdReliable" /></option>
              <option value="alphatab"><T id="admin.renderers.alphaTabPlayback" /></option>
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">
              <T id="admin.musicXmlDefaultTempo" />
            </span>
            <input
              className={inputClass}
              name="default_tempo_bpm"
              type="number"
              min={minMusicXmlTempoBpm}
              max={maxMusicXmlTempoBpm}
              defaultValue={resource?.default_tempo_bpm ?? 100}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">
              <T id="admin.defaultWarmupDirection" />
            </span>
            <select
              className={inputClass}
              name="default_warmup_direction"
              defaultValue={resource?.default_warmup_direction ?? "up"}
            >
              <option value="up"><T id="admin.warmupDirections.up" /></option>
              <option value="down"><T id="admin.warmupDirections.down" /></option>
            </select>
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">
              <T id="admin.minTranspose" />
            </span>
            <input
              className={inputClass}
              name="min_transpose_semitones"
              type="number"
              defaultValue={resource?.min_transpose_semitones ?? -5}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">
              <T id="admin.defaultTranspose" />
            </span>
            <input
              className={inputClass}
              name="default_transpose_semitones"
              type="number"
              defaultValue={resource?.default_transpose_semitones ?? 0}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">
              <T id="admin.maxTranspose" />
            </span>
            <input
              className={inputClass}
              name="max_transpose_semitones"
              type="number"
              defaultValue={resource?.max_transpose_semitones ?? 5}
            />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
            <input
              className="h-5 w-5 accent-teal-700"
              name="allow_transposition"
              type="checkbox"
              defaultChecked={resource?.allow_transposition ?? false}
            />
            <T id="admin.allowTranspose" />
          </label>
          <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
            <input
              className="h-5 w-5 accent-teal-700"
              name="allow_looping"
              type="checkbox"
              defaultChecked={resource?.allow_looping ?? true}
            />
            <T id="admin.allowLoop" />
          </label>
        </div>
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.difficulty" /></span>
          <select
            className={inputClass}
            name="difficulty"
            defaultValue={resource?.difficulty ?? "beginner"}
          >
            <option value="beginner"><T id="admin.difficulties.beginner" /></option>
            <option value="intermediate"><T id="admin.difficulties.intermediate" /></option>
            <option value="advanced"><T id="admin.difficulties.advanced" /></option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.minutes" /></span>
          <input
            className={inputClass}
            name="estimated_minutes"
            type="number"
            min={1}
            defaultValue={resource?.estimated_minutes ?? ""}
          />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
          <input
            className="h-5 w-5 accent-teal-700"
            name="is_first_step"
            type="checkbox"
            defaultChecked={resource?.is_first_step ?? false}
          />
          <T id="admin.firstSteps" />
        </label>
        <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
          <input
            className="h-5 w-5 accent-teal-700"
            name="is_visible"
            type="checkbox"
            defaultChecked={resource?.is_visible ?? true}
          />
          <T id="adminRead.visible" />
        </label>
      </div>
      {upload.feedback ? <AdminInlineFeedback feedback={upload.feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="admin.saveResource" />}
      </button>
    </form>
  );
}

export function DeleteLearningResourceForm({
  className = "rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700",
  resource,
}: {
  className?: string;
  resource: LearningResource;
}) {
  const t = useTranslations("admin.confirm");
  const action = useScopedAdminAction(
    deleteScopedLearningResourceAction,
  );

  return (
    <form action={action}>
      <input type="hidden" name="id" value={resource.id} />
      <ConfirmSubmitButton
        className={className}
        message={t("deleteLearningResource", { title: resource.title })}
      >
        <T id="admin.deleteLearningResource" />
      </ConfirmSubmitButton>
    </form>
  );
}

export function DeletePieceForm({
  className = "whitespace-nowrap rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700",
  piece,
}: {
  className?: string;
  piece: Piece;
}) {
  const t = useTranslations("admin.confirm");
  const action = useScopedAdminAction(deleteScopedPieceAction);

  return (
    <form action={action}>
      <input type="hidden" name="id" value={piece.id} />
      <ConfirmSubmitButton
        className={className}
        message={t("deletePiece", { title: piece.title })}
      >
        <T id="admin.deletePiece" />
      </ConfirmSubmitButton>
    </form>
  );
}

export function UploadFileForm({
  audienceContexts,
  measureMaps,
  piece,
}: {
  audienceContexts: PieceFileAudienceContext[];
  measureMaps: Array<{
    audioFileTitle: string | null;
    entryCount: number;
    id: string;
    isActive: boolean;
  }>;
  piece: Piece;
}) {
  const admin = useTranslations("admin");
  const organizationId = useScopedAdminOrganizationId();
  const uploadPieceFileMutation = useScopedAdminAction(
    uploadScopedPieceFileAction,
  );
  const upload = useUploadFeedback();
  const [fileType, setFileType] = useState("pdf");
  const [usageRevision, setUsageRevision] = useState(0);
  const [saving, setSaving] = useState(false);

  async function uploadFile(formData: FormData) {
    const file = formData.get("file");
    let reservation: ReservedResourceUpload | null = null;

    upload.reset();
    setSaving(true);

    try {
      if (!(file instanceof File) || file.size === 0) {
        throw new Error("Please choose a file.");
      }

      const selectedFileType = String(formData.get("file_type") ?? "pdf");
      validateFileExtension(
        file,
        pieceFileExtensionsByType[selectedFileType] ??
          pieceFileExtensionsByType.other,
        `${fileTypeLabel(selectedFileType)} file`,
      );
      reservation = await reserveAndUploadPieceFile(
        file,
        {
          fileName: file.name,
          pieceId: piece.id,
          resourceKind: "piece_file",
          declaredFileType: selectedFileType,
        },
        (progress) => {
          upload.progress(file.name, progress);
        },
        organizationId,
      );
      formData.set("uploaded_storage_path", reservation.objectName);
      formData.set("uploaded_reservation_token", reservation.reservationToken);
      formData.set("uploaded_resource_id", reservation.resourceId);
      formData.set("uploaded_file_name", file.name);
      formData.delete("file");

      upload.finalizing();
      await uploadPieceFileMutation(formData);
      completeReservedChoirUploads([reservation]);
      setUsageRevision((current) => current + 1);
      upload.saved();
    } catch (error) {
      if (reservation) {
        await cleanupReservedChoirUploads([reservation]);
      }

      upload.failed(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form action={uploadFile} className="space-y-4">
      <input type="hidden" name="piece_id" value={piece.id} />
      <input type="hidden" name="piece_slug" value={piece.slug} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.section" /></span>
          <select
            className={inputClass}
            name="file_type"
            onChange={(event) => setFileType(event.target.value)}
            value={fileType}
          >
            <option value="pdf"><T id="pieces.sheetMusic" /></option>
            <option value="audio"><T id="pieces.playbacks" /></option>
            <option value="musicxml"><T id="admin.fileTypes.musicxml" /></option>
            <option value="text"><T id="admin.fileTypes.text" /></option>
            <option value="other"><T id="common.other" /></option>
          </select>
        </label>
      </div>
      {audienceContexts.map(({ ensemble, voiceGroups }) => (
        <VoiceGroupAudienceFields
          fieldNames={{
            audienceScope: `audience_scope_${ensemble.id}`,
            voiceGroupIds: `voice_group_ids_${ensemble.id}`,
          }}
          key={ensemble.id}
          legend={ensemble.name}
          voiceGroups={voiceGroups}
        />
      ))}
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.name" /></span>
        <input
          className={inputClass}
          name="title"
          placeholder={admin("fileTitlePlaceholder")}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="admin.file" /></span>
        <input
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
          name="file"
          type="file"
          accept="application/pdf,audio/*,.musicxml,.mxl,.xml,text/xml,application/xml,text/plain"
          required
        />
      </label>
      {fileType === "audio" || fileType === "musicxml" ? (
        <p className="text-sm text-slate-600">{admin("playbackAudience")}</p>
      ) : null}
      {fileType === "audio" && measureMaps.length > 0 ? (
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">
            {admin("measureMap.reuseLabel")}
          </span>
          <select className={inputClass} name="measure_map_id" defaultValue="">
            <option value="">{admin("measureMap.reuseNone")}</option>
            {measureMaps.map((map) => (
              <option key={map.id} value={map.id}>
                {admin("measureMap.reuseOption", {
                  count: map.entryCount,
                  status: map.isActive
                    ? admin("active")
                    : admin("measureMap.replaced"),
                  title:
                    map.audioFileTitle ??
                    admin("measureMap.reuseUnknownPlayback"),
                })}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs leading-5 text-slate-500">
            {admin("measureMap.reuseHelp")}
          </span>
        </label>
      ) : null}
      {fileType === "musicxml" ? (
        <div className="space-y-3">
          <MusicXmlUsageControls key={usageRevision} />
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">
                <T id="admin.musicXmlDefaultTempo" />
              </span>
              <input
                className={inputClass}
                name="musicxml_default_tempo_bpm"
                type="number"
                min={minMusicXmlTempoBpm}
                max={maxMusicXmlTempoBpm}
                defaultValue={defaultMusicXmlTempoBpm}
              />
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">
                <T id="admin.musicXmlMinTempo" />
              </span>
              <input
                className={inputClass}
                name="musicxml_min_tempo_bpm"
                type="number"
                min={minMusicXmlTempoBpm}
                max={maxMusicXmlTempoBpm}
                defaultValue={minMusicXmlTempoBpm}
              />
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">
                <T id="admin.musicXmlMaxTempo" />
              </span>
              <input
                className={inputClass}
                name="musicxml_max_tempo_bpm"
                type="number"
                min={minMusicXmlTempoBpm}
                max={maxMusicXmlTempoBpm}
                defaultValue={maxMusicXmlTempoBpm}
              />
            </label>
          </div>
        </div>
      ) : null}
      {upload.feedback ? <AdminInlineFeedback feedback={upload.feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.uploading" /> : <T id="buttons.upload" />}
      </button>
    </form>
  );
}

export function AdminFileList({
  audienceContexts,
  files,
  piece,
  voiceGroups,
}: {
  audienceContexts: PieceFileAudienceContext[];
  files: PieceFileWithAudience[];
  piece: Piece;
  voiceGroups: VoiceGroup[];
}) {
  const ordering = useTranslations("admin.ordering");
  const admin = useTranslations("admin");
  const common = useTranslations("common");
  const pieces = useTranslations("pieces");
  const reorderPieceFilesMutation = useScopedAdminAction(
    reorderScopedPieceFilesAction,
  );

  if (files.length === 0) {
    return <p className="text-sm text-slate-600"><T id="admin.noFiles" /></p>;
  }

  const sections = [
    { fileType: "pdf", label: pieces("sheetMusic") },
    { fileType: "audio", label: pieces("playbacks") },
    { fileType: "musicxml", label: ordering("musicXmlFiles") },
    { fileType: "text", label: admin("fileTypes.text") },
    { fileType: "other", label: common("other") },
  ].map((section) => ({
    ...section,
    files: files.filter((file) => file.file_type === section.fileType),
  }));

  return (
    <div className="space-y-6">
      {sections.map((section) =>
        section.files.length > 0 ? (
          <section className="space-y-3" key={section.fileType}>
            <div className="flex items-end justify-between gap-3">
              <h3 className="text-lg font-semibold text-slate-950">
                {section.label}
              </h3>
              <span className="text-sm text-[var(--workspace-text-muted)]">
                {ordering("itemCount", { count: section.files.length })}
              </span>
            </div>
            <SortableAdminList
              cancelLabel={ordering("reset")}
              errorMessage={ordering("saveError")}
              instructions={ordering("fileInstructions")}
              items={section.files.map(
                (file): SortableAdminItem => ({
                  content: (
                    <AdminFileRow
                      audienceContexts={audienceContexts}
                      file={file}
                      piece={piece}
                      voiceGroups={voiceGroups}
                    />
                  ),
                  id: file.id,
                  label: file.title,
                }),
              )}
              moveLabel={ordering("move")}
              onSave={(orderedIds) =>
                reorderPieceFilesMutation(
                  piece.id,
                  section.fileType,
                  orderedIds,
                )
              }
              saveLabel={ordering("save")}
              savedMessage={ordering("saved")}
              savingLabel={ordering("saving")}
            />
          </section>
        ) : null,
      )}
    </div>
  );
}

function AdminFileRow({
  audienceContexts,
  file,
  piece,
  voiceGroups,
}: {
  audienceContexts: PieceFileAudienceContext[];
  file: PieceFileWithAudience;
  piece: Piece;
  voiceGroups: VoiceGroup[];
}) {
  const admin = useTranslations("admin");
  const playback = useTranslations("admin.playbackFiles");
  const playbackSet = file.playback_tracks?.find((track) => track.playback_sets)?.playback_sets;
  const isMixer = playbackSet?.mode === "mixer_ready";
  const confirm = useTranslations("admin.confirm");
  const deletePieceFileMutation = useScopedAdminAction(
    deleteScopedPieceFileAction,
  );
  const musicXmlAnalysis = musicXmlPlaybackAnalysisFromRelation(
    file.musicxml_playback_analyses,
  );

  return (
    <div className="space-y-3 px-4 py-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <span className="block truncate font-semibold text-slate-950">
            {file.title}
          </span>
          {file.file_type === "audio" ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className={`rounded-full px-2.5 py-1 font-semibold ${isMixer ? "bg-teal-100 text-teal-900" : "bg-slate-100 text-slate-700"}`}>
                {playback(isMixer ? "mixer" : "traditional")}
              </span>
              {playbackSet ? <span className="break-words text-slate-600">{playback("set", { name: playbackSet.name })}</span> : null}
            </div>
          ) : null}
          <span className="mt-1 block text-sm text-slate-500">
            {fileTypeLabel(file.file_type)}
            {file.file_type === "musicxml" && !file.is_musicxml_score_following && file.is_sheet_music
              ? ` - ${admin("musicXmlInlineSheetMusic")}`
              : ""}
            {file.file_type === "musicxml" && !file.is_musicxml_score_following && file.is_musicxml_playback
              ? ` - ${admin("musicXmlGeneratedPlayback")}`
              : ""}
            {file.file_type === "musicxml" && file.is_musicxml_score_following
              ? ` - ${admin("musicXmlScoreFollowingPlayer")}`
              : ""}
          </span>
        </div>
        <form action={deletePieceFileMutation}>
          <input type="hidden" name="id" value={file.id} />
          <ConfirmSubmitButton
            className="rounded-md border border-red-200 px-3 py-2 text-sm font-semibold text-red-700"
            message={confirm("deletePieceFile", { title: file.title })}
          >
            <T id="buttons.delete" />
          </ConfirmSubmitButton>
        </form>
      </div>
      {file.file_type === "musicxml" ? (
        <MusicXmlUsageForm fileId={file.id}>
          <MusicXmlUsageControls
            key={`${file.id}:${file.is_sheet_music}:${file.is_musicxml_playback}:${file.is_musicxml_score_following}`}
            playback={file.is_musicxml_playback}
            scoreFollowing={file.is_musicxml_score_following}
            sheetMusic={file.is_sheet_music}
          />
          <div className="grid gap-3 sm:grid-cols-4 sm:items-end">
            <label className="text-xs font-semibold text-slate-700">
              <T id="admin.musicXmlDefaultTempo" />
              <input
                className="mt-1 min-h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-500"
                defaultValue={
                  file.musicxml_default_tempo_bpm ?? defaultMusicXmlTempoBpm
                }
                max={maxMusicXmlTempoBpm}
                min={minMusicXmlTempoBpm}
                name="musicxml_default_tempo_bpm"
                type="number"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              <T id="admin.musicXmlMinTempo" />
              <input
                className="mt-1 min-h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-500"
                defaultValue={file.musicxml_min_tempo_bpm ?? minMusicXmlTempoBpm}
                max={maxMusicXmlTempoBpm}
                min={minMusicXmlTempoBpm}
                name="musicxml_min_tempo_bpm"
                type="number"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              <T id="admin.musicXmlMaxTempo" />
              <input
                className="mt-1 min-h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-500"
                defaultValue={file.musicxml_max_tempo_bpm ?? maxMusicXmlTempoBpm}
                max={maxMusicXmlTempoBpm}
                min={minMusicXmlTempoBpm}
                name="musicxml_max_tempo_bpm"
                type="number"
              />
            </label>
            <button
              className="min-h-10 rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
              type="submit"
            >
              <T id="buttons.save" />
            </button>
          </div>
        </MusicXmlUsageForm>
      ) : null}
      {file.file_type === "musicxml" ? (
        <AdminMusicXmlSetup
          analysis={musicXmlAnalysis}
          fileId={file.id}
          key={`${file.storage_path}:${musicXmlAnalysis?.analyzed_at ?? "pending"}:${file.musicxml_part_mappings?.map((mapping) => `${mapping.source_part_id}:${mapping.role}:${mapping.voice_group_id ?? ""}`).join("|") ?? ""}`}
          mappings={file.musicxml_part_mappings}
          sourceRevision={file.storage_path}
          voiceGroups={voiceGroups}
        />
      ) : null}
      {file.file_type === "audio" || file.file_type === "musicxml" ? (
        <ReplacePiecePlaybackForm file={file} piece={piece} />
      ) : null}
      <div className="space-y-3">
        {audienceContexts.map((audienceContext) => {
          const canonicalAudience =
            file.ensemble_piece_file_audiences?.find(
              (audience) =>
                audience.ensemble_id === audienceContext.ensemble.id,
            );

          return canonicalAudience ? (
            <PieceFileAudienceForm
              audience={canonicalAudience}
              context={audienceContext}
              file={file}
              key={audienceContext.ensemble.id}
              piece={piece}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}

function ReplacePiecePlaybackForm({
  file,
  piece,
}: {
  file: PieceFile;
  piece: Piece;
}) {
  const admin = useTranslations(
    file.file_type === "musicxml"
      ? "admin.musicXmlReplacement"
      : "admin.playbackReplacement",
  );
  const replacementExtensions =
    file.file_type === "musicxml" ? musicXmlExtensions : audioExtensions;
  const declaredFileType =
    file.file_type === "musicxml" ? "musicxml" : "audio";
  const organizationId = useScopedAdminOrganizationId();
  const replacePlayback = useScopedAdminAction(
    replaceScopedPiecePlaybackAction,
  );
  const router = useRouter();
  const upload = useUploadFeedback();
  const [saving, setSaving] = useState(false);

  async function submit(formData: FormData) {
    const replacement = formData.get("file");
    let reservation: ReservedResourceUpload | null = null;
    upload.reset();
    setSaving(true);

    try {
      if (!(replacement instanceof File) || replacement.size === 0) {
        throw new Error(admin("chooseFile"));
      }
      validateFileExtension(replacement, replacementExtensions, admin("fileType"));
      reservation = await reserveAndUploadPieceFile(
        replacement,
        {
          declaredFileType,
          fileName: replacement.name,
          pieceId: piece.id,
          resourceId: file.id,
          resourceKind: "piece_file",
        },
        (progress) => upload.progress(replacement.name, progress),
        organizationId,
      );
      formData.set("uploaded_storage_path", reservation.objectName);
      formData.set("uploaded_reservation_token", reservation.reservationToken);
      formData.set("uploaded_resource_id", reservation.resourceId);
      formData.set("uploaded_file_name", replacement.name);
      formData.delete("file");
      upload.finalizing();
      await replacePlayback(formData);
      completeReservedChoirUploads([reservation]);
      upload.saved(admin("saved"));
      router.refresh();
    } catch (error) {
      if (reservation) await cleanupReservedChoirUploads([reservation]);
      upload.failed(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="rounded-md border border-slate-200 bg-slate-50 p-3">
      <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-slate-800">
        {admin("title")}
      </summary>
      <form action={submit} className="mt-3 space-y-3">
        <input name="id" type="hidden" value={file.id} />
        <input name="piece_id" type="hidden" value={piece.id} />
        <p className="text-xs leading-5 text-slate-600">{admin("help")}</p>
        <input
          accept={
            file.file_type === "musicxml"
              ? ".musicxml,.mxl,.xml,text/xml,application/xml,application/vnd.recordare.musicxml+xml"
              : "audio/*,.mp3,.wav,.m4a,.aac,.ogg"
          }
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
          name="file"
          required
          type="file"
        />
        {upload.feedback ? <AdminInlineFeedback feedback={upload.feedback} /> : null}
        <button
          className="min-h-10 rounded-md border border-teal-700 bg-white px-4 py-2 text-sm font-semibold text-teal-800 disabled:opacity-60"
          disabled={saving}
        >
          {saving ? admin("saving") : admin("action")}
        </button>
      </form>
    </details>
  );
}

function PieceFileAudienceForm({
  audience,
  context,
  file,
  piece,
}: {
  audience: NonNullable<
    PieceFileWithAudience["ensemble_piece_file_audiences"]
  >[number];
  context: PieceFileAudienceContext;
  file: PieceFile;
  piece: Piece;
}) {
  const action = useScopedAdminAction(saveScopedPieceFileAudienceAction);

  return (
    <form action={action} className="space-y-3">
      <input name="ensemble_id" type="hidden" value={context.ensemble.id} />
      <input name="piece_id" type="hidden" value={piece.id} />
      <input name="piece_file_id" type="hidden" value={file.id} />
      <VoiceGroupAudienceFields
        defaultScope={audience.audience_scope}
        legend={context.ensemble.name}
        selectedVoiceGroupIds={audienceVoiceGroupIds({
          audience_scope: audience.audience_scope,
          voice_group_audience_links:
            audience.voice_group_audience_links ?? [],
        })}
        voiceGroups={context.voiceGroups}
      />
      <button className="min-h-10 rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white">
        <T id="buttons.save" />
      </button>
    </form>
  );
}

function MusicXmlUsageForm({ children, fileId }: { children: React.ReactNode; fileId: string }) {
  const admin = useTranslations("admin");
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const action = useScopedAdminAction(
    updateScopedPieceFileMusicXmlUsageAction,
  );
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setSaveFailed(false);
    setSaving(true);
    try {
      await action(formData);
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      onSubmit={save}
      aria-busy={saving}
      className="space-y-3 rounded-md bg-slate-50 p-3"
      id={`musicxml-usage-${fileId}`}
      onReset={(event) => event.preventDefault()}
    >
      <input name="id" type="hidden" value={fileId} />
      <fieldset className="contents" disabled={saving}>{children}</fieldset>
      {saveFailed ? (
        <p className="text-sm text-red-700" role="alert">{admin("musicXmlUsageSaveError")}</p>
      ) : null}
    </form>
  );
}

export function PieceReferenceRecordingForm({
  piece,
  recording,
}: {
  piece: Piece;
  recording?: PieceReferenceRecording;
}) {
  const admin = useTranslations("admin");
  const router = useRouter();
  const organizationId = useScopedAdminOrganizationId();
  const saveReferenceRecordingMutation = useScopedAdminAction(
    saveScopedPieceReferenceRecordingAction,
  );
  const upload = useUploadFeedback();
  const [saving, setSaving] = useState(false);

  async function saveReferenceRecording(formData: FormData) {
    const file = formData.get("file");
    const recordingType = String(formData.get("recording_type") ?? "audio");
    let reservation: ReservedResourceUpload | null = null;

    upload.reset();
    setSaving(true);

    try {
      if (recordingType === "audio" && file instanceof File && file.size > 0) {
        validateFileExtension(file, audioExtensions, "Reference audio file");
        reservation = await reserveAndUploadPieceFile(
          file,
          {
            fileName: file.name,
            pieceId: piece.id,
            resourceId: recording?.id,
            resourceKind: "piece_reference_recording",
          },
          (progress) => {
            upload.progress(file.name, progress);
          },
          organizationId,
        );
        formData.set("uploaded_storage_path", reservation.objectName);
        formData.set("uploaded_reservation_token", reservation.reservationToken);
        formData.set("uploaded_resource_id", reservation.resourceId);
      }

      formData.delete("file");

      upload.finalizing();
      await saveReferenceRecordingMutation(formData);
      if (reservation) completeReservedChoirUploads([reservation]);
      upload.saved();
      router.refresh();
    } catch (error) {
      if (reservation) {
        await cleanupReservedChoirUploads([reservation]);
      }

      upload.failed(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form action={saveReferenceRecording} className="space-y-4">
      {recording ? <input type="hidden" name="id" value={recording.id} /> : null}
      <input type="hidden" name="piece_id" value={piece.id} />
      <input type="hidden" name="piece_slug" value={piece.slug} />
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.title" /></span>
        <input
          className={inputClass}
          name="title"
          defaultValue={recording?.title}
          placeholder={admin("referenceExample")}
          required
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.type" /></span>
        <select
          className={inputClass}
          name="recording_type"
          defaultValue={recording?.recording_type ?? "audio"}
        >
          <option value="audio"><T id="admin.recordingTypes.audioUpload" /></option>
          <option value="youtube"><T id="admin.recordingTypes.youtube" /></option>
          <option value="external_link"><T id="admin.recordingTypes.externalLink" /></option>
        </select>
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.description" /></span>
        <textarea
          className={textAreaClass}
          name="description"
          rows={3}
          defaultValue={recording?.description ?? ""}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800">
          <T id="admin.measureMap.audioFile" />
        </span>
        <input
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
          name="file"
          type="file"
          accept="audio/*"
        />
        {recording?.storage_path ? (
          <span className="mt-2 block text-sm text-slate-500">
            <T id="admin.currentFile" /> · {recording.storage_path}
          </span>
        ) : null}
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800">
          <T id="admin.resourceLink" />
        </span>
        <input
          className={inputClass}
          name="external_url"
          type="url"
          placeholder="https://www.youtube.com/watch?v=..."
          defaultValue={recording?.external_url ?? ""}
        />
      </label>
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-teal-700"
          name="is_published"
          type="checkbox"
          defaultChecked={recording?.is_published ?? false}
        />
        <T id="admin.publishedForMembers" />
      </label>
      {upload.feedback ? <AdminInlineFeedback feedback={upload.feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="admin.saveReference" />}
      </button>
    </form>
  );
}

export function AdminPieceReferenceRecordingList({
  piece,
  recordings,
}: {
  piece: Piece;
  recordings: PieceReferenceRecording[];
}) {
  const types = useTranslations("admin.recordingTypes");
  const t = useTranslations("admin.confirm");
  const ordering = useTranslations("admin.ordering");
  const deleteReferenceRecordingMutation = useScopedAdminAction(
    deleteScopedPieceReferenceRecordingAction,
  );
  const reorderReferenceRecordingsMutation = useScopedAdminAction(
    reorderScopedPieceReferenceRecordingsAction,
  );

  if (recordings.length === 0) {
    return <p className="text-sm text-slate-600"><T id="admin.noReferenceRecordings" /></p>;
  }

  return (
    <SortableAdminList
      cancelLabel={ordering("reset")}
      errorMessage={ordering("saveError")}
      instructions={ordering("referenceRecordingInstructions")}
      items={recordings.map(
        (recording): SortableAdminItem => ({
          id: recording.id,
          label: recording.title,
          content: (
            <section className="space-y-4 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-950">
                    {recording.title}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    {types(recording.recording_type === "external_link" ? "externalLink" : recording.recording_type === "youtube" ? "youtube" : "audioUpload")} -{" "}
                    {recording.is_published ? <T id="admin.published" /> : <T id="admin.unpublished" />}
                  </p>
                  {recording.external_url ? (
                    <p className="mt-1 break-all text-sm text-slate-500">
                      {recording.external_url}
                    </p>
                  ) : null}
                </div>
                <form action={deleteReferenceRecordingMutation}>
                  <input type="hidden" name="id" value={recording.id} />
                  <ConfirmSubmitButton
                    className="rounded-md border border-red-200 px-3 py-2 text-sm font-semibold text-red-700"
                    message={t("deleteReferenceRecording", {
                      title: recording.title,
                    })}
                  >
                    <T id="buttons.delete" />
                  </ConfirmSubmitButton>
                </form>
              </div>
              <PieceReferenceRecordingForm
                piece={piece}
                recording={recording}
              />
            </section>
          ),
        }),
      )}
      moveLabel={ordering("move")}
      onSave={(orderedIds) =>
        reorderReferenceRecordingsMutation(
          piece.id,
          piece.slug,
          orderedIds,
        )
      }
      saveLabel={ordering("save")}
      savedMessage={ordering("saved")}
      savingLabel={ordering("saving")}
    />
  );
}

export function RehearsalForm({
  rehearsal,
  pieces,
  selectedPieceIds = [],
  selectedPieceNotes = {},
  selectedVoiceGroupIds = [],
  voiceGroups,
}: {
  rehearsal?: Rehearsal;
  pieces: Piece[];
  selectedPieceIds?: string[];
  selectedPieceNotes?: Record<string, string | null>;
  selectedVoiceGroupIds?: string[];
  voiceGroups: VoiceGroup[];
}) {
  const locale = useLocale();
  const admin = useTranslations("admin");
  const { feedback, saving, runWithFeedback } = useAdminActionFeedback();
  const saveRehearsalMutation = useScopedEnsembleAdminAction(
    saveScopedRehearsalAction,
  );
  const rehearsalTypes = useTranslations("admin.batchCalendar");
  const localValue = rehearsal?.starts_at
    ? formatDateTimeInput(rehearsal.starts_at)
    : "";
  const localEndValue = rehearsal?.ends_at ? formatDateTimeInput(rehearsal.ends_at) : "";
  const [rehearsalTypeValue, setRehearsalTypeValue] = useState(
    rehearsal?.type ?? "regular",
  );
  const [plannedPieceIds, setPlannedPieceIds] = useState(
    () => new Set(selectedPieceIds),
  );
  const [plannedPieceNotes, setPlannedPieceNotes] = useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        pieces.map((piece) => [piece.id, selectedPieceNotes[piece.id] ?? ""]),
      ),
  );
  const primaryPieces = pieces.filter(
    (piece) => piece.status === "in_progress" || plannedPieceIds.has(piece.id),
  );
  const otherPieces = pieces.filter(
    (piece) => piece.status !== "in_progress" && !plannedPieceIds.has(piece.id),
  );

  function setPiecePlanned(pieceId: string, checked: boolean) {
    setPlannedPieceIds((current) => {
      const next = new Set(current);

      if (checked) {
        next.add(pieceId);
      } else {
        next.delete(pieceId);
      }

      return next;
    });
  }

  function setPieceNote(pieceId: string, value: string) {
    setPlannedPieceNotes((current) => ({
      ...current,
      [pieceId]: value,
    }));
  }

  async function saveRehearsal(formData: FormData) {
    if (!rehearsal) {
      await saveRehearsalMutation(formData);
      return;
    }

    await runWithFeedback(saveRehearsalMutation, formData, "Rehearsal saved.");
  }

  return (
    <form action={saveRehearsal} className="space-y-4">
      {rehearsal ? <input type="hidden" name="id" value={rehearsal.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.start" /></span>
          <input
            className={inputClass}
            name="starts_at"
            type="datetime-local"
            defaultValue={localValue}
            required
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.end" /></span>
          <input
            className={inputClass}
            name="ends_at"
            type="datetime-local"
            defaultValue={localEndValue}
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.type" /></span>
          <select
            className={inputClass}
            name="type"
            onChange={(event) => setRehearsalTypeValue(event.target.value as Rehearsal["type"])}
            value={rehearsalTypeValue}
          >
            {REHEARSAL_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {rehearsalTypes(`rehearsalTypes.${type.value}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.location" /></span>
        <input className={inputClass} name="location" defaultValue={rehearsal?.location ?? ""} />
      </label>
      <VoiceGroupAudienceFields
        defaultScope={rehearsal?.audience_scope ?? "all"}
        sectional={rehearsalTypeValue === "sectional"}
        selectedVoiceGroupIds={selectedVoiceGroupIds}
        voiceGroups={voiceGroups}
      />
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="admin.preparationNotes" /></span>
        <textarea
          className={textAreaClass}
          name="planned_notes"
          rows={3}
          defaultValue={rehearsal?.planned_notes ?? rehearsal?.description ?? ""}
        />
      </label>
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-teal-700"
          name="is_cancelled"
          type="checkbox"
          defaultChecked={rehearsal?.is_cancelled ?? false}
        />
        <T id="admin.cancelled" />
      </label>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-800"><T id="admin.plannedPieces" /></legend>
        {pieces.length > 0 ? (
          <>
            {primaryPieces.map((piece) => (
              <RehearsalPieceOption
                checked={plannedPieceIds.has(piece.id)}
                key={piece.id}
                noteValue={plannedPieceNotes[piece.id] ?? ""}
                onCheckedChange={(checked) => setPiecePlanned(piece.id, checked)}
                onNoteChange={(value) => setPieceNote(piece.id, value)}
                piece={piece}
              />
            ))}
            {otherPieces.length > 0 ? (
              <details className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                  <T id="admin.addOtherPieces" /> ({otherPieces.length})
                </summary>
                <div className="mt-3 space-y-3">
                  {otherPieces.map((piece) => (
                    <RehearsalPieceOption
                      checked={plannedPieceIds.has(piece.id)}
                      key={piece.id}
                      noteValue={plannedPieceNotes[piece.id] ?? ""}
                      onCheckedChange={(checked) => setPiecePlanned(piece.id, checked)}
                      onNoteChange={(value) => setPieceNote(piece.id, value)}
                      piece={piece}
                      showStatus
                    />
                  ))}
                </div>
              </details>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-slate-500"><T id="admin.noPieces" /></p>
        )}
      </fieldset>
      {feedback ? <AdminInlineFeedback feedback={feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="admin.saveRehearsal" />}
      </button>
      {rehearsal ? (
        <p className="text-sm text-slate-500">{admin("editingDate", { date: formatDateTime(rehearsal.starts_at, locale) })}</p>
      ) : null}
    </form>
  );
}

function RehearsalPieceOption({
  checked,
  noteValue,
  onCheckedChange,
  onNoteChange,
  piece,
  showStatus = false,
}: {
  checked: boolean;
  noteValue: string;
  onCheckedChange: (checked: boolean) => void;
  onNoteChange: (value: string) => void;
  piece: Piece;
  showStatus?: boolean;
}) {
  const admin = useTranslations("admin");
  const status = useTranslations("pieces.status");
  return (
    <label className="block rounded-lg border border-slate-200 bg-white p-3">
      <span className="flex items-center gap-3 font-semibold text-slate-900">
        <input
          checked={checked}
          className="h-5 w-5 shrink-0 accent-teal-700"
          name="piece_ids"
          onChange={(event) => onCheckedChange(event.target.checked)}
          type="checkbox"
          value={piece.id}
        />
        <span>
          {piece.title}
          {showStatus ? (
            <span className="ml-2 text-xs font-normal text-slate-500">
              {statusLabel(piece.status, status)}
            </span>
          ) : null}
        </span>
      </span>
      <input
        className="mt-3 min-h-11 w-full rounded-md border border-slate-200 px-3 text-sm"
        name={`note_${piece.id}`}
        onChange={(event) => onNoteChange(event.target.value)}
        placeholder={admin("preparationNote")}
        aria-label={`${admin("preparationNote")} · ${piece.title}`}
        value={noteValue}
      />
    </label>
  );
}

type ArchivePracticeSection = PracticeSection & {
  pieces?: Pick<Piece, "title" | "slug" | "status"> | null;
};

type ArchiveRehearsalPiece = {
  piece_id: string | null;
  worked_on_note?: string | null;
};

export function RehearsalArchiveNotesForm({
  privateNotes = "",
  pieces,
  practiceSections,
  rehearsal,
  rehearsalPieces = [],
  selectedActuallyRehearsedPieceIds = [],
  selectedPracticeSectionIds = [],
}: {
  pieces: Piece[];
  practiceSections: ArchivePracticeSection[];
  privateNotes?: string;
  rehearsal: Rehearsal;
  rehearsalPieces?: ArchiveRehearsalPiece[];
  selectedActuallyRehearsedPieceIds?: string[];
  selectedPracticeSectionIds?: string[];
}) {
  const { feedback, saving, runWithFeedback } = useAdminActionFeedback();
  const saveArchiveNotesMutation = useScopedEnsembleAdminAction(
    saveScopedRehearsalArchiveNotesAction,
  );
  const [selectedPieceIds, setSelectedPieceIds] = useState(
    () => new Set(selectedActuallyRehearsedPieceIds),
  );
  const [workedOnNoteValues, setWorkedOnNoteValues] = useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        rehearsalPieces
          .filter((item): item is ArchiveRehearsalPiece & { piece_id: string } =>
            Boolean(item.piece_id),
          )
          .map((item) => [item.piece_id, item.worked_on_note ?? ""]),
      ),
  );
  // Pieces ticked under "Add other pieces" still move up into the primary list (so
  // you can see them and add notes without re-opening the details block), but they
  // are appended after the in-progress pieces instead of being merged in and
  // re-sorted alphabetically. That keeps the position of pieces you've already
  // ticked stable - previously, promoting a piece resorted the whole primary list,
  // which shuffled already-ticked checkboxes to new positions and made it look like
  // their checkmarks had disappeared.
  const inProgressPieces = pieces.filter((piece) => piece.status === "in_progress");
  const promotedPieces = pieces.filter(
    (piece) => piece.status !== "in_progress" && selectedPieceIds.has(piece.id),
  );
  const otherPieces = pieces
    .filter(
      (piece) => piece.status !== "in_progress" && !selectedPieceIds.has(piece.id),
    )
    .toSorted(comparePiecesByTitle);
  const visiblePracticeSections = practiceSections.filter(
    (section) =>
      section.pieces?.status === "in_progress" ||
      selectedPracticeSectionIds.includes(section.id) ||
      Boolean(section.piece_id && selectedPieceIds.has(section.piece_id)),
  );

  function setPieceRehearsed(pieceId: string, checked: boolean) {
    setSelectedPieceIds((current) => {
      const next = new Set(current);

      if (checked) {
        next.add(pieceId);
      } else {
        next.delete(pieceId);
      }

      return next;
    });
  }

  function setWorkedOnNote(pieceId: string, value: string) {
    setWorkedOnNoteValues((current) => ({
      ...current,
      [pieceId]: value,
    }));
  }

  async function saveArchiveNotes(formData: FormData) {
    await runWithFeedback(
      saveArchiveNotesMutation,
      formData,
      "Archive notes saved.",
    );
  }

  return (
    <form action={saveArchiveNotes} className="space-y-5">
      <input type="hidden" name="id" value={rehearsal.id} />
      <PrivateRehearsalNotesField defaultValue={privateNotes} />
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="admin.summary" /></span>
        <textarea
          className={textAreaClass}
          name="archive_summary"
          rows={3}
          defaultValue={rehearsal.archive_summary ?? ""}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800">
          <T id="admin.workedOnGeneral" />
        </span>
        <textarea
          className={textAreaClass}
          name="worked_on_notes"
          rows={4}
          defaultValue={rehearsal.worked_on_notes ?? ""}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800">
          <T id="admin.correctionsFocus" />
        </span>
        <textarea
          className={textAreaClass}
          name="correction_notes"
          rows={4}
          defaultValue={rehearsal.correction_notes ?? ""}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="admin.homework" /></span>
        <textarea
          className={textAreaClass}
          name="homework_notes"
          rows={4}
          defaultValue={rehearsal.homework_notes ?? ""}
        />
      </label>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-800"><T id="admin.piecesRehearsed" /></legend>
        {pieces.length > 0 ? (
          <>
            {inProgressPieces.map((piece) => (
              <ArchivePieceOption
                checked={selectedPieceIds.has(piece.id)}
                key={piece.id}
                noteValue={workedOnNoteValues[piece.id] ?? ""}
                onCheckedChange={(checked) => setPieceRehearsed(piece.id, checked)}
                onNoteChange={(value) => setWorkedOnNote(piece.id, value)}
                piece={piece}
              />
            ))}
            {inProgressPieces.length > 0 && promotedPieces.length > 0 ? (
              <div className="flex items-center gap-3 pt-1" role="separator">
                <span className="h-px flex-1 bg-slate-200" />
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  <T id="admin.addedFromOtherPieces" />
                </span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
            ) : null}
            {promotedPieces.map((piece) => (
              <ArchivePieceOption
                checked={selectedPieceIds.has(piece.id)}
                key={piece.id}
                noteValue={workedOnNoteValues[piece.id] ?? ""}
                onCheckedChange={(checked) => setPieceRehearsed(piece.id, checked)}
                onNoteChange={(value) => setWorkedOnNote(piece.id, value)}
                piece={piece}
                showStatus
              />
            ))}
            {otherPieces.length > 0 ? (
              <details className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                  <T id="admin.addOtherPieces" /> ({otherPieces.length})
                </summary>
                <div className="mt-3 space-y-3">
                  {otherPieces.map((piece) => (
                    <ArchivePieceOption
                      checked={selectedPieceIds.has(piece.id)}
                      key={piece.id}
                      noteValue={workedOnNoteValues[piece.id] ?? ""}
                      onCheckedChange={(checked) => setPieceRehearsed(piece.id, checked)}
                      onNoteChange={(value) => setWorkedOnNote(piece.id, value)}
                      piece={piece}
                      showStatus
                    />
                  ))}
                </div>
              </details>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-slate-500"><T id="admin.noPieces" /></p>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-800"><T id="admin.practiceSections" /></legend>
        {visiblePracticeSections.length > 0 ? (
          visiblePracticeSections.map((section) => (
            <label
              className="block rounded-lg border border-slate-200 bg-white p-3"
              key={section.id}
            >
              <span className="flex items-center gap-3 font-semibold text-slate-900">
                <input
                  className="h-5 w-5 accent-teal-700"
                  defaultChecked={selectedPracticeSectionIds.includes(section.id)}
                  name="practice_section_ids"
                  type="checkbox"
                  value={section.id}
                />
                {section.title}
              </span>
              <span className="mt-1 block text-sm text-slate-500">
                {section.pieces?.title ?? <T id="admin.piece" />}
                {section.start_measure || section.end_measure
                  ? `, bars ${section.start_measure ?? "?"}-${section.end_measure ?? "?"}`
                  : ""}
              </span>
            </label>
          ))
        ) : (
          <p className="text-sm text-slate-500"><T id="admin.noPracticeSections" /></p>
        )}
      </fieldset>

      {feedback ? <AdminInlineFeedback feedback={feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="admin.saveArchiveNotes" />}
      </button>
    </form>
  );
}

function ArchivePieceOption({
  checked,
  noteValue,
  onCheckedChange,
  onNoteChange,
  piece,
  showStatus = false,
}: {
  checked: boolean;
  noteValue: string;
  onCheckedChange: (checked: boolean) => void;
  onNoteChange: (value: string) => void;
  piece: Piece;
  showStatus?: boolean;
}) {
  const admin = useTranslations("admin");
  const status = useTranslations("pieces.status");
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <label className="flex items-center gap-3 text-sm font-semibold text-slate-900">
        <input
          checked={checked}
          className="h-5 w-5 accent-teal-700"
          name="actually_rehearsed_piece_ids"
          onChange={(event) => onCheckedChange(event.target.checked)}
          type="checkbox"
          value={piece.id}
        />
        <span>
          {piece.title}
          {showStatus ? (
            <span className="ml-2 text-xs font-normal text-slate-500">
              {statusLabel(piece.status, status)}
            </span>
          ) : null}
        </span>
      </label>
      {checked ? (
        <label className="mt-3 block">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            <T id="admin.workedOnPiece" />
          </span>
          <textarea
            className={textAreaClass}
            name={`worked_on_note_${piece.id}`}
            onChange={(event) => onNoteChange(event.target.value)}
            placeholder={admin("workedOnPrompt")}
            rows={2}
            value={noteValue}
          />
        </label>
      ) : null}
    </div>
  );
}

export function RehearsalAttendanceForm({
  candidates,
  formerParticipants = [],
  rehearsal,
  voiceGroups,
}: {
  candidates: RehearsalAttendanceCandidate[];
  formerParticipants?: RehearsalFormerParticipant[];
  rehearsal: Rehearsal;
  voiceGroups: VoiceGroup[];
}) {
  const commonT = useTranslations("common");
  const adminT = useTranslations("admin");
  const { feedback, saving, runWithFeedback } = useAdminActionFeedback();
  const saveAttendanceMutation = useScopedEnsembleAdminAction(
    saveScopedRehearsalAttendanceAction,
  );
  // Former Ensemble participants keep counting. Attendance is historical
  // rehearsal data, so totals stay stable after an Ensemble association or
  // Organization membership ends. They remain anonymous and read-only here.
  const presentCount =
    candidates.filter((candidate) => candidate.attendance?.attended).length +
    formerParticipants.filter((participant) => participant.attended).length;
  const participantCount = candidates.length + formerParticipants.length;

  async function saveAttendance(formData: FormData) {
    await runWithFeedback(
      saveAttendanceMutation,
      formData,
      adminT("attendanceSaved"),
    );
  }

  return (
    <form action={saveAttendance} className="space-y-5">
      <input type="hidden" name="id" value={rehearsal.id} />
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <h2 className="text-lg font-semibold text-slate-950"><T id="admin.attendance" /></h2>
        <p className="text-sm font-semibold text-slate-600">
          {adminT("attendanceSummary", {
            present: presentCount,
            total: participantCount,
          })}
        </p>
      </div>

      {candidates.length > 0 ? (
        <div className="space-y-4">
          {[...voiceGroups, null].map((group) => {
            const groupMembers = candidates.filter(
              (candidate) =>
                candidate.voiceGroupId === group?.id ||
                (!group && !candidate.voiceGroupId),
            );

            if (groupMembers.length === 0) {
              return null;
            }

            return (
              <fieldset className="space-y-2" key={group?.id ?? "unassigned"}>
                <legend className="text-sm font-semibold text-slate-800">
                  {group?.name ?? <T id="common.unknownVoice" />}
                </legend>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                  {groupMembers.map((candidate) => (
                    <div
                      className="grid gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(180px,260px)] sm:items-center"
                      key={candidate.userId}
                    >
                      <input
                        name="attendance_candidate_ids"
                        type="hidden"
                        value={candidate.userId}
                      />
                      <label className="flex min-w-0 items-center gap-3 text-sm">
                        <input
                          className="h-4 w-4 shrink-0 accent-teal-700"
                          defaultChecked={candidate.attendance?.attended === true}
                          name="attended_user_ids"
                          type="checkbox"
                          value={candidate.userId}
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-slate-950">
                            {candidate.displayName || <T id="dashboard.unnamedMember" />}
                          </span>
                        </span>
                      </label>
                      <input
                        className="min-h-9 w-full rounded-md border border-slate-200 px-3 text-sm outline-none focus:border-slate-500"
                        name={`note_${candidate.userId}`}
                        placeholder={adminT("attendanceNotePlaceholder")}
                        defaultValue={candidate.attendance?.note ?? ""}
                      />
                    </div>
                  ))}
                </div>
              </fieldset>
            );
          })}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {adminT("attendanceNoCandidates")}
        </p>
      )}

      {/*
        Historical non-candidates, rendered anonymously and read-only outside
        every input name the save action reads. Current workspace authority and
        retained attendance evidence remain separate concerns.
      */}
      {formerParticipants.length > 0 ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-slate-800">
            {adminT("attendanceFormerMembers")}
          </legend>
          <p className="text-sm text-slate-600">
            {adminT("attendanceFormerMembersHint")}
          </p>
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50">
            {formerParticipants.map((participant) => (
              <div
                className="grid gap-2 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(180px,260px)] sm:items-center"
                key={participant.attendanceId}
              >
                <span className="min-w-0 truncate font-semibold text-slate-700">
                  {commonT("formerMember")}
                  {participant.voiceGroupLabel
                    ? ` — ${participant.voiceGroupLabel}`
                    : ""}
                </span>
                <span className="text-slate-600">
                  {participant.attended
                    ? adminT("attendancePresent")
                    : adminT("attendanceAbsent")}
                </span>
              </div>
            ))}
          </div>
        </fieldset>
      ) : null}

      {feedback ? <AdminInlineFeedback feedback={feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : adminT("saveAttendance")}
      </button>
    </form>
  );
}

export function DeleteRehearsalForm({
  className = "rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700",
  rehearsal,
}: {
  className?: string;
  rehearsal: Rehearsal;
}) {
  const locale = useLocale();
  const t = useTranslations("admin.confirm");
  const deleteRehearsalMutation = useScopedEnsembleAdminAction(
    deleteScopedRehearsalAction,
  );

  return (
    <form action={deleteRehearsalMutation}>
      <input type="hidden" name="id" value={rehearsal.id} />
      <ConfirmSubmitButton
        className={className}
        message={t("deleteRehearsal", { date: formatDateTime(rehearsal.starts_at, locale) })}
      >
        <T id="admin.deleteRehearsal" />
      </ConfirmSubmitButton>
    </form>
  );
}

export function PracticeAssignmentForm({
  assignment,
  playbackOptions,
  pieces,
  practiceSections,
  rehearsals,
  initialPieceId,
  voiceGroups,
}: {
  assignment?: PracticeAssignmentWithAudience;
  playbackOptions: PracticeTaskPlaybackOptions;
  pieces: Piece[];
  practiceSections: PracticeSection[];
  rehearsals: Rehearsal[];
  initialPieceId?: string;
  voiceGroups: VoiceGroup[];
}) {
  const locale = useLocale();
  const { feedback, saving, runWithFeedback } = useAdminActionFeedback();
  const savePracticeAssignmentMutation = useScopedEnsembleAdminAction(
    saveScopedPracticeAssignmentAction,
  );
  const taskT = useTranslations("practiceTask");
  const rehearsalTypes = useTranslations("memberHome");

  const dueAtValue = assignment?.due_at ? formatDateTimeInput(assignment.due_at) : "";
  const [selectedPieceId, setSelectedPieceId] = useState(
    assignment?.piece_id ?? initialPieceId ?? "",
  );
  const linkedSection = practiceSections.find(section => section.id === assignment?.practice_section_id);
  const [range, setRange] = useState<PracticeTaskRange>(() => linkedSection ? {
    ...emptyTaskRange,
    rangeMode: linkedSection.created_for_assignment_id === assignment?.id ? "new" : "existing",
    practiceSectionId: linkedSection.id,
    startMeasure: linkedSection.start_measure, endMeasure: linkedSection.end_measure,
    playbackTarget: linkedSection.playback_set_id ? `set:${linkedSection.playback_set_id}` : linkedSection.audio_file_id ? `audio:${linkedSection.audio_file_id}` : "",
    defaultTempoPercent: linkedSection.default_tempo_percent ?? 100,
    publishPassage: linkedSection.is_standalone !== false,
  } : { ...emptyTaskRange });

  async function saveAssignment(formData: FormData) {
    formData.set("task_range", JSON.stringify(selectedPieceId ? range : emptyTaskRange));
    if (!assignment) {
      await savePracticeAssignmentMutation(formData);
      return;
    }

    await runWithFeedback(
      savePracticeAssignmentMutation,
      formData,
      taskT("saved"),
    );
  }

  return (
    <form action={saveAssignment} onReset={event => event.preventDefault()} className="space-y-4">
      {assignment ? <input type="hidden" name="id" value={assignment.id} /> : null}
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.title" /></span>
        <input
          className={inputClass}
          name="title"
          defaultValue={assignment?.title}
          required
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="admin.practiceNotes" /></span>
        <textarea
          className={textAreaClass}
          name="description"
          rows={4}
          defaultValue={assignment?.description ?? ""}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.dueDate" /></span>
          <input
            className={inputClass}
            name="due_at"
            type="datetime-local"
            defaultValue={dueAtValue}
          />
        </label>
      </div>
      <VoiceGroupAudienceFields
        defaultScope={assignment?.audience_scope ?? "all"}
        selectedVoiceGroupIds={assignment ? audienceVoiceGroupIds(assignment) : []}
        voiceGroups={voiceGroups}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.piece" /></span>
          <select
            className={inputClass}
            name="piece_id"
            onChange={(event) => {
              setSelectedPieceId(event.target.value);
              setRange({ ...emptyTaskRange });
            }}
            value={selectedPieceId}
          >
            <option value=""><T id="admin.noSpecificPiece" /></option>
            {pieces.map((piece) => (
              <option key={piece.id} value={piece.id}>
                {piece.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.rehearsal" /></span>
          <select
            className={inputClass}
            name="rehearsal_id"
            defaultValue={assignment?.rehearsal_id ?? ""}
          >
            <option value=""><T id="admin.noSpecificRehearsal" /></option>
            {rehearsals.map((rehearsal) => (
              <option key={rehearsal.id} value={rehearsal.id}>
                {rehearsalTypeLabel(rehearsal.type, rehearsalTypes)} - {formatDateTime(rehearsal.starts_at, locale)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <PracticeTaskRangeFields value={range} onChange={setRange} pieceId={selectedPieceId}
        options={playbackOptions} passages={practiceSections} />
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-teal-700"
          name="is_active"
          type="checkbox"
          defaultChecked={assignment?.is_active ?? true}
        />
        <T id="admin.active" />
      </label>
      {feedback ? <AdminInlineFeedback feedback={feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="admin.savePracticeAssignment" />}
      </button>
    </form>
  );
}

export function DeletePracticeAssignmentForm({
  assignment,
  className = "rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700",
}: {
  assignment: PracticeAssignment;
  className?: string;
}) {
  const t = useTranslations("admin.confirm");
  const deletePracticeAssignmentMutation = useScopedEnsembleAdminAction(
    deleteScopedPracticeAssignmentAction,
  );

  return (
    <form action={deletePracticeAssignmentMutation}>
      <input type="hidden" name="id" value={assignment.id} />
      <ConfirmSubmitButton
        className={className}
        message={t("deletePracticeAssignment", { title: assignment.title })}
      >
        <T id="admin.deletePracticeAssignment" />
      </ConfirmSubmitButton>
    </form>
  );
}

export function PracticeSectionForm({
  audienceContexts,
  piece,
  section,
  audioFiles,
  musicXmlFiles,
  loopEndTrimMsByAudioFileId = {},
  measureMapsByAudioFileId = {},
}: {
  audienceContexts: PieceFileAudienceContext[];
  piece: Piece;
  section?: PracticeSectionWithAudience;
  audioFiles: PieceFileWithAudience[];
  musicXmlFiles: PieceFileWithAudience[];
  loopEndTrimMsByAudioFileId?: Record<string, number | null>;
  measureMapsByAudioFileId?: Record<string, MeasureMapEntry[]>;
}) {
  const router = useRouter();
  const organizationId = useScopedAdminOrganizationId();
  const savePracticeSectionMutation = useScopedAdminAction(
    saveScopedPracticeSectionAction,
  );
  const audience = useTranslations("voiceGroups.audience");
  const admin = useTranslations("admin");
  const upload = useUploadFeedback();
  const [saving, setSaving] = useState(false);

  async function saveSection(formData: FormData) {
    const reservations: ReservedChoirUpload[] = [];
    const file = formData.get("musicxml_file");
    const title = String(formData.get("title") ?? "").trim();

    upload.reset();
    setSaving(true);

    try {
      if (file instanceof File && file.size > 0) {
        validateFileExtension(file, musicXmlExtensions, "MusicXML file");
        const reservation = await reserveAndUploadPieceFile(
          file,
          {
            fileName: `passage-${file.name}`,
            pieceId: piece.id,
            resourceKind: "piece_file",
            declaredFileType: "musicxml",
          },
          (progress) => {
            upload.progress(file.name, progress);
          },
          organizationId,
        );
        reservations.push(reservation);
        formData.set("uploaded_musicxml_storage_path", reservation.objectName);
        formData.set(
          "uploaded_musicxml_reservation_token",
          reservation.reservationToken,
        );
        formData.set("uploaded_musicxml_resource_id", reservation.resourceId);
        formData.set("uploaded_musicxml_file_name", file.name);
        formData.set(
          "uploaded_musicxml_title",
          title ? `${title} MusicXML` : file.name,
        );
      }

      formData.delete("musicxml_file");

      upload.finalizing();
      await savePracticeSectionMutation(formData);
      completeReservedChoirUploads(reservations);
      upload.saved();
      router.refresh();
    } catch (error) {
      await cleanupReservedChoirUploads(reservations);
      upload.failed(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form action={saveSection} className="space-y-4">
      {section ? <input type="hidden" name="id" value={section.id} /> : null}
      <input type="hidden" name="piece_id" value={piece.id} />
      <input type="hidden" name="piece_slug" value={piece.slug} />
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.title" /></span>
        <input
          className={inputClass}
          name="title"
          defaultValue={section?.title}
          placeholder={admin("practiceSectionTitlePlaceholder")}
          required
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="admin.shortDescription" /></span>
        <textarea
          className={textAreaClass}
          name="description"
          rows={3}
          defaultValue={section?.description ?? ""}
        />
      </label>
      {section?.source_rehearsal_id ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          {admin("practiceSectionAudienceInherited")}
        </p>
      ) : (
        <section className="space-y-3">
          <p className="text-sm leading-6 text-slate-600">
            {admin("practiceSectionAudienceHelp")}
          </p>
          {audienceContexts.map(({ ensemble, voiceGroups }) => {
            const canonicalAudience =
              section?.ensemble_practice_section_audiences?.find(
                (item) => item.ensemble_id === ensemble.id,
              );
            const defaultScope =
              canonicalAudience?.audience_scope === "selected"
                ? "selected"
                : "all";

            return (
              <VoiceGroupAudienceFields
                defaultScope={defaultScope}
                fieldNames={{
                  audienceScope: `audience_scope_${ensemble.id}`,
                  voiceGroupIds: `voice_group_ids_${ensemble.id}`,
                }}
                key={ensemble.id}
                legend={ensemble.name}
                selectedVoiceGroupIds={
                  canonicalAudience
                    ? audienceVoiceGroupIds({
                        audience_scope: defaultScope,
                        voice_group_audience_links:
                          canonicalAudience.voice_group_audience_links ?? [],
                      })
                    : []
                }
                voiceGroups={voiceGroups}
              />
            );
          })}
        </section>
      )}
      {section?.playback_set_id ? <p className="text-sm text-slate-600"><T id="practiceTask.setPassageHelp" /></p> : null}
      <PracticeSectionMapFields
        audioFiles={audioFiles}
        loopEndTrimMsByAudioFileId={loopEndTrimMsByAudioFileId}
        measureMapsByAudioFileId={measureMapsByAudioFileId}
        section={section}
      />
      <section className="space-y-4 rounded-lg border border-slate-200 p-4">
        <div>
          <h3 className="font-semibold text-slate-950"><T id="admin.musicXmlExercise" /></h3>
          <p className="mt-1 text-sm text-slate-600">
            <T id="admin.notationHelp" />
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-semibold text-slate-800"><T id="admin.existingMusicXmlFile" /></span>
            <select
              className={inputClass}
              name="musicxml_file_id"
              defaultValue={section?.musicxml_file_id ?? ""}
            >
              <option value=""><T id="admin.noMusicXmlExercise" /></option>
              {musicXmlFiles.map((file) => (
                <option key={file.id} value={file.id}>
                  {file.title} - {voiceAudienceLabel(file, audience("all"))}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800"><T id="admin.mode" /></span>
            <select
              className={inputClass}
              name="musicxml_renderer"
              defaultValue={section?.musicxml_renderer ?? "osmd"}
            >
              <option value="osmd"><T id="admin.renderers.renderNotation" /></option>
              <option value="alphatab"><T id="admin.renderers.renderPlayback" /></option>
            </select>
          </label>
        </div>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">
            <T id="admin.uploadPassageMusicXml" />
          </span>
          <input
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
            name="musicxml_file"
            type="file"
            accept=".musicxml,.mxl,.xml,text/xml,application/xml,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml"
          />
          <span className="mt-2 block text-sm text-slate-500">
            <T id="admin.replaceFile" />
          </span>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">
            <T id="admin.xmlTempo" />
          </span>
          <input
            className={inputClass}
            name="musicxml_default_tempo_bpm"
            type="number"
            min={20}
            max={400}
            defaultValue={section?.musicxml_default_tempo_bpm ?? 100}
          />
        </label>
      </section>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="admin.tempoPercent" /></span>
        <input
          className={inputClass}
          name="default_tempo_percent"
          type="number"
          min={25}
          max={200}
          defaultValue={section?.default_tempo_percent ?? 100}
        />
      </label>
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-teal-700"
          name="is_active"
          type="checkbox"
          defaultChecked={section?.is_active ?? true}
        />
        <T id="admin.active" />
      </label>
      {upload.feedback ? <AdminInlineFeedback feedback={upload.feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="admin.savePassage" />}
      </button>
    </form>
  );
}

export function AdminPracticeSectionList({
  audienceContexts,
  piece,
  sections,
  audioFiles,
  musicXmlFiles,
  loopEndTrimMsByAudioFileId = {},
  measureMapsByAudioFileId = {},
}: {
  audienceContexts: PieceFileAudienceContext[];
  piece: Piece;
  sections: PracticeSectionWithAudience[];
  audioFiles: PieceFileWithAudience[];
  musicXmlFiles: PieceFileWithAudience[];
  loopEndTrimMsByAudioFileId?: Record<string, number | null>;
  measureMapsByAudioFileId?: Record<string, MeasureMapEntry[]>;
}) {
  const admin = useTranslations("admin");
  const t = useTranslations("admin.confirm");
  const deletePracticeSectionMutation = useScopedAdminAction(
    deleteScopedPracticeSectionAction,
  );

  if (sections.length === 0) {
    return <p className="text-sm text-slate-600"><T id="admin.noDifficultPassages" /></p>;
  }

  const audioTitleById = new Map(audioFiles.map((file) => [file.id, file.title]));
  const musicXmlTitleById = new Map(musicXmlFiles.map((file) => [file.id, file.title]));

  return (
    <div className="space-y-4">
      {sections.map((section) => (
        <section
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-4"
          key={section.id}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold text-slate-950">{section.title}</h3>
              <p className="mt-1 text-sm text-slate-600">
                {section.is_active ? <T id="common.active" /> : <T id="admin.inactive" />}
              </p>
              {section.start_measure || section.end_measure ? (
                <p className="mt-1 text-sm text-slate-500">
                  {admin("bars")} {section.start_measure ?? "?"}-{section.end_measure ?? "?"}
                </p>
              ) : null}
              {section.audio_file_id ? (
                <p className="mt-1 text-sm text-slate-500">
                  <T id="admin.recordings.types.audio" /> · {audioTitleById.get(section.audio_file_id) ?? admin("selectedAudio")}
                </p>
              ) : null}
              {section.musicxml_file_id ? (
                <p className="mt-1 text-sm text-slate-500">
                  MusicXML ·{" "}
                  {musicXmlTitleById.get(section.musicxml_file_id) ?? admin("selectedXml")} (
                  {section.musicxml_renderer === "alphatab"
                    ? admin("renderPlay")
                    : admin("render")}
                  )
                </p>
              ) : null}
            </div>
            <form action={deletePracticeSectionMutation}>
              <input type="hidden" name="id" value={section.id} />
              <ConfirmSubmitButton
                className="rounded-md border border-red-200 px-3 py-2 text-sm font-semibold text-red-700"
                message={t("deleteDifficultPassage", { title: section.title })}
              >
                <T id="buttons.delete" />
              </ConfirmSubmitButton>
            </form>
          </div>
          <PracticeSectionForm
            audienceContexts={audienceContexts}
            piece={piece}
            section={section}
            audioFiles={audioFiles}
            musicXmlFiles={musicXmlFiles}
            loopEndTrimMsByAudioFileId={loopEndTrimMsByAudioFileId}
            measureMapsByAudioFileId={measureMapsByAudioFileId}
          />
        </section>
      ))}
    </div>
  );
}
