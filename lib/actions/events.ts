"use server";

import { revalidatePath as nextRevalidatePath } from "next/cache";
import { redirect as nextRedirect } from "next/navigation";
import { adminFeedbackUrl } from "@/lib/admin-feedback";
import {
  requireAdminMutationContext as requireAdmin,
  resolveAdminMutationPath,
} from "@/lib/actions/admin-mutation-context";
import {
  applyCalendarBreakMarker,
  calendarEventFormTypeOptions,
  stripCalendarBreakMarker,
  type CalendarEventFormType,
} from "@/lib/calendar";
import { localDateTimeToIso, slugify } from "@/lib/format";
import { RECORDINGS_BUCKET } from "@/lib/supabase/config";
import { classifyPrivateStorageKey } from "@/lib/supabase/private-storage-key";
import type { CalendarEventType, CalendarEventVisibility } from "@/types/database";
import {
  concertProgramRpcItems,
  parseConcertProgramFormValue,
} from "@/lib/concerts/program";

const revalidatePath: typeof nextRevalidatePath = (path, type) =>
  nextRevalidatePath(resolveAdminMutationPath(path), type);
const redirect: typeof nextRedirect = (path, type) =>
  nextRedirect(resolveAdminMutationPath(path), type);

const allowedRecordingTypes = new Set(["audio", "video", "external_link"]);
const allowedCalendarEventFormTypes = new Set<CalendarEventFormType>(
  calendarEventFormTypeOptions.map((option) => option.value),
);
const allowedCalendarEventVisibility = new Set<CalendarEventVisibility>([
  "members",
  "admins",
]);
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function nullableText(formData: FormData, name: string) {
  const value = String(formData.get(name) ?? "").trim();
  return value || null;
}

function optionalUuid(formData: FormData, name: string) {
  return nullableText(formData, name);
}

function requiredReservationToken(formData: FormData) {
  const token = nullableText(formData, "uploaded_reservation_token");
  if (!token) {
    throw new Error("The Storage reservation token is missing.");
  }
  return token;
}

type EventSupabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];

type RecordingUpload = Readonly<{
  objectName: string;
  reservationToken: string;
  resourceId: string;
}>;

function uploadedRecordingStorage(
  formData: FormData,
  organizationId: string,
): RecordingUpload | null {
  const objectName = nullableText(formData, "uploaded_storage_path");
  if (!objectName) return null;

  const resourceId = nullableText(formData, "uploaded_resource_id");
  const classified = classifyPrivateStorageKey(
    RECORDINGS_BUCKET,
    objectName,
    "concert_recording",
  );
  if (
    !resourceId
    || !uuidPattern.test(resourceId)
    || classified.namespace !== "managed"
    || classified.organizationId !== organizationId
    || classified.resourceId !== resourceId
  ) {
    throw new Error("The uploaded recording path is invalid.");
  }

  return {
    objectName,
    reservationToken: requiredReservationToken(formData),
    resourceId,
  };
}

async function finalizeRecordingUpload(
  supabase: EventSupabase,
  objectName: string,
  reservationToken: string,
  resourceId: string,
) {
  const { error } = await supabase.rpc("finalize_storage_object_upload", {
    target_bucket_id: RECORDINGS_BUCKET,
    target_object_name: objectName,
    target_resource_kind: "concert_recording",
    target_resource_id: resourceId,
    target_reservation_token: reservationToken,
  });
  if (error) {
    throw new Error(`The recording upload could not be prepared or finalized: ${error.message}`);
  }
}

