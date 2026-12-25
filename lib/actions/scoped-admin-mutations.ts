"use server";

import {
  createPieceAction,
  deleteLearningResourceAction,
  deletePieceAction,
  deletePieceFileAction,
  deletePieceReferenceRecordingAction,
  deletePracticeAssignmentAction,
  deletePracticeSectionAction,
  reanalyzeMusicXmlPieceFileAction,
  deleteRehearsalAction,
  reorderLearningResourcesAction,
  reorderPieceFilesAction,
  reorderPieceReferenceRecordingsAction,
  replacePiecePlaybackAction,
  saveLearningResourceAction,
  saveMusicXmlPartMappingsAction,
  savePieceFileAudienceAction,
  savePieceReferenceRecordingAction,
  savePracticeAssignmentAction,
  savePracticeSectionAction,
  saveRehearsalAction,
  saveRehearsalArchiveNotesAction,
  saveRehearsalAttendanceAction,
  updateLearningResourceVisibilityAction,
  updatePieceAction,
  updatePieceFileMusicXmlUsageAction,
  updatePieceStatusAction,
  updatePracticeAssignmentStatusAction,
  updateRehearsalStatusAction,
  uploadPieceFileAction,
} from "@/lib/actions/admin";
import {
  deleteCalendarEventAction,
  deleteProjectAction,
  deleteRecordingAction,
  saveCalendarEventAction,
  saveProjectAction,
  saveRecordingAction,
  updateProjectPublicationAction,
} from "@/lib/actions/events";
import {
  createBatchCalendarEventsAction,
  createRehearsalBatchAction,
  previewBatchCalendarEventsAction,
  previewRehearsalBatchAction,
} from "@/lib/actions/calendar-batch";
import {
  deleteCalendarRetentionItemsAction,
  runCalendarRetentionCleanupAction,
  saveCalendarRetentionPolicyAction,
} from "@/lib/actions/calendar-retention";
import {
  beginStorageUploadCleanupAction,
  reserveConcertRecordingStorageUploadAction,
  reserveLearningResourceStorageUploadAction,
  releaseStorageUploadAction,
  reservePieceStorageUploadAction,
  reserveStorageUploadAction,
  type ConcertRecordingStorageUploadInput,
  type LearningResourceStorageUploadInput,
  type PieceStorageUploadInput,
  type StorageResourceKind,
} from "@/lib/actions/storage-lifecycle";
import {
  runCanonicalAdminMutation,
  runCanonicalEnsembleAdminMutation,
} from "@/lib/actions/admin-mutation-context";
import {
  importBulkPlaybackSetAction,
  type BulkPlaybackImportInput,
} from "@/lib/actions/bulk-playback-import";
import {
  assertApprovedMutationFields,
  mutationFields,
  mutationFieldsWithPatterns,
  type AdminMutationFieldPolicy,
} from "@/lib/actions/admin-mutation-input";

type StorageIdentity = Readonly<{
  bucket: "choir-files" | "concert-recordings";
  objectName: string;
}>;

function scopedFormMutation<Result>(
  operation: (formData: FormData) => Promise<Result>,
  fieldPolicy: AdminMutationFieldPolicy,
) {
  return async (organizationId: string, formData: FormData) => {
    assertApprovedMutationFields(formData, fieldPolicy);
    return runCanonicalAdminMutation(organizationId, () => operation(formData));
  };
}

function scopedEnsembleFormMutation<Result>(
  operation: (formData: FormData) => Promise<Result>,
  fieldPolicy: AdminMutationFieldPolicy,
) {
  return async (
    organizationId: string,
    ensembleId: string,
    formData: FormData,
  ) => {
    assertApprovedMutationFields(formData, fieldPolicy);
    return runCanonicalEnsembleAdminMutation(
      organizationId,
      ensembleId,
      () => operation(formData),
    );
  };
}

