import { rehearsalTypeLabel } from "@/lib/rehearsals";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";
import type { CalendarEvent, CalendarEventType, Project, Rehearsal } from "@/types/database";
import {
  voiceAudienceLabel,
  type VoiceGroupAudienceLink,
} from "@/lib/voice-groups";

export const CALENDAR_BREAK_DESCRIPTION_MARKER = "[[calendar-break]]";
export type CalendarEventFormType = CalendarEventType | "break";

export type CalendarItem = {
  id: string;
  type: "rehearsal" | "concert" | "calendar_event" | "break";
  eventType?: CalendarEventFormType;
  title: string;
  startsAt: string;
  endsAt?: string | null;
  location?: string | null;
  description?: string | null;
  ensembleId?: string | null;
  href?: string | null;
  status?: "upcoming" | "archived" | "cancelled";
};

export const calendarEventTypeOptions: {
  value: CalendarEventType;
  label: string;
}[] = [
  { value: "other", label: "Other" },
  { value: "workshop", label: "Workshop" },
  { value: "sectional", label: "Sectional" },
  { value: "social", label: "Social" },
  { value: "recording", label: "Recording" },
  { value: "deadline", label: "Deadline" },
  { value: "meeting", label: "Meeting" },
  { value: "tour", label: "Tour" },
  { value: "admin", label: "Admin" },
];

export const calendarEventFormTypeOptions: {
  value: CalendarEventFormType;
  label: string;
}[] = [...calendarEventTypeOptions, { value: "break", label: "Break" }];

const calendarEventTypeLabels = Object.fromEntries(
  calendarEventFormTypeOptions.map((option) => [option.value, option.label]),
) as Record<CalendarEventFormType, string>;

export function calendarEventTypeLabel(
  value?: CalendarEventFormType | null,
  t?: (key: string) => string,
) {
  if (t && value) {
    return t(`eventTypes.${value}`);
  }

  return value && value in calendarEventTypeLabels
    ? calendarEventTypeLabels[value]
    : "Other";
}

export function isCalendarBreakEvent(event?: Pick<CalendarEvent, "description"> | null) {
  return Boolean(event?.description?.trimStart().startsWith(CALENDAR_BREAK_DESCRIPTION_MARKER));
}

export function calendarEventFormType(
  event?: Pick<CalendarEvent, "description" | "event_type"> | null,
): CalendarEventFormType {
  return isCalendarBreakEvent(event) ? "break" : event?.event_type ?? "other";
}

export function stripCalendarBreakMarker(value?: string | null) {
  const text = value ?? "";
  const trimmed = text.trimStart();

  if (!trimmed.startsWith(CALENDAR_BREAK_DESCRIPTION_MARKER)) {
    return text;
  }

  return trimmed
    .slice(CALENDAR_BREAK_DESCRIPTION_MARKER.length)
    .replace(/^\s*\r?\n?/, "")
    .trimStart();
}

export function applyCalendarBreakMarker(value?: string | null) {
  const text = stripCalendarBreakMarker(value).trim();
  return text ? `${CALENDAR_BREAK_DESCRIPTION_MARKER}\n${text}` : CALENDAR_BREAK_DESCRIPTION_MARKER;
}

export function rehearsalToCalendarItem(
  rehearsal: Rehearsal & { rehearsal_voice_groups?: VoiceGroupAudienceLink[] },
  t: (key: string) => string,
): CalendarItem {
  const typeLabel = rehearsalTypeLabel(rehearsal.type, t);
  const audienceLabel =
    rehearsal.audience_scope === "selected"
      ? voiceAudienceLabel(rehearsal, "")
      : null;
  const isPast = hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at);

  return {
    id: rehearsal.id,
    type: "rehearsal",
    title: audienceLabel ? `${typeLabel} · ${audienceLabel}` : typeLabel,
    startsAt: rehearsal.starts_at,
    endsAt: rehearsal.ends_at,
    location: rehearsal.location,
    description: rehearsal.planned_notes ?? rehearsal.description,
    ensembleId: rehearsal.ensemble_id,
    href: null,
    status: rehearsal.is_cancelled
      ? "cancelled"
      : rehearsal.archived_at || isPast
        ? "archived"
        : "upcoming",
  };
}

export function concertToCalendarItem(concert: Project): CalendarItem | null {
  if (!concert.starts_at) {
    return null;
  }

  const isPast = hasCalendarPeriodEnded(concert.starts_at);

  return {
    id: concert.id,
    type: "concert",
    title: concert.title,
    startsAt: concert.starts_at,
    location: concert.location,
    description: concert.description,
    href: null,
    status: isPast ? "archived" : "upcoming",
  };
}

export function calendarEventToCalendarItem(event: CalendarEvent): CalendarItem {
  const isPast = hasCalendarPeriodEnded(event.starts_at, event.ends_at);
  const isBreak = isCalendarBreakEvent(event);

  return {
    id: event.id,
    type: isBreak ? "break" : "calendar_event",
    eventType: isBreak ? "break" : event.event_type,
    title: event.title,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    location: event.location,
    description: stripCalendarBreakMarker(event.description),
    href: null,
    status: event.is_cancelled ? "cancelled" : event.archived_at || isPast ? "archived" : "upcoming",
  };
}

export function sortCalendarItems(items: CalendarItem[]): CalendarItem[] {
  return [...items].sort(
    (a, b) =>
      new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() ||
      a.title.localeCompare(b.title),
  );
}

export function upcomingCalendarItems(items: CalendarItem[], now = new Date()) {
  return sortCalendarItems(
    items.filter((item) => !hasCalendarPeriodEnded(item.startsAt, item.endsAt, now)),
  );
}

export function pastCalendarItems(items: CalendarItem[], now = new Date()) {
  return sortCalendarItems(
    items.filter((item) => hasCalendarPeriodEnded(item.startsAt, item.endsAt, now)),
  ).reverse();
}

export function compactCalendarDescription(value?: string | null) {
  const text = stripCalendarBreakMarker(value).trim();

  if (!text) {
    return null;
  }

  return text.length > 180 ? `${text.slice(0, 177).trim()}...` : text;
}
