"use server";

import { revalidatePath as nextRevalidatePath } from "next/cache";
import { redirect as nextRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  dateTimeInputValue,
  ensureTime,
  generateWeeklyDates,
  parseSkipDates,
  weekdayLabel,
  type BatchEventKind,
} from "@/lib/calendar-batch";
import {
  requireAdminMutationContext as requireAdmin,
  requireEnsembleAdminMutationContext as requireEnsembleAdmin,
  resolveAdminMutationPath,
} from "@/lib/actions/admin-mutation-context";
import { calendarEventTypeOptions } from "@/lib/calendar";
import { buildCalendarEventBatchRows } from "@/lib/calendar-batch-event-rows";
import { localDateTimeToIso } from "@/lib/format";
import { isRehearsalType } from "@/lib/rehearsals";
import { isAudienceScope, validateVoiceAudience } from "@/lib/voice-groups";
import type {
  AudienceScope,
  CalendarEventType,
  CalendarEventVisibility,
  RehearsalType,
} from "@/types/database";

const allowedBatchEventKinds = new Set<BatchEventKind>(["rehearsal", "calendar_event"]);
const revalidatePath: typeof nextRevalidatePath = (path, type) =>
  nextRevalidatePath(resolveAdminMutationPath(path), type);
const redirect: typeof nextRedirect = (path, type) =>
  nextRedirect(resolveAdminMutationPath(path), type);
const allowedCalendarEventTypes = new Set<CalendarEventType>(
  calendarEventTypeOptions.map((option) => option.value),
);
const allowedCalendarEventVisibility = new Set<CalendarEventVisibility>([
  "members",
  "admins",
]);

export type BatchCalendarPreviewItem = {
  date: string;
  weekday: string;
  startTime: string;
  endTime: string;
  title: string;
  location: string | null;
  duplicate: boolean;
};

export type BatchCalendarPreview = {
  items: BatchCalendarPreviewItem[];
  skippedDates: string[];
  duplicateDates: string[];
  eventLabel: string;
};

type ParsedBatchInput = {
  eventKind: BatchEventKind;
  title: string;
  startDate: string;
  endDate?: string;
  occurrenceCount?: number;
  weekday: number;
  startTime: string;
  endTime: string;
  skipDates: string[];
  location: string | null;
  description: string | null;
  rehearsalType: RehearsalType;
  audienceScope: AudienceScope;
  voiceGroupIds: string[];
  calendarEventType: CalendarEventType;
  visibility: CalendarEventVisibility;
  dates: string[];
  startsAtByDate: Map<string, string>;
  endsAtByDate: Map<string, string>;
};

export async function previewBatchCalendarEventsAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const input = await parseBatchInput(formData);
  if (input.eventKind !== "calendar_event") {
    throw new Error("Rehearsal batches require an exact Ensemble context.");
  }
  const duplicateDates = await findDuplicateDates(
    supabase,
    input,
  );

  return toPreview(input, duplicateDates);
}

export async function previewRehearsalBatchAction(formData: FormData) {
  const { ensembleId, supabase } = await requireEnsembleAdmin();
  const input = await parseBatchInput(formData);
  if (input.eventKind !== "rehearsal") {
    throw new Error("This Ensemble action creates Rehearsals only.");
  }
  const duplicateDates = await findDuplicateDates(
    supabase,
    input,
    ensembleId,
  );
  return toPreview(input, duplicateDates);
}

export async function createBatchCalendarEventsAction(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin();
  const input = await parseBatchInput(formData);
  if (input.eventKind !== "calendar_event") {
    throw new Error("Rehearsal batches require an exact Ensemble context.");
  }
  const duplicateDates = await findDuplicateDates(
    supabase,
    input,
  );

  if (duplicateDates.length > 0) {
    throw new Error("Some dates already exist. Please remove them or edit the batch.");
  }

  const { error } = await supabase.from("calendar_events").insert(
    buildCalendarEventBatchRows({
      dates: input.dates,
      description: input.description,
      endsAtByDate: input.endsAtByDate,
      eventType: input.calendarEventType,
      location: input.location,
      organizationId: choirContext.organizationId,
      startsAtByDate: input.startsAtByDate,
      title: input.title,
      visibility: input.visibility,
    }),
  );

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("admin:");
  revalidatePath("admin:/calendar");
  revalidatePath("admin:/calendar-events");

  redirect(`admin:/calendar?batch_created=${input.dates.length}&batch_kind=calendar_event`);
}