const idOnly = mutationFields("id");
const idStatus = mutationFields("id", "status");
const audienceFields = ["audience_scope", "voice_group_ids"];
const uploadFields = ["file", "uploaded_storage_path", "uploaded_reservation_token"];
const uuidSuffix = "[0-9a-fA-F-]{36}";

const pieceFields = mutationFields("id", "title", "slug", "composer", "arranger", "category", "status", "practice_note", "is_visible", "project_ids", "ensemble_ids");
export const createScopedPieceAction = scopedFormMutation(createPieceAction, pieceFields);
export const updateScopedPieceAction = scopedFormMutation(updatePieceAction, pieceFields);
export const updateScopedPieceStatusAction = scopedFormMutation(updatePieceStatusAction, idStatus);
export const deleteScopedPieceAction = scopedFormMutation(deletePieceAction, idOnly);
export const uploadScopedPieceFileAction = scopedFormMutation(uploadPieceFileAction, mutationFieldsWithPatterns(["piece_id", "piece_slug", "file_type", "title", "measure_map_id", "uploaded_file_name", "uploaded_resource_id", "is_sheet_music", "is_musicxml_playback", "is_musicxml_score_following", "musicxml_default_tempo_bpm", "musicxml_min_tempo_bpm", "musicxml_max_tempo_bpm", ...uploadFields], new RegExp(`^(?:audience_scope|voice_group_ids)_${uuidSuffix}$`, "u")));
export const saveScopedPieceFileAudienceAction = scopedFormMutation(savePieceFileAudienceAction, mutationFields("ensemble_id", "piece_id", "piece_file_id", ...audienceFields));
export const updateScopedPieceFileMusicXmlUsageAction = scopedFormMutation(updatePieceFileMusicXmlUsageAction, mutationFields("id", "is_sheet_music", "is_musicxml_playback", "is_musicxml_score_following", "musicxml_default_tempo_bpm", "musicxml_min_tempo_bpm", "musicxml_max_tempo_bpm"));
export const reanalyzeScopedMusicXmlPieceFileAction = scopedFormMutation(reanalyzeMusicXmlPieceFileAction, mutationFields("id"));
export const saveScopedMusicXmlPartMappingsAction = scopedFormMutation(saveMusicXmlPartMappingsAction, mutationFields("id", "source_revision", "mappings"));
export const replaceScopedPiecePlaybackAction = scopedFormMutation(replacePiecePlaybackAction, mutationFields("id", "piece_id", "uploaded_resource_id", "uploaded_file_name", ...uploadFields));
export const deleteScopedPieceFileAction = scopedFormMutation(deletePieceFileAction, idOnly);
export const saveScopedPieceReferenceRecordingAction = scopedFormMutation(savePieceReferenceRecordingAction, mutationFields("id", "piece_id", "piece_slug", "title", "recording_type", "description", "external_url", "is_published", "uploaded_resource_id", ...uploadFields));
export const deleteScopedPieceReferenceRecordingAction = scopedFormMutation(deletePieceReferenceRecordingAction, idOnly);
export const saveScopedLearningResourceAction = scopedFormMutation(saveLearningResourceAction, mutationFields("id", "title", "slug", "category", "resource_type", "description", "external_url", "file", "musicxml_file", "audio_file", "musicxml_renderer", "default_tempo_bpm", "default_warmup_direction", "min_transpose_semitones", "default_transpose_semitones", "max_transpose_semitones", "allow_transposition", "allow_looping", "difficulty", "estimated_minutes", "is_first_step", "is_visible", "uploaded_resource_id", "uploaded_file_path", "uploaded_file_reservation_token", "uploaded_musicxml_file_path", "uploaded_musicxml_reservation_token", "uploaded_audio_file_path", "uploaded_audio_reservation_token"));
export const updateScopedLearningResourceVisibilityAction = scopedFormMutation(updateLearningResourceVisibilityAction, mutationFields("id", "visibility"));
export const deleteScopedLearningResourceAction = scopedFormMutation(deleteLearningResourceAction, idOnly);
export const saveScopedPracticeAssignmentAction = scopedEnsembleFormMutation(savePracticeAssignmentAction, mutationFields("id", "title", "description", "due_at", "piece_id", "practice_section_id", "task_range", "rehearsal_id", "is_active", ...audienceFields));
export const updateScopedPracticeAssignmentStatusAction = scopedEnsembleFormMutation(updatePracticeAssignmentStatusAction, idStatus);
export const deleteScopedPracticeAssignmentAction = scopedEnsembleFormMutation(deletePracticeAssignmentAction, idOnly);
export const saveScopedPracticeSectionAction = scopedFormMutation(savePracticeSectionAction, mutationFieldsWithPatterns(["id", "piece_id", "piece_slug", "title", "description", "start_measure", "end_measure", "musicxml_file_id", "musicxml_file", "musicxml_renderer", "musicxml_default_tempo_bpm", "uploaded_musicxml_storage_path", "uploaded_musicxml_file_name", "uploaded_musicxml_title", "uploaded_musicxml_reservation_token", "uploaded_musicxml_resource_id", "audio_file_id", "audio_start_seconds", "audio_end_seconds", "default_tempo_percent", "is_active"], new RegExp(`^(?:audience_scope|voice_group_ids)_${uuidSuffix}$`, "u")));
export const deleteScopedPracticeSectionAction = scopedFormMutation(deletePracticeSectionAction, idOnly);
export const saveScopedRehearsalAction = scopedEnsembleFormMutation(saveRehearsalAction, mutationFieldsWithPatterns(["id", "starts_at", "ends_at", "type", "location", "planned_notes", "is_cancelled", "piece_ids", ...audienceFields], new RegExp(`^note_${uuidSuffix}$`, "u")));
export const updateScopedRehearsalStatusAction = scopedEnsembleFormMutation(updateRehearsalStatusAction, idStatus);
export const saveScopedRehearsalArchiveNotesAction = scopedEnsembleFormMutation(saveRehearsalArchiveNotesAction, mutationFieldsWithPatterns(["id", "archive_summary", "worked_on_notes", "correction_notes", "homework_notes", "private_notes", "practice_section_ids", "actually_rehearsed_piece_ids"], new RegExp(`^worked_on_note_${uuidSuffix}$`, "u")));
export const saveScopedRehearsalAttendanceAction = scopedEnsembleFormMutation(saveRehearsalAttendanceAction, mutationFieldsWithPatterns(["id", "attendance_candidate_ids", "attended_user_ids"], new RegExp(`^note_${uuidSuffix}$`, "u")));
export const deleteScopedRehearsalAction = scopedEnsembleFormMutation(deleteRehearsalAction, idOnly);
export const saveScopedCalendarEventAction = scopedFormMutation(saveCalendarEventAction, mutationFields("id", "title", "event_type", "starts_at", "ends_at", "visibility", "description", "location", "is_cancelled"));
export const deleteScopedCalendarEventAction = scopedFormMutation(deleteCalendarEventAction, idOnly);
export const saveScopedProjectAction = scopedFormMutation(saveProjectAction, mutationFields("id", "title", "slug", "description", "starts_at", "location", "piece_ids", "concert_program", "ensemble_ids", "is_published"));
export const updateScopedProjectPublicationAction = scopedFormMutation(updateProjectPublicationAction, mutationFields("id", "publication"));
export const deleteScopedProjectAction = scopedFormMutation(deleteProjectAction, idOnly);
export const saveScopedRecordingAction = scopedFormMutation(saveRecordingAction, mutationFields("id", "title", "recording_type", "recording_date", "description", "external_url", "project_id", "piece_id", "is_published", "uploaded_resource_id", ...uploadFields));
export const deleteScopedRecordingAction = scopedFormMutation(deleteRecordingAction, idOnly);
const batchFields = mutationFields("event_kind", "title", "rehearsal_type", "calendar_event_type", "visibility", "start_date", "weekday", "limit_mode", "end_date", "occurrence_count", "start_time", "end_time", "location", "description", "skip_dates", ...audienceFields);
export const previewScopedBatchCalendarEventsAction = scopedFormMutation(previewBatchCalendarEventsAction, batchFields);
export const createScopedBatchCalendarEventsAction = scopedFormMutation(createBatchCalendarEventsAction, batchFields);
export const previewScopedRehearsalBatchAction = scopedEnsembleFormMutation(previewRehearsalBatchAction, batchFields);
export const createScopedRehearsalBatchAction = scopedEnsembleFormMutation(createRehearsalBatchAction, batchFields);
export const saveScopedCalendarRetentionPolicyAction = scopedFormMutation(saveCalendarRetentionPolicyAction, mutationFields("archive_before", "member_hide_before", "admin_delete_before"));
export const runScopedCalendarRetentionCleanupAction = scopedFormMutation(runCalendarRetentionCleanupAction, mutationFields("confirm_cleanup"));
export const deleteScopedCalendarRetentionItemsAction = scopedFormMutation(deleteCalendarRetentionItemsAction, mutationFields("confirm_delete"));