async function removeAndCloseRecordingBinding(
  supabase: EventSupabase,
  objectName: string,
  reservationToken?: string,
) {
  let cleanupIdentity: {
    cleanupToken: string;
    cleanupGeneration: number;
  } | null = null;

  if (reservationToken) {
    const { error: cleanupError } = await supabase.rpc(
      "begin_storage_object_upload_cleanup",
      {
        target_bucket_id: RECORDINGS_BUCKET,
        target_object_name: objectName,
        target_reservation_token: reservationToken,
      },
    );
    if (cleanupError) {
      throw new Error(`The recording upload is not safe to clean up: ${cleanupError.message}`);
    }
  } else {
    const { data, error: cleanupError } = await supabase.rpc(
      "begin_storage_object_cleanup",
      {
        target_bucket_id: RECORDINGS_BUCKET,
        target_object_name: objectName,
      },
    );
    if (cleanupError || !isCleanupIdentity(data)) {
      throw new Error(
        `The recording object is not ready for exact cleanup: ${cleanupError?.message ?? "invalid cleanup identity"}`,
      );
    }
    cleanupIdentity = data;
  }

  const { error: removeError } = await supabase.storage
    .from(RECORDINGS_BUCKET)
    .remove([objectName]);
  if (removeError) {
    throw new Error(`The recording object could not be removed: ${removeError.message}`);
  }

  if (reservationToken) {
    const { error: releaseError } = await supabase.rpc(
      "release_storage_object_upload",
      {
        target_bucket_id: RECORDINGS_BUCKET,
        target_object_name: objectName,
        target_reservation_token: reservationToken,
      },
    );
    if (releaseError) {
      throw new Error(`The recording upload binding could not be released: ${releaseError.message}`);
    }
    return;
  }

  if (!cleanupIdentity) {
    throw new Error("The recording cleanup identity is missing.");
  }
  const { error: retireError } = await supabase.rpc(
    "retire_storage_object_binding",
    {
      target_bucket_id: RECORDINGS_BUCKET,
      target_object_name: objectName,
      target_cleanup_token: cleanupIdentity.cleanupToken,
      target_cleanup_generation: cleanupIdentity.cleanupGeneration,
    },
  );
  if (retireError) {
    throw new Error(`The recording binding could not be closed: ${retireError.message}`);
  }
}

function isCleanupIdentity(value: unknown): value is {
  cleanupToken: string;
  cleanupGeneration: number;
} {
  return Boolean(
    value
    && typeof value === "object"
    && "cleanupToken" in value
    && typeof value.cleanupToken === "string"
    && "cleanupGeneration" in value
    && typeof value.cleanupGeneration === "number",
  );
}

function revalidateEvents() {
  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("/concerts");
  revalidatePath("/concerts/archive");
  revalidatePath("/projects");
  revalidatePath("admin:");
  revalidatePath("admin:/projects");
  revalidatePath("admin:/recordings");
}

function revalidateCalendarEvents(id?: string) {
  revalidatePath("/calendar");
  revalidatePath("admin:");
  revalidatePath("admin:/calendar");
  revalidatePath("admin:/calendar-events");

  if (id) {
    revalidatePath(`admin:/calendar/${id}`);
    revalidatePath(`admin:/calendar-events/${id}`);
  }
}

export async function saveProjectAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const slug = slugify(String(formData.get("slug") || title));
  const startsAt = String(formData.get("starts_at") ?? "").trim();
  const program = parseConcertProgramFormValue(formData.get("concert_program"));
  const pieceIds = Array.from(new Set(
    program.flatMap((item) => item.pieceId ? [item.pieceId] : []),
  ));
  const ensembleIds = Array.from(
    new Set(formData.getAll("ensemble_ids").map(String).filter(Boolean)),
  );

  if (!title || !slug || !startsAt) {
    throw new Error("Title and date are required.");
  }

  if (ensembleIds.length === 0) {
    throw new Error("Choose at least one active ensemble for this concert.");
  }

  const { data: ensembles, error: ensemblesError } = await supabase
    .from("ensembles")
    .select("id")
    .eq("status", "active")
    .in("id", ensembleIds);
  if (ensemblesError || ensembles?.length !== ensembleIds.length) {
    throw new Error("A selected ensemble is not active in this organization.");
  }

  if (id) {
    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (projectError || !project) {
      throw new Error("Concert was not found.");
    }
  }

  if (pieceIds.length > 0) {
    const { data: pieces, error: piecesError } = await supabase
      .from("pieces")
      .select("id")
      .in("id", pieceIds);
    if (piecesError || pieces?.length !== pieceIds.length) {
      throw new Error("A selected piece was not found in this organization.");
    }
  }

  const payload = {
    title,
    slug,
    description: nullableText(formData, "description"),
    starts_at: localDateTimeToIso(startsAt),
    location: nullableText(formData, "location"),
    is_published: formData.get("is_published") === "on",
  };

  const { data, error } = id
    ? await supabase
        .from("projects")
        .update(payload)
        .eq("id", id)
        .select("id")
        .single()
    : await supabase.from("projects").insert(payload).select("id").single();

  if (error || !data) {
    throw new Error(error?.message ?? "The concert could not be saved.");
  }

  const { error: programError } = await supabase.rpc(
    "replace_concert_program",
    {
      target_concert_id: data.id,
      target_items: concertProgramRpcItems(program),
    },
  );
  if (programError) {
    throw new Error(programError.message);
  }

  const { error: ensembleLinksError } = await supabase.rpc(
    "set_project_ensembles",
    {
      target_project_id: data.id,
      target_ensemble_ids: ensembleIds,
    },
  );
  if (ensembleLinksError) {
    throw new Error(ensembleLinksError.message);
  }

  revalidateEvents();
  revalidatePath(`admin:/projects/${data.id}`);

  if (!id) {
    redirect(adminFeedbackUrl(`admin:/projects/${data.id}`, "project_created"));
  }
}