export async function createRehearsalBatchAction(formData: FormData) {
  const { ensembleId, supabase } = await requireEnsembleAdmin();
  const input = await parseBatchInput(formData);
  if (input.eventKind !== "rehearsal") {
    throw new Error("This Ensemble action creates Rehearsals only.");
  }
  const duplicateDates = await findDuplicateDates(
    supabase,
    input,
    ensembleId,
  );
  if (duplicateDates.length > 0) {
    throw new Error("Some dates already exist. Please remove them or edit the batch.");
  }

  const { error } = await supabase.rpc("create_rehearsal_batch_with_audience", {
    target_ensemble_id: ensembleId,
    target_starts_at: input.dates.map((date) => input.startsAtByDate.get(date) ?? ""),
    target_ends_at: input.dates.map((date) => input.endsAtByDate.get(date) ?? null),
    target_type: input.rehearsalType,
    target_location: input.location,
    target_planned_notes: input.description,
    target_audience_scope: input.audienceScope,
    target_voice_group_ids: input.voiceGroupIds,
  });
  if (error) throw new Error(error.message);

  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("ensemble:/rehearsals");
  revalidatePath("ensemble-admin:/rehearsals");
  redirect(
    `ensemble-admin:/rehearsals?batch_created=${input.dates.length}&batch_kind=rehearsal`,
  );
}

async function parseBatchInput(formData: FormData): Promise<ParsedBatchInput> {
  const audienceValidation = await getTranslations("voiceGroups.validation");
  const eventKind = String(formData.get("event_kind") ?? "rehearsal") as BatchEventKind;
  const title = String(formData.get("title") ?? "").trim();
  const startDate = String(formData.get("start_date") ?? "").trim();
  const endDateValue = String(formData.get("end_date") ?? "").trim();
  const limitMode = String(formData.get("limit_mode") ?? "end_date");
  const occurrenceValue = String(formData.get("occurrence_count") ?? "").trim();
  const weekday = Number(formData.get("weekday") ?? 1);
  const startTime = ensureTime(String(formData.get("start_time") ?? "").trim(), "Start time");
  const endTime = ensureTime(String(formData.get("end_time") ?? "").trim(), "End time");
  const skipDates = parseSkipDates(String(formData.get("skip_dates") ?? ""));
  const rehearsalType = String(formData.get("rehearsal_type") ?? "regular");
  const rawAudienceScope = String(
    formData.get("audience_scope") ?? (rehearsalType === "sectional" ? "selected" : "all"),
  );
  const calendarEventType = String(formData.get("calendar_event_type") ?? "other") as CalendarEventType;
  const visibility = String(formData.get("visibility") ?? "members") as CalendarEventVisibility;

  if (!allowedBatchEventKinds.has(eventKind)) {
    throw new Error("Please choose what to create.");
  }

  if (!title) {
    throw new Error("Title is required.");
  }

  if (endTime <= startTime) {
    throw new Error("End time must be after start time.");
  }

  if (!isRehearsalType(rehearsalType)) {
    throw new Error("Please choose a valid rehearsal type.");
  }

  if (!isAudienceScope(rawAudienceScope)) {
    throw new Error(audienceValidation("invalidAudience"));
  }

  const audience = validateVoiceAudience({
    audienceScope: rawAudienceScope,
    rehearsalType,
    voiceGroupIds: formData.getAll("voice_group_ids").map(String),
  });

  if ("error" in audience) {
    throw new Error(
      audience.error === "sectional_requires_selected"
        ? audienceValidation("sectionalRequiresSelected")
        : audienceValidation("chooseOne"),
    );
  }

  if (!allowedCalendarEventTypes.has(calendarEventType)) {
    throw new Error("Please choose a valid calendar event type.");
  }

  if (!allowedCalendarEventVisibility.has(visibility)) {
    throw new Error("Please choose a valid visibility.");
  }

  const occurrenceCount =
    limitMode === "occurrences" && occurrenceValue ? Number(occurrenceValue) : undefined;
  const endDate = limitMode === "end_date" ? endDateValue : undefined;

  const dates = generateWeeklyDates({
    startDate,
    endDate,
    occurrenceCount,
    weekday,
    skipDates,
  });
  const startsAtByDate = new Map<string, string>();
  const endsAtByDate = new Map<string, string>();

  for (const date of dates) {
    const startsAt = localDateTimeToIso(dateTimeInputValue(date, startTime));
    const endsAt = localDateTimeToIso(dateTimeInputValue(date, endTime));

    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new Error("End time must be after start time.");
    }

    startsAtByDate.set(date, startsAt);
    endsAtByDate.set(date, endsAt);
  }

  return {
    eventKind,
    title,
    startDate,
    endDate,
    occurrenceCount,
    weekday,
    startTime,
    endTime,
    skipDates,
    location: nullableText(formData, "location"),
    description: nullableText(formData, "description"),
    rehearsalType,
    audienceScope: audience.audienceScope,
    voiceGroupIds: audience.selectedIds,
    calendarEventType,
    visibility,
    dates,
    startsAtByDate,
    endsAtByDate,
  };
}

