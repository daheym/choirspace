const CHOIR_TIME_ZONE = "Europe/Berlin";

function dateLocale(locale = "en") {
  return locale === "de" ? "de-DE" : "en-GB";
}

function dateTimeFormatter(locale?: string) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    timeZone: CHOIR_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateTime(value: string, locale?: string) {
  return dateTimeFormatter(locale).format(new Date(value));
}

export function formatDueDateTime(value: string, locale: string) {
  const parts = dateTimeFormatter(locale).formatToParts(new Date(value));
  // Keep the day with its month and the year with the local time, including the localized connector.
  return parts.map((part, index) => {
    const next = parts[index + 1]?.type;
    return part.type === "literal" && (next === "month" || next === "hour")
      ? part.value.replaceAll(" ", "\u00a0")
      : part.value;
  }).join("");
}

export function formatEventDate(value: string, locale?: string) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    timeZone: CHOIR_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

export function formatTime(value: string, locale?: string) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    timeZone: CHOIR_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function formatDate(value: string, locale?: string) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
}

export function formatDateTimeInput(value: string, timeZone = CHOIR_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(new Date(value))
    .reduce<Record<string, string>>((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});

  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function localDateTimeToIso(value: string, timeZone = CHOIR_TIME_ZONE) {
  const [datePart, timePart] = value.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const offsetName = new Intl.DateTimeFormat("en", {
    timeZone,
    timeZoneName: "longOffset",
  })
    .formatToParts(utcGuess)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = offsetName?.match(/GMT([+-])(\d{2}):(\d{2})/);
  const sign = match?.[1] === "-" ? -1 : 1;
  const offsetMinutes = match
    ? sign * (Number(match[2]) * 60 + Number(match[3]))
    : 0;

  return new Date(
    Date.UTC(year, month - 1, day, hour, minute) - offsetMinutes * 60_000,
  ).toISOString();
}

export function startOfChoirWeekIso(
  value: Date = new Date(),
  timeZone = CHOIR_TIME_ZONE,
) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(value)
    .reduce<Record<string, string>>((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});
  const localDate = new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)),
  );
  const daysSinceMonday = (localDate.getUTCDay() + 6) % 7;
  localDate.setUTCDate(localDate.getUTCDate() - daysSinceMonday);
  const monday = localDate.toISOString().slice(0, 10);

  return localDateTimeToIso(`${monday}T00:00`, timeZone);
}

type StatusTranslator = (key: string) => string;

export function statusLabel(status?: string | null, t?: StatusTranslator) {
  switch (status) {
    case "ready":
      return t ? t("ready") : "Ready";
    case "archived":
      return t ? t("archived") : "Archived";
    default:
      return t ? t("learning") : "Learning";
  }
}

type PieceTranslator = (key: string) => string;

export function fileTypeLabel(fileType?: string | null, t?: PieceTranslator) {
  switch (fileType) {
    case "pdf":
      return t ? t("fileTypes.sheetMusic") : "Sheet music";
    case "audio":
      return t ? t("fileTypes.playback") : "Playback";
    case "musicxml":
      return t ? t("fileTypes.musicxml") : "MusicXML";
    case "text":
      return t ? t("fileTypes.text") : "Text";
    default:
      return t ? t("fileTypes.other") : "Other";
  }
}

export function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function safeFileName(value: string) {
  const fallback = "file";
  const cleaned = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return cleaned || fallback;
}
