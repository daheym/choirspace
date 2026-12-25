import { createHash } from "node:crypto";

export type CalendarSubscriptionEvent = Readonly<{
  sourceId: string;
  sourceKind: "rehearsal" | "concert" | "calendar_event";
  summary: string;
  startsAt: string;
  endsAt?: string | null;
  location?: string | null;
  description?: string | null;
  isCancelled: boolean;
  updatedAt: string;
}>;

export type CalendarSubscriptionDocument = Readonly<{
  calendarName: string;
  timezone?: string | null;
  events: readonly CalendarSubscriptionEvent[];
}>;

export function stableCalendarEventUid(
  event: Pick<CalendarSubscriptionEvent, "sourceId" | "sourceKind">,
) {
  const opaqueId = createHash("sha256")
    .update(`${event.sourceKind}:${event.sourceId}`, "utf8")
    .digest("hex");
  return `${opaqueId}@calendar.choirspace.invalid`;
}

export function createCalendarSubscriptionIcs(
  document: CalendarSubscriptionDocument,
  now = new Date(),
) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Choirspace//Personal Calendar Subscription//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    textProperty("NAME", document.calendarName),
    textProperty("X-WR-CALNAME", document.calendarName),
  ];

  if (document.timezone && isValidTimeZone(document.timezone)) {
    lines.push(textProperty("X-WR-TIMEZONE", document.timezone));
  }

  for (const event of document.events.filter((candidate) =>
    isCurrentOrUpcoming(candidate, now, document.timezone)
  )) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${stableCalendarEventUid(event)}`,
      `DTSTAMP:${formatUtcCalendarDate(event.updatedAt)}`,
      `LAST-MODIFIED:${formatUtcCalendarDate(event.updatedAt)}`,
      eventDate("DTSTART", event.startsAt),
    );

    if (validEnd(event) && event.endsAt) {
      lines.push(eventDate("DTEND", event.endsAt));
    }

    lines.push(textProperty("SUMMARY", event.summary));
    if (event.location?.trim()) {
      lines.push(textProperty("LOCATION", event.location.trim()));
    }
    if (event.description?.trim()) {
      lines.push(textProperty("DESCRIPTION", event.description.trim()));
    }
    if (event.isCancelled) {
      lines.push("STATUS:CANCELLED");
    }
    lines.push("TRANSP:OPAQUE", "END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.flatMap(foldCalendarLine).join("\r\n")}\r\n`;
}

type Interval = Pick<CalendarSubscriptionEvent, "startsAt" | "endsAt">;
const dateOnly = /^\d{4}-\d\d-\d\d$/u;

function eventDate(property: string, value: string) {
  return dateOnly.test(value)
    ? property + ";VALUE=DATE:" + value.replaceAll("-", "")
    : property + ":" + formatUtcCalendarDate(value);
}

function validEnd({ startsAt, endsAt }: Interval) {
  return endsAt && dateOnly.test(startsAt) === dateOnly.test(endsAt) &&
    Date.parse(endsAt) > Date.parse(startsAt);
}

export function isCurrentOrUpcoming(event: Interval, now = new Date(), timezone?: string | null) {
  const { startsAt, endsAt } = event;
  if (!Number.isFinite(Date.parse(startsAt))) return false;
  if (dateOnly.test(startsAt)) {
    const today = new Intl.DateTimeFormat("sv-SE", {
      timeZone: timezone && isValidTimeZone(timezone) ? timezone : "UTC",
    }).format(now);
    return endsAt && validEnd(event) ? today < endsAt : today <= startsAt;
  }
  return endsAt && validEnd(event)
    ? now.getTime() < Date.parse(endsAt)
    : now.getTime() <= Date.parse(startsAt);
}

export function escapeCalendarText(value: string) {
  return value
    .replace(/\\/gu, "\\\\")
    .replace(/\r\n|\r|\n/gu, "\\n")
    .replace(/;/gu, "\\;")
    .replace(/,/gu, "\\,");
}

export function foldCalendarLine(line: string) {
  const folded: string[] = [];
  let current = "";
  let currentBytes = 0;
  let byteLimit = 75;

  for (const character of line) {
    const characterBytes = Buffer.byteLength(character, "utf8");
    if (current && currentBytes + characterBytes > byteLimit) {
      folded.push(current);
      current = ` ${character}`;
      currentBytes = 1 + characterBytes;
      byteLimit = 75;
    } else {
      current += character;
      currentBytes += characterBytes;
    }
  }

  folded.push(current);
  return folded;
}

function textProperty(name: string, value: string) {
  return `${name}:${escapeCalendarText(value)}`;
}

function formatUtcCalendarDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("Calendar event contains an invalid timestamp.");
  }

  return date
    .toISOString()
    .replace(/[-:]/gu, "")
    .replace(/\.\d{3}Z$/u, "Z");
}

function isValidTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}