export async function reorderScopedLearningResourcesAction(
  organizationId: string,
  category: string,
  orderedIds: string[],
) {
  return runCanonicalAdminMutation(organizationId, () =>
    reorderLearningResourcesAction(category, orderedIds));
}

export async function reorderScopedPieceFilesAction(
  organizationId: string,
  pieceId: string,
  fileType: string,
  orderedIds: string[],
) {
  return runCanonicalAdminMutation(organizationId, () =>
    reorderPieceFilesAction(pieceId, fileType, orderedIds));
}

export async function reorderScopedPieceReferenceRecordingsAction(
  organizationId: string,
  pieceId: string,
  pieceSlug: string,
  orderedIds: string[],
) {
  return runCanonicalAdminMutation(organizationId, () =>
    reorderPieceReferenceRecordingsAction(pieceId, pieceSlug, orderedIds));
}

export async function importScopedBulkPlaybackSetAction(
  organizationId: string,
  input: BulkPlaybackImportInput,
) {
  return runCanonicalAdminMutation(organizationId, () =>
    importBulkPlaybackSetAction(input));
}

export async function reserveScopedStorageUploadAction(
  organizationId: string,
  input: StorageIdentity & Readonly<{ resourceKind: StorageResourceKind }>,
) {
  return runCanonicalAdminMutation(organizationId, () => reserveStorageUploadAction(input));
}

export async function reserveScopedPieceStorageUploadAction(
  organizationId: string,
  input: PieceStorageUploadInput,
) {
  return runCanonicalAdminMutation(organizationId, () =>
    reservePieceStorageUploadAction(input));
}

export async function reserveScopedLearningResourceStorageUploadAction(
  organizationId: string,
  input: LearningResourceStorageUploadInput,
) {
  return runCanonicalAdminMutation(organizationId, () =>
    reserveLearningResourceStorageUploadAction(input));
}

export async function reserveScopedConcertRecordingStorageUploadAction(
  organizationId: string,
  input: ConcertRecordingStorageUploadInput,
) {
  return runCanonicalAdminMutation(organizationId, () =>
    reserveConcertRecordingStorageUploadAction(input));
}

export async function releaseScopedStorageUploadAction(
  organizationId: string,
  input: StorageIdentity & Readonly<{ reservationToken: string }>,
) {
  return runCanonicalAdminMutation(organizationId, () => releaseStorageUploadAction(input));
}

export async function beginScopedStorageUploadCleanupAction(
  organizationId: string,
  input: StorageIdentity & Readonly<{ reservationToken: string }>,
) {
  return runCanonicalAdminMutation(organizationId, () => beginStorageUploadCleanupAction(input));
}