export async function updateProjectPublicationAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const publication = String(formData.get("publication") ?? "").trim();

  if (!id) {
    throw new Error("Concert is missing.");
  }

  if (publication !== "published" && publication !== "unpublished") {
    throw new Error("Please choose a valid concert visibility.");
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .update({ is_published: publication === "published" })
    .eq("id", id)
    .select("id, slug")
    .maybeSingle();

  if (projectError) {
    throw new Error(projectError.message);
  }

  if (!project) {
    throw new Error("Concert was not found.");
  }

  revalidateEvents();
  revalidatePath(`admin:/projects/${id}`);
}

export async function deleteProjectAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Concert is missing.");
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (projectError) throw new Error(projectError.message);
  if (!project) throw new Error("Concert was not found.");

  const { count: recordingCount, error: recordingsError } = await supabase
    .from("recordings")
    .select("id", { count: "exact", head: true })
    .eq("project_id", id);

  if (recordingsError) {
    throw new Error(recordingsError.message);
  }

  if ((recordingCount ?? 0) > 0) {
    throw new Error("Delete this concert's recordings before deleting the concert.");
  }

  const { error } = await supabase
    .from("projects")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidateEvents();
  redirect(adminFeedbackUrl("admin:/projects", "project_deleted"));
}

export async function saveRecordingAction(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const recordingType = String(formData.get("recording_type") ?? "audio");
  const upload = uploadedRecordingStorage(
    formData,
    choirContext.organizationId,
  );
  const uploadedStoragePath = upload?.objectName ?? null;
  const reservationToken = upload?.reservationToken ?? null;
  const externalUrl = nullableText(formData, "external_url");
  const projectId = optionalUuid(formData, "project_id");
  let existingStoragePath: string | null = null;

  if (id) {
    const { data: recording, error: recordingError } = await supabase
      .from("recordings")
      .select("storage_path")
      .eq("id", id)
      .maybeSingle();

    if (recordingError) {
      throw new Error(recordingError.message);
    }

    if (!recording) {
      throw new Error("Recording was not found.");
    }

    existingStoragePath = recording.storage_path;
  }

  if (!title || !projectId) {
    throw new Error("Title and concert are required.");
  }

  const pieceId = optionalUuid(formData, "piece_id");
  const [{ data: project, error: projectError }, pieceResult] = await Promise.all([
    supabase
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .maybeSingle(),
    pieceId
      ? supabase
          .from("pieces")
          .select("id")
          .eq("id", pieceId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (projectError || !project) {
    throw new Error(projectError?.message ?? "Concert was not found.");
  }
  if (pieceId && (pieceResult.error || !pieceResult.data)) {
    throw new Error(pieceResult.error?.message ?? "Piece was not found.");
  }

  if (!allowedRecordingTypes.has(recordingType)) {
    throw new Error("Please choose a valid recording type.");
  }

  if (recordingType === "external_link" && !externalUrl) {
    throw new Error("Please enter an external link.");
  }

  if (externalUrl) {
    const url = new URL(externalUrl);
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("Please enter a valid web link.");
    }
  }

  if (id && upload && upload.resourceId !== id) {
    await removeAndCloseRecordingBinding(
      supabase,
      upload.objectName,
      upload.reservationToken,
    );
    throw new Error("The uploaded recording path is invalid.");
  }

  const storagePath =
    recordingType === "external_link"
      ? null
      : uploadedStoragePath ?? existingStoragePath;

  if (recordingType !== "external_link" && !storagePath) {
    throw new Error("Please choose an audio or video file.");
  }

  const payload = {
    title,
    description: nullableText(formData, "description"),
    recording_date: nullableText(formData, "recording_date"),
    recording_type: recordingType,
    storage_path: storagePath,
    external_url: recordingType === "external_link" ? externalUrl : null,
    project_id: projectId,
    piece_id: pieceId,
    is_published: formData.get("is_published") === "on",
  };
  if (id && uploadedStoragePath && reservationToken) {
    try {
      await finalizeRecordingUpload(
        supabase,
        uploadedStoragePath,
        reservationToken,
        id,
      );
    } catch (preparationError) {
      await removeAndCloseRecordingBinding(
        supabase,
        uploadedStoragePath,
        reservationToken,
      );
      throw preparationError;
    }
  }
  const { data, error } = id
    ? await supabase
        .from("recordings")
        .update(payload)
        .eq("id", id)
        .select("id")
        .single()
    : await supabase
        .from("recordings")
        .insert({
          ...payload,
          ...(upload ? { id: upload.resourceId } : {}),
        })
        .select("id")
        .single();

  if (error || !data) {
    if (uploadedStoragePath && reservationToken) {
      await removeAndCloseRecordingBinding(
        supabase,
        uploadedStoragePath,
        reservationToken,
      );
    }

    throw new Error(error?.message ?? "The recording could not be saved.");
  }

  if (!id && uploadedStoragePath && reservationToken) {
    try {
      await finalizeRecordingUpload(
        supabase,
        uploadedStoragePath,
        reservationToken,
        data.id,
      );
    } catch (finalizationError) {
      await supabase
        .from("recordings")
        .delete()
        .eq("id", data.id);
      await removeAndCloseRecordingBinding(
        supabase,
        uploadedStoragePath,
        reservationToken,
      );
      throw finalizationError;
    }
  }

  if (existingStoragePath && existingStoragePath !== storagePath) {
    await removeAndCloseRecordingBinding(
      supabase,
      existingStoragePath,
    );
  }

  revalidateEvents();
  revalidatePath(`admin:/recordings/${data.id}`);

  return { id: data.id };
}

export async function deleteRecordingAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Recording is missing.");
  }

  const { data: recording, error: recordingError } = await supabase
    .from("recordings")
    .select("project_id, storage_path")
    .eq("id", id)
    .maybeSingle();

  if (recordingError) {
    throw new Error(recordingError.message);
  }

  if (!recording) {
    throw new Error("Recording was not found.");
  }

  const { error } = await supabase
    .from("recordings")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  if (recording.storage_path) {
    await removeAndCloseRecordingBinding(
      supabase,
      recording.storage_path,
    );
  }

  revalidateEvents();
  if (recording.project_id) {
  }
  redirect(
    adminFeedbackUrl(
      recording.project_id ? `admin:/projects/${recording.project_id}` : "admin:/projects",
      "recording_deleted",
    ),
  );
}

