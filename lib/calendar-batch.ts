export const MAX_BATCH_EVENT_COUNT = 80;

export type WeeklyDateInput = {
  startDate: string;
  endDate?: string;
  occurrenceCount?: number;
  /**
   * User-facing weekday convention: 1 = Monday, 7 = Sunday.
   */
  weekday: number;
  skipDates?: string[];
};

export type BatchEventKind = "rehearsal" | "calendar_event";

export const weekdayOptions = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
] as const;

export function generateWeeklyDates(input: WeeklyDateInput): string[] {
  const start = parseDateOnly(input.startDate, "Start date");
  const end = input.endDate ? parseDateOnly(input.endDate, "End date") : null;
  const weekday = input.weekday;
  const occurrenceCount = input.occurrenceCount;

  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    throw new Error("Please choose a valid weekday.");
  }

  if (end && end.time < start.time) {
    throw new Error("End date must be after start date.");
  }

  if (!end && occurrenceCount == null) {
    throw new Error("Please choose an end date or a number of rehearsals.");
  }

  if (occurrenceCount != null) {
    if (
      !Number.isInteger(occurrenceCount) ||
      occurrenceCount < 1 ||
      occurrenceCount > MAX_BATCH_EVENT_COUNT
    ) {
      throw new Error(
        `Please choose between 1 and ${MAX_BATCH_EVENT_COUNT} dates.`,
      );
    }
  }

  const skipped = new Set(
    (input.skipDates ?? []).map((date) => parseDateOnly(date, "Skipped date").value),
  );
  const dates: string[] = [];
  let cursor = start;

  while (toWeekdayNumber(cursor.date) !== weekday) {
    cursor = addDays(cursor, 1);
  }

  while (true) {
    if (end && cursor.time > end.time) {
      break;
    }

    if (!skipped.has(cursor.value)) {
      dates.push(cursor.value);
    }

    if (dates.length > MAX_BATCH_EVENT_COUNT) {
      throw new Error("This would create too many events. Please shorten the date range.");
    }

    if (occurrenceCount != null && dates.length >= occurrenceCount) {
      break;
    }

    cursor = addDays(cursor, 7);

    if (!end && occurrenceCount != null && cursor.time - start.time > 366 * 24 * 60 * 60 * 1000) {
      throw new Error("This date range is too long.");
    }
  }

  if (dates.length === 0) {
    throw new Error("No rehearsals match this pattern.");
  }

  return dates.sort();
}

export function parseSkipDates(value: string) {
  return Array.from(
    new Set(
      value
        .split(/[\s,]+/)
        .map((date) => date.trim())
        .filter(Boolean),
    ),
  );
}

export function weekdayLabel(value: number) {
  return weekdayOptions.find((option) => option.value === value)?.label ?? "Monday";
}

export function ensureTime(value: string, label: string) {
  if (!/^\d{2}:\d{2}$/.test(value)) {
    throw new Error(`${label} is required.`);
  }

  const [hours, minutes] = value.split(":").map(Number);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error(`${label} is invalid.`);
  }

  return value;
}

export function dateTimeInputValue(date: string, time: string) {
  return `${date}T${time}`;
}

function parseDateOnly(value: string, label: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${label} is invalid.`);
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`${label} is invalid.`);
  }

  return {
    date,
    time: date.getTime(),
    value,
  };
}

function addDays(
  parsed: ReturnType<typeof parseDateOnly>,
  days: number,
): ReturnType<typeof parseDateOnly> {
  const next = new Date(parsed.time + days * 24 * 60 * 60 * 1000);
  return parseDateOnly(
    `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(
      next.getUTCDate(),
    ).padStart(2, "0")}`,
    "Date",
  );
}

function toWeekdayNumber(date: Date) {
  return ((date.getUTCDay() + 6) % 7) + 1;
}
