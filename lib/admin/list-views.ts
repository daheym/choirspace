import { hasCalendarPeriodEnded } from "@/lib/calendar-period";

export function splitAdminCalendarEvents<T extends {
  starts_at: string; ends_at?: string | null; archived_at?: string | null;
}>(events: readonly T[], now: number = Date.now()) {
  const upcoming: T[] = [];
  const archived: T[] = [];
  for (const event of events) {
    (event.archived_at || hasCalendarPeriodEnded(event.starts_at, event.ends_at, now)
      ? archived : upcoming).push(event);
  }
  upcoming.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  archived.sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  return { upcoming, archived };
}

export function splitAdminPracticeAssignments<T extends { due_at?: string | null }>(
  assignments: readonly T[],
  now: number = Date.now(),
) {
  const active: T[] = [];
  const due: T[] = [];

  for (const assignment of assignments) {
    const dueAt = assignment.due_at ? Date.parse(assignment.due_at) : Number.NaN;
    (Number.isFinite(dueAt) && dueAt <= now ? due : active).push(assignment);
  }

  return { active, due };
}

export const recordingSortOrders = ["recent", "alphabetical", "piece", "concert"] as const;
export type RecordingListFilters = { piece: string; concert: string; sort: string };

export function selectAdminRecordings<T extends {
  id: string; title: string; piece_id: string | null; project_id: string | null;
  recording_date: string | null; created_at: string | null;
  pieces?: { title: string } | null; projects?: { title: string } | null;
}>(recordings: readonly T[], filters: RecordingListFilters, locale: string) {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const compareOptional = (a?: string | null, b?: string | null) =>
    a && b ? collator.compare(a, b) : a ? -1 : b ? 1 : 0;
  return recordings.filter((recording) =>
    (!filters.piece || recording.piece_id === filters.piece)
    && (!filters.concert || recording.project_id === filters.concert)
  ).sort((a, b) => {
    let order = 0;
    if (filters.sort === "piece") order = compareOptional(a.pieces?.title, b.pieces?.title);
    else if (filters.sort === "concert") order = compareOptional(a.projects?.title, b.projects?.title);
    else if (filters.sort !== "alphabetical") {
      order = (Date.parse(b.recording_date ?? b.created_at ?? "") || 0)
        - (Date.parse(a.recording_date ?? a.created_at ?? "") || 0);
    }
    return order || collator.compare(a.title, b.title) || a.id.localeCompare(b.id);
  });
}