export async function saveCalendarEventAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const formEventType = String(formData.get("event_type") ?? "other") as CalendarEventFormType;
  const startsAt = String(formData.get("starts_at") ?? "").trim();
  const endsAt = String(formData.get("ends_at") ?? "").trim();
  const visibility = String(formData.get("visibility") ?? "members") as CalendarEventVisibility;
  const description = nullableText(formData, "description");

  if (!title || !startsAt) {
    throw new Error("Title and start are required.");
  }

  if (id) {
    const { data: event, error: eventError } = await supabase
      .from("calendar_events")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (eventError || !event) {
      throw new Error("Calendar event was not found.");
    }
  }

  if (!allowedCalendarEventFormTypes.has(formEventType)) {
    throw new Error("Please choose a valid type.");
  }

  if (!allowedCalendarEventVisibility.has(visibility)) {
    throw new Error("Please choose a valid visibility.");
  }

  const startsAtIso = localDateTimeToIso(startsAt);
  const endsAtIso = endsAt ? localDateTimeToIso(endsAt) : null;
  const cleanDescription = stripCalendarBreakMarker(description).trim();

  if (endsAtIso && new Date(endsAtIso).getTime() < new Date(startsAtIso).getTime()) {
    throw new Error("End must be after start.");
  }

  const payload = {
    title,
    event_type: (formEventType === "break" ? "other" : formEventType) as CalendarEventType,
    starts_at: startsAtIso,
    ends_at: endsAtIso,
    location: nullableText(formData, "location"),
    description:
      formEventType === "break" ? applyCalendarBreakMarker(cleanDescription) : cleanDescription || null,
    visibility,
    is_cancelled: formData.get("is_cancelled") === "on",
  };
  const { data, error } = id
    ? await supabase
        .from("calendar_events")
        .update(payload)
        .eq("id", id)
        .select("id")
        .single()
    : await supabase.from("calendar_events").insert(payload).select("id").single();

  if (error || !data) {
    throw new Error(error?.message ?? "The calendar event could not be saved.");
  }

  revalidateCalendarEvents(data.id);

  if (!id) {
    redirect(adminFeedbackUrl(`admin:/calendar/${data.id}`, "calendar_event_created"));
  }
}

export async function deleteCalendarEventAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Calendar event is missing.");
  }

  const { data, error } = await supabase
    .from("calendar_events")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Calendar event was not found.");
  }

  revalidateCalendarEvents(id);
  redirect(adminFeedbackUrl("admin:/calendar", "calendar_event_deleted"));
}