async function findDuplicateDates(
  supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"],
  input: ParsedBatchInput,
  ensembleId?: string,
) {
  const startsAtValues = Array.from(input.startsAtByDate.values());
  const dateByStartsAt = new Map(
    Array.from(input.startsAtByDate.entries()).map(([date, startsAt]) => [startsAt, date]),
  );
  const duplicateDates = new Set<string>();

  if (input.eventKind === "rehearsal") {
    if (!ensembleId) {
      throw new Error("An exact Ensemble is required for Rehearsal duplicates.");
    }
    const { data, error } = await supabase
      .from("rehearsals")
      .select("starts_at")
      .eq("ensemble_id", ensembleId)
      .eq("type", input.rehearsalType)
      .in("starts_at", startsAtValues);

    if (error) {
      throw new Error(error.message);
    }

    for (const row of data ?? []) {
      const date = dateByStartsAt.get(new Date(row.starts_at).toISOString());
      if (date) {
        duplicateDates.add(date);
      }
    }
  } else {
    const { data, error } = await supabase
      .from("calendar_events")
      .select("starts_at")
      .eq("title", input.title)
      .eq("event_type", input.calendarEventType)
      .in("starts_at", startsAtValues);

    if (error) {
      throw new Error(error.message);
    }

    for (const row of data ?? []) {
      const date = dateByStartsAt.get(new Date(row.starts_at).toISOString());
      if (date) {
        duplicateDates.add(date);
      }
    }
  }

  return Array.from(duplicateDates).sort();
}

function toPreview(input: ParsedBatchInput, duplicateDates: string[]): BatchCalendarPreview {
  const duplicateDateSet = new Set(duplicateDates);

  return {
    items: input.dates.map((date) => ({
      date,
      weekday: weekdayLabel(input.weekday),
      startTime: input.startTime,
      endTime: input.endTime,
      title: input.title,
      location: input.location,
      duplicate: duplicateDateSet.has(date),
    })),
    skippedDates: input.skipDates,
    duplicateDates,
    eventLabel: input.eventKind === "rehearsal" ? "rehearsals" : "calendar events",
  };
}

function nullableText(formData: FormData, name: string) {
  const value = String(formData.get(name) ?? "").trim();
  return value || null;
}
