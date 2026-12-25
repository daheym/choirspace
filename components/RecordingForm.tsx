"use client";

import { concertAudienceNames, type ConcertAudience } from "@/lib/concerts/audience";
import { T } from "@/components/T";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { adminFeedbackUrl } from "@/lib/admin-feedback";
import {
  beginScopedStorageUploadCleanupAction,
  releaseScopedStorageUploadAction,
  reserveScopedConcertRecordingStorageUploadAction,
  saveScopedRecordingAction,
} from "@/lib/actions/scoped-admin-mutations";
import {
  useScopedAdminAction,
  useScopedAdminOrganizationId,
} from "@/components/admin/ScopedAdminMutationProvider";
import { assertClientMutationAllowedAction } from "@/lib/actions/write-freeze";
import { RECORDINGS_BUCKET } from "@/lib/supabase/config";
import {
  clearManagedResumeRecordsForTarget,
  removeUploadedPaths,
  uploadToSupabaseBucket,
} from "@/lib/supabase/resumable-upload";
import type { Piece, Project, Recording } from "@/types/database";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base outline-none focus:border-[var(--workspace-focus)]";
const textAreaClass =
  "mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-slate-500";
const maxRecordingBytes = 100 * 1024 * 1024;
const recordingExtensionsByType: Record<string, readonly string[]> = {
  audio: [".mp3", ".wav", ".m4a", ".aac", ".ogg"],
  video: [".mp4", ".webm"],
};

