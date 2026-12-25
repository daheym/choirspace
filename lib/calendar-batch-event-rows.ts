import { calendarEventTypeOptions } from "@/lib/calendar";
import type {
  CalendarEventType,
  CalendarEventVisibility,
} from "@/types/database";

const supportedEventTypes = new Set(
  calendarEventTypeOptions.map((option) => option.value),
);

export type CalendarEventBatchRowInput = Readonly<{
  dates: readonly string[];
  description: string | null;
  endsAtByDate: ReadonlyMap<string, string>;
  eventType: CalendarEventType;
  location: string | null;
  organizationId: string;
  startsAtByDate: ReadonlyMap<string, string>;
  title: string;
  visibility: CalendarEventVisibility;
}>;

/**
 * Builds the atomic insert payload used by multi-date calendar creation.
 * Keeping this mapping pure makes the shared event type independently
 * testable for every supported value and every generated date.
 */
export function buildCalendarEventBatchRows(input: CalendarEventBatchRowInput) {
  if (!supportedEventTypes.has(input.eventType)) {
    throw new Error("Unsupported calendar event type.");
  }

  return input.dates.map((date) => {
    const startsAt = input.startsAtByDate.get(date);
    if (!startsAt) throw new Error(`Missing start time for ${date}.`);

    return {
      title: input.title,
      event_type: input.eventType,
      starts_at: startsAt,
      ends_at: input.endsAtByDate.get(date) ?? null,
      location: input.location,
      description: input.description,
      visibility: input.visibility,
      is_cancelled: false,
    };
  });
}
