type CalendarTimestamp = Date | number | string;

function timestamp(value: CalendarTimestamp) {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export function calendarPeriodEnd(startsAt: string, endsAt?: string | null) {
  return endsAt ?? startsAt;
}

export function hasCalendarPeriodEnded(
  startsAt: string,
  endsAt?: string | null,
  now: CalendarTimestamp = Date.now(),
) {
  return timestamp(calendarPeriodEnd(startsAt, endsAt)) < timestamp(now);
}

export function activeCalendarPeriodOrFilter(nowIso: string) {
  return `ends_at.gte.${nowIso},and(ends_at.is.null,starts_at.gte.${nowIso})`;
}

export function pastCalendarPeriodOrFilter(nowIso: string) {
  return `ends_at.lt.${nowIso},and(ends_at.is.null,starts_at.lt.${nowIso})`;
}
