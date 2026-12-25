const CHOIR_TIME_ZONE = "Europe/Berlin";

function dateLocale(locale: string) {
  return locale === "de" ? "de-DE" : "en-GB";
}

export function memberHomeDateParts(value: string, locale: string) {
  const parts = new Intl.DateTimeFormat(dateLocale(locale), {
    day: "2-digit",
    month: "short",
    timeZone: CHOIR_TIME_ZONE,
    weekday: "short",
  }).formatToParts(new Date(value));

  return {
    day: parts.find((part) => part.type === "day")?.value ?? "",
    month: parts.find((part) => part.type === "month")?.value ?? "",
    weekday: parts.find((part) => part.type === "weekday")?.value ?? "",
  };
}

export function memberHomeFullDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "long",
    timeZone: CHOIR_TIME_ZONE,
    weekday: "long",
    year: "numeric",
  }).format(new Date(value));
}

export function memberHomeCompactDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "short",
    timeZone: CHOIR_TIME_ZONE,
    weekday: "short",
  }).format(new Date(value));
}

export function memberHomeTime(value: string, locale: string) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: CHOIR_TIME_ZONE,
  }).format(new Date(value));
}

export function memberHomeTimeRange(
  startsAt: string,
  endsAt: string | null,
  locale: string,
) {
  const start = memberHomeTime(startsAt, locale);

  return endsAt ? `${start}–${memberHomeTime(endsAt, locale)}` : start;
}

export function memberHomeShortDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "short",
    timeZone: CHOIR_TIME_ZONE,
  }).format(new Date(value));
}
