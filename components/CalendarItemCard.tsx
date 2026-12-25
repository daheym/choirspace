import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import {
  calendarEventTypeLabel,
  compactCalendarDescription,
  type CalendarItem,
} from "@/lib/calendar";
import { formatTime } from "@/lib/format";

const CHOIR_TIME_ZONE = "Europe/Berlin";

export async function CalendarItemCard({
  compact = false,
  embedded = false,
  item,
  label,
  labelStyle = "badge",
  showDescription = false,
}: {
  compact?: boolean;
  embedded?: boolean;
  item: CalendarItem;
  label?: string;
  labelStyle?: "badge" | "section";
  showDescription?: boolean;
}) {
  const locale = await getLocale();
  const t = await getTranslations("calendar");
  const description = compactCalendarDescription(item.description);
  const displayLabel = label ?? defaultCalendarLabel(item, t);
  const badgeTone =
    item.type === "concert"
      ? "bg-teal-50 text-teal-800"
      : item.type === "break"
        ? "bg-sky-100 text-sky-900"
      : item.type === "calendar_event"
        ? "bg-amber-50 text-amber-800"
        : "bg-slate-100 text-slate-700";
  const cardTone =
    item.type === "break"
      ? "border-sky-300 bg-sky-50 shadow-none"
      : item.status === "cancelled"
        ? "border-red-200 bg-red-50 shadow-sm"
        : "border-slate-200 bg-white shadow-sm";
  const rowAccent =
    item.status === "cancelled"
      ? "border-l-[var(--workspace-danger)]"
      : item.type === "concert"
        ? "border-l-[var(--workspace-accent)]"
        : item.type === "calendar_event" || item.type === "break"
          ? "border-l-[var(--workspace-warning)]"
          : "border-l-[var(--workspace-border-strong)]";

  return (
    <article
      className={
        embedded
          ? `border-l-4 p-4 ${rowAccent} ${item.status === "cancelled" ? "bg-[var(--workspace-danger-soft)]" : "bg-[var(--workspace-surface)]"}`
          : `rounded-xl border p-4 ${item.type === "break" ? "border-dashed" : ""} ${cardTone}`
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {labelStyle === "section" ? (
              <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
                {displayLabel}
              </p>
            ) : (
              <span
                className={`rounded px-2 py-1 text-xs font-semibold uppercase tracking-wide ${badgeTone}`}
              >
                {displayLabel}
              </span>
            )}
            {item.status === "cancelled" ? (
              <span className="rounded bg-red-100 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-red-800">
                {t("cancelled")}
              </span>
            ) : null}
            {item.status === "archived" ? (
              <span className="rounded px-2 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t("past")}
              </span>
            ) : null}
          </div>
          <h2
            className={
              compact ? "mt-2 font-semibold text-slate-950" : "mt-2 text-xl font-semibold text-slate-950"
            }
          >
            {item.title}
          </h2>
          {item.type === "break" ? (
            <p className="mt-1 text-sm font-medium text-slate-700">
              <BreakDateRange endsAt={item.endsAt} locale={locale} startsAt={item.startsAt} />
            </p>
          ) : (
            <p className="mt-1 text-sm font-medium text-slate-700">
              <time dateTime={item.startsAt}>{formatAgendaDate(item.startsAt, locale)}</time>
              {` ${t(item.endsAt ? "from" : "at")} `}
              <span className="whitespace-nowrap">
                <time dateTime={item.startsAt}>{formatTime(item.startsAt, locale)}</time>
                {item.endsAt ? (
                  <>
                    {"-"}
                    <time dateTime={item.endsAt}>{formatTime(item.endsAt, locale)}</time>
                  </>
                ) : null}
              </span>
            </p>
          )}
          {item.location ? <p className="mt-1 text-sm text-slate-600">{item.location}</p> : null}
          {!embedded && description && (!compact || showDescription) ? (
            <p className="mt-3 text-sm leading-6 text-slate-600">{description}</p>
          ) : null}
        </div>
        {item.href ? (
          <Link
            className="shrink-0 rounded-md border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800"
            href={item.href}
          >
            {t("details")}
          </Link>
        ) : null}
      </div>
    </article>
  );
}

function defaultCalendarLabel(item: CalendarItem, t: (key: string) => string) {
  if (item.type === "concert") {
    return t("concert");
  }

  if (item.type === "break") {
    return calendarEventTypeLabel("break", t);
  }

  if (item.type === "calendar_event") {
    return calendarEventTypeLabel(item.eventType, t);
  }

  return t("rehearsal");
}

function BreakDateRange({
  endsAt,
  locale,
  startsAt,
}: {
  endsAt?: string | null;
  locale: string;
  startsAt: string;
}) {
  if (!endsAt) {
    return <time dateTime={startsAt}>{formatBreakDate(startsAt, locale)}</time>;
  }

  return (
    <>
      <time dateTime={startsAt}>{formatBreakDate(startsAt, locale)}</time>
      {" - "}
      <time dateTime={endsAt}>{formatBreakDate(endsAt, locale)}</time>
    </>
  );
}

function formatAgendaDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", {
    timeZone: CHOIR_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

function formatBreakDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", {
    timeZone: CHOIR_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).format(new Date(value));
}