export function RecordingForm({
  initialProjectId,
  pieces,
  projects,
  recording,
}: {
  initialProjectId?: string;
  pieces: Piece[];
  projects: (Project & ConcertAudience)[];
  recording?: Recording;
}) {
  const t = useTranslations("admin.recordings");
  const [concertId, setConcertId] = useState(recording?.project_id ?? initialProjectId ?? "");
  const [linkedPiece, setLinkedPiece] = useState(recording?.piece_id ?? "");
  const concert = projects.find(project => project.id === concertId);
  const names = concertAudienceNames(concert);
  const canPublishToMembers = names && concert?.is_published &&
    (!linkedPiece || pieces.some(piece => piece.id === linkedPiece && piece.is_visible));
  const buttons = useTranslations("buttons");
  const router = useRouter();
  const organizationId = useScopedAdminOrganizationId();
  const saveRecordingMutation = useScopedAdminAction(
    saveScopedRecordingAction,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  async function saveRecording(formData: FormData) {
    setErrorMessage(null);
    setProgress(null);
    setSaving(true);

    const recordingType = String(formData.get("recording_type") ?? "audio");
    const file = formData.get("file");
    let reservation: {
      objectName: string;
      reservationToken: string;
      resourceId: string;
      organizationId: string;
    } | null = null;

    try {
      if (recordingType !== "external_link" && file instanceof File && file.size > 0) {
        if (file.size > maxRecordingBytes) {
          throw new Error(t("errors.uploadTooLarge"));
        }

        validateRecordingExtension(file, recordingType, t);
        const projectId = String(formData.get("project_id") ?? "").trim();
        const prepared = await reserveScopedConcertRecordingStorageUploadAction(
          organizationId,
          {
            fileName: file.name,
            projectId,
            reservedSizeBytes: file.size,
            resourceId: recording?.id,
          },
        );
        reservation = { ...prepared, organizationId };
        await uploadToSupabaseBucket({
          bucket: RECORDINGS_BUCKET,
          file,
          reservationToken: prepared.reservationToken,
          resourceKind: "concert_recording",
          storagePath: prepared.objectName,
          onProgress: setProgress,
        });
        formData.set("uploaded_storage_path", prepared.objectName);
        formData.set("uploaded_reservation_token", prepared.reservationToken);
        formData.set("uploaded_resource_id", prepared.resourceId);
      }

      formData.delete("file");
      if (reservation) setProgress(100);
      const result = await saveRecordingMutation(formData);

      router.push(adminFeedbackUrl(
        buildOrganizationScopedPath(organizationId, [
          "admin",
          "recordings",
          result.id,
        ]),
        "recording_saved",
      ));
      router.refresh();
    } catch (error) {
      if (reservation) {
        await cleanupReservedUpload(reservation);
      }

      setProgress(null);
      setErrorMessage(
        error instanceof Error ? error.message : t("errors.saveFailed"),
      );
      setSaving(false);
    }
  }

  return (
    <form action={saveRecording} className="space-y-4">
      {recording ? <input type="hidden" name="id" value={recording.id} /> : null}
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.title" /></span>
        <input className={inputClass} name="title" defaultValue={recording?.title} required />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.type" /></span>
          <select
            className={inputClass}
            name="recording_type"
            defaultValue={recording?.recording_type ?? "audio"}
          >
            <option value="audio">{t("types.audio")}</option>
            <option value="video">{t("types.video")}</option>
            <option value="external_link">{t("types.externalLink")}</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("recordingDate")}</span>
          <input
            className={inputClass}
            name="recording_date"
            type="date"
            defaultValue={recording?.recording_date ?? ""}
          />
        </label>
      </div>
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
        <span className="text-sm font-semibold text-slate-800">{t("audioOrVideoFile")}</span>
        <input
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
          name="file"
          type="file"
          accept="audio/*,video/mp4,video/webm"
        />
        {recording?.storage_path ? (
          <span className="mt-2 block text-sm text-slate-500">
            {t("privateFileAttached")}
          </span>
        ) : null}
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800">{t("externalLink")}</span>
        <input
          className={inputClass}
          name="external_url"
          type="url"
          placeholder="https://..."
          defaultValue={recording?.external_url ?? ""}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("concert")}</span>
          <select
            className={inputClass}
            name="project_id"
            value={concertId}
            onChange={event => setConcertId(event.target.value)}
            required
          >
            <option value="">{t("noConcert")}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.piece" /></span>
          <select className={inputClass} name="piece_id" value={linkedPiece} onChange={event => setLinkedPiece(event.target.value)}>
            <option value=""><T id="admin.noSpecificPiece" /></option>
            {pieces.map((piece) => (
              <option key={piece.id} value={piece.id}>
                {piece.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-teal-700"
          name="is_published"
          type="checkbox"
          defaultChecked={recording?.is_published ?? false}
        />
        {t("publishedForMembers")}
      </label>
      <p className="break-words text-sm text-slate-600" aria-live="polite">
        {canPublishToMembers ? t("audience", { names }) : t("restricted")}
      </p>
      {progress === 100 ? <p role="status">{t("finalizing")}</p> : progress !== null ? (
        <div className="space-y-2">
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-teal-700" style={{ width: `${progress}%` }} />
          </div>
          <p role="status" className="text-sm text-slate-600">{t("uploading", { progress })}</p>
        </div>
      ) : null}
      {errorMessage ? (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</p>
      ) : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? buttons("saving") : t("saveRecording")}
      </button>
    </form>
  );
}

function validateRecordingExtension(
  file: File,
  recordingType: string,
  t: ReturnType<typeof useTranslations>,
) {
  const allowedExtensions = recordingExtensionsByType[recordingType];

  if (!allowedExtensions) {
    throw new Error(t("errors.invalidType"));
  }

  const extension = fileExtension(file);

  if (!allowedExtensions.includes(extension)) {
    throw new Error(
      t("errors.invalidExtension", { extensions: allowedExtensions.join(", ") }),
    );
  }
}

function fileExtension(file: File) {
  const fileName = file.name.toLowerCase();
  const dotIndex = fileName.lastIndexOf(".");

  return dotIndex >= 0 ? fileName.slice(dotIndex) : "";
}

async function cleanupReservedUpload(reservation: {
  objectName: string;
  reservationToken: string;
  resourceId: string;
  organizationId: string;
}) {
  await assertClientMutationAllowedAction();
  try {
    await beginScopedStorageUploadCleanupAction(reservation.organizationId, {
      bucket: RECORDINGS_BUCKET,
      objectName: reservation.objectName,
      reservationToken: reservation.reservationToken,
    });
    await removeUploadedPaths(RECORDINGS_BUCKET, [reservation.objectName]);
    await releaseScopedStorageUploadAction(reservation.organizationId, {
      bucket: RECORDINGS_BUCKET,
      objectName: reservation.objectName,
      reservationToken: reservation.reservationToken,
    });
  } catch {
    // The exact reservation remains retryable and expires fail-closed.
  } finally {
    await clearManagedResumeRecordsForTarget({
      bucket: RECORDINGS_BUCKET,
      objectName: reservation.objectName,
      resourceKind: "concert_recording",
    });
  }
}
