import Papa from "papaparse";

const MAX_ENTRY_COUNT = 10_000;
export const MAX_MEASURE_MAP_BYTES = 2 * 1024 * 1024;
const DURATION_TOLERANCE_SECONDS = 0.05;
const TABLE_COLUMNS = [
  "play_index",
  "internal_measure",
  "external_measure",
  "occurrence",
  "start_seconds",
  "end_seconds",
  "duration_seconds",
  "needs_review",
] as const;
const MINIMAL_TABLE_COLUMNS = ["bar", "time"] as const;
const MINIMAL_END_MARKER = "end";

export type MeasureMapImportFormat = "plugin" | "minimal";
export type MeasureMapExportTypeIssue = "missing" | "unexpected";

export type ParsedMeasureMapEntry = {
  playIndex: number;
  internalMeasure: number;
  externalMeasure: string | null;
  occurrence: number;
  startSeconds: number | null;
  endSeconds: number | null;
  durationSeconds: number | null;
  needsReview: boolean;
  rowNumber: number;
};

export type ParsedMeasureMapCsv = {
  metadata: {
    exportType: string | null;
    playbackOrderString: string | null;
    format: MeasureMapImportFormat | null;
    exportTypeIssue: MeasureMapExportTypeIssue | null;
  };
  entries: ParsedMeasureMapEntry[];
  warnings: string[];
  errors: string[];
};

type ParseMeasureMapCsvOptions = {
  allowUnexpectedExportType?: boolean;
  timestampOffsetSeconds?: number;
};

export type MeasureMapEntry = Omit<ParsedMeasureMapEntry, "rowNumber"> & {
  id?: string;
  mapId?: string;
};

export type ResolvedMeasureLoop = {
  startSeconds: number | null;
  endSeconds: number | null;
  startPlayIndex: number | null;
  endPlayIndex: number | null;
  needsReview: boolean;
  warnings: string[];
};

export type ApproximateMeasurePoint = {
  measure: number;
  occurrence: number;
  repeated: boolean;
};

export type ApproximateMeasureRange = {
  start: ApproximateMeasurePoint | null;
  end: ApproximateMeasurePoint | null;
};

type MeasurePoint = {
  measure: number;
  boundary: "whole" | "half";
};

function normalizedCell(value: string | undefined) {
  return (value ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function nullableCell(value: string | undefined) {
  const trimmed = (value ?? "").trim();
  return trimmed || null;
}

function metadataValue(row: string[], key: string) {
  if (normalizedCell(row[0]) === key) {
    return nullableCell(row[1]);
  }

  const match = (row[0] ?? "").match(/^([^:=]+)\s*[:=]\s*(.*)$/);
  return match && normalizedCell(match[1]) === key ? nullableCell(match[2]) : null;
}

function parsePositiveInteger(
  value: string | undefined,
  label: string,
  rowNumber: number,
  errors: string[],
) {
  const parsed = Number((value ?? "").trim());
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_ENTRY_COUNT) {
    errors.push(`Row ${rowNumber}: ${label} must be a positive integer at most ${MAX_ENTRY_COUNT}.`);
    return null;
  }

  return parsed;
}

function parseNullableNumber(
  value: string | undefined,
  label: string,
  rowNumber: number,
  errors: string[],
) {
  const trimmed = (value ?? "").trim();
  if (!trimmed) {
    return null;
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    errors.push(`Row ${rowNumber}: ${label} must be a number when present.`);
    return null;
  }

  return parsed;
}

function parseTimestamp(
  value: string | undefined,
  label: string,
  rowNumber: number,
  errors: string[],
) {
  const trimmed = (value ?? "").trim();
  if (!trimmed) {
    errors.push(`Row ${rowNumber}: ${label} is required.`);
    return null;
  }

  const decimalValue = trimmed.includes(",") && !trimmed.includes(".")
    ? trimmed.replace(",", ".")
    : trimmed;
  const parts = decimalValue.split(":");
  let parsed: number;

  if (parts.length === 1) {
    parsed = Number(parts[0]);
  } else if (
    (parts.length === 2 || parts.length === 3) &&
    parts.every((part) => part.trim() !== "")
  ) {
    const values = parts.map(Number);
    const seconds = values.at(-1)!;
    const minutes = values.at(-2)!;
    const hours = values.length === 3 ? values[0] : 0;

    if (
      values.some((part) => !Number.isFinite(part)) ||
      hours < 0 ||
      minutes < 0 ||
      minutes >= 60 && values.length === 3 ||
      seconds < 0 ||
      seconds >= 60
    ) {
      parsed = Number.NaN;
    } else {
      parsed = hours * 3600 + minutes * 60 + seconds;
    }
  } else {
    parsed = Number.NaN;
  }

  if (!Number.isFinite(parsed) || parsed < 0) {
    errors.push(
      `Row ${rowNumber}: ${label} must be non-negative seconds or a timestamp such as 1:23.500.`,
    );
    return null;
  }

  return parsed;
}

function applyTimestampOffset(value: number | null, offsetSeconds: number) {
  return value === null ? null : value + offsetSeconds;
}

function parseBoolean(
  value: string | undefined,
  rowNumber: number,
  errors: string[],
) {
  const normalized = (value ?? "").trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  if (normalized === "true") {
    return true;
  }

  if (normalized === "false") {
    return false;
  }

  errors.push(`Row ${rowNumber}: needs_review must be true or false.`);
  return false;
}

function isEmptyRow(row: string[]) {
  return row.every((cell) => !cell.trim());
}

export function parseMeasureMapCsv(
  csvText: string,
  options: ParseMeasureMapCsvOptions = {},
): ParsedMeasureMapCsv {
  const warnings: string[] = [];
  const errors: string[] = [];
  const timestampOffsetSeconds = options.timestampOffsetSeconds ?? 0;
  const metadata = {
    exportType: null as string | null,
    playbackOrderString: null as string | null,
    format: null as MeasureMapImportFormat | null,
    exportTypeIssue: null as MeasureMapExportTypeIssue | null,
  };
  if (csvText.length > MAX_MEASURE_MAP_BYTES || new TextEncoder().encode(csvText).byteLength > MAX_MEASURE_MAP_BYTES) {
    return { metadata, entries: [], warnings, errors: ["CSV exceeds the 2 MiB limit."] };
  }
  const parsed = Papa.parse<string[]>(csvText, {
    skipEmptyLines: "greedy",
    preview: MAX_ENTRY_COUNT + 34,
  });
  if (parsed.meta.truncated) {
    return { metadata, entries: [], warnings, errors: ["CSV has too many rows."] };
  }

  for (const error of parsed.errors) {
    errors.push(`CSV row ${(error.row ?? 0) + 1}: ${error.message}`);
  }

  const rows = parsed.data.filter((row) => !isEmptyRow(row));
  let headerIndex = -1;

  for (const [index, row] of rows.entries()) {
    const normalized = row.map(normalizedCell);
    if (TABLE_COLUMNS.every((column) => normalized.includes(column))) {
      headerIndex = index;
      metadata.format = "plugin";
      break;
    }
    if (MINIMAL_TABLE_COLUMNS.every((column) => normalized.includes(column))) {
      headerIndex = index;
      metadata.format = "minimal";
      break;
    }

    metadata.exportType ??= metadataValue(row, "export_type");
    metadata.playbackOrderString ??= metadataValue(row, "playback_order_string");
  }

  if (headerIndex === -1) {
    errors.push(
      `CSV table header is missing. Expected either ${MINIMAL_TABLE_COLUMNS.join(", ")} or ${TABLE_COLUMNS.join(", ")}.`,
    );
    return { metadata, entries: [], warnings, errors };
  }

  if (metadata.format === "minimal") {
    return parseMinimalMeasureMapRows({
      rows,
      headerIndex,
      metadata,
      timestampOffsetSeconds: 0,
      warnings,
      errors,
    });
  }

  if (!metadata.exportType) {
    metadata.exportTypeIssue = "missing";
    const message = "export_type is missing. Expected playback_event_map.";
    if (options.allowUnexpectedExportType) {
      warnings.push(`${message} Import allowed by admin confirmation.`);
    } else {
      errors.push(message);
    }
  } else if (normalizedCell(metadata.exportType) !== "playback_event_map") {
    metadata.exportTypeIssue = "unexpected";
    const message = `export_type must be playback_event_map, received ${metadata.exportType}.`;
    if (options.allowUnexpectedExportType) {
      warnings.push(`${message} Import allowed by admin confirmation.`);
    } else {
      errors.push(message);
    }
  }

  const header = rows[headerIndex].map(normalizedCell);
  const columnIndex = new Map(header.map((column, index) => [column, index]));
  const dataRows = rows.slice(headerIndex + 1);

  if (dataRows.length > MAX_ENTRY_COUNT) {
    errors.push(`CSV has ${dataRows.length} entries. The limit is ${MAX_ENTRY_COUNT}.`);
    return { metadata, entries: [], warnings, errors };
  }

  const entries: ParsedMeasureMapEntry[] = [];

  for (const [index, row] of dataRows.entries()) {
    const rowNumber = headerIndex + index + 2;
    const rowErrors: string[] = [];
    const get = (column: (typeof TABLE_COLUMNS)[number]) =>
      row[columnIndex.get(column) ?? -1];
    const playIndex = parsePositiveInteger(
      get("play_index"),
      "play_index",
      rowNumber,
      rowErrors,
    );
    const internalMeasure = parsePositiveInteger(
      get("internal_measure"),
      "internal_measure",
      rowNumber,
      rowErrors,
    );
    const occurrence = parsePositiveInteger(
      get("occurrence"),
      "occurrence",
      rowNumber,
      rowErrors,
    );
    const startSeconds = parseNullableNumber(
      get("start_seconds"),
      "start_seconds",
      rowNumber,
      rowErrors,
    );
    const endSeconds = parseNullableNumber(
      get("end_seconds"),
      "end_seconds",
      rowNumber,
      rowErrors,
    );
    const entry = {
      playIndex,
      internalMeasure,
      externalMeasure: nullableCell(get("external_measure")),
      occurrence,
      startSeconds: applyTimestampOffset(startSeconds, timestampOffsetSeconds),
      endSeconds: applyTimestampOffset(endSeconds, timestampOffsetSeconds),
      durationSeconds: parseNullableNumber(
        get("duration_seconds"),
        "duration_seconds",
        rowNumber,
        rowErrors,
      ),
      needsReview: parseBoolean(get("needs_review"), rowNumber, rowErrors),
      rowNumber,
    };

    errors.push(...rowErrors);
    if (playIndex !== null && internalMeasure !== null && occurrence !== null) {
      entries.push({ ...entry, playIndex, internalMeasure, occurrence });
    }
  }

  if (entries.length === 0) {
    errors.push("CSV does not contain any valid playback entries.");
    return { metadata, entries, warnings, errors };
  }

  validateEntries(entries, warnings, errors);
  return { metadata, entries, warnings, errors };
}

function parseMinimalMeasureMapRows({
  rows,
  headerIndex,
  metadata,
  timestampOffsetSeconds,
  warnings,
  errors,
}: {
  rows: string[][];
  headerIndex: number;
  metadata: ParsedMeasureMapCsv["metadata"];
  timestampOffsetSeconds: number;
  warnings: string[];
  errors: string[];
}): ParsedMeasureMapCsv {
  const header = rows[headerIndex].map(normalizedCell);
  const columnIndex = new Map(header.map((column, index) => [column, index]));
  const dataRows = rows.slice(headerIndex + 1);
  const boundaries: Array<{
    internalMeasure: number;
    startSeconds: number;
    rowNumber: number;
  }> = [];
  let finalBoundary: { seconds: number; rowNumber: number } | null = null;

  if (dataRows.length > MAX_ENTRY_COUNT + 1) {
    errors.push(
      `CSV has ${dataRows.length} boundary rows. The limit is ${MAX_ENTRY_COUNT + 1}.`,
    );
    return { metadata, entries: [], warnings, errors };
  }

  for (const [index, row] of dataRows.entries()) {
    const rowNumber = headerIndex + index + 2;
    const barCell = row[columnIndex.get("bar") ?? -1];
    const timeCell = row[columnIndex.get("time") ?? -1];

    if (normalizedCell(barCell) === MINIMAL_END_MARKER) {
      const seconds = parseTimestamp(timeCell, "time", rowNumber, errors);
      if (finalBoundary) {
        errors.push(`Row ${rowNumber}: END may only appear once.`);
      } else if (seconds !== null) {
        finalBoundary = { seconds, rowNumber };
      }
      if (index !== dataRows.length - 1) {
        errors.push(`Row ${rowNumber}: END must be the final non-empty row.`);
      }
      continue;
    }

    const internalMeasure = parsePositiveInteger(
      barCell,
      "bar",
      rowNumber,
      errors,
    );
    const startSeconds = parseTimestamp(timeCell, "time", rowNumber, errors);
    if (internalMeasure !== null && startSeconds !== null) {
      boundaries.push({ internalMeasure, startSeconds, rowNumber });
    }
  }

  if (boundaries.length === 0) {
    errors.push("CSV does not contain any valid bar boundaries.");
    return { metadata, entries: [], warnings, errors };
  }
  if (boundaries.length === 1 && !finalBoundary) {
    errors.push("A one-bar minimal map needs an END row with the final boundary time.");
  }

  const occurrences = new Map<number, number>();
  const entries = boundaries.map((boundary, index): ParsedMeasureMapEntry => {
    const occurrence = (occurrences.get(boundary.internalMeasure) ?? 0) + 1;
    occurrences.set(boundary.internalMeasure, occurrence);

    const nextStartSeconds =
      boundaries[index + 1]?.startSeconds ??
      (index === boundaries.length - 1 ? finalBoundary?.seconds ?? null : null);
    const startSeconds = applyTimestampOffset(
      boundary.startSeconds,
      timestampOffsetSeconds,
    );
    const endSeconds = applyTimestampOffset(
      nextStartSeconds,
      timestampOffsetSeconds,
    );

    if (nextStartSeconds !== null && nextStartSeconds <= boundary.startSeconds) {
      errors.push(
        `Row ${boundary.rowNumber}: the next boundary time must be later than this bar's time.`,
      );
    }

    return {
      playIndex: index + 1,
      internalMeasure: boundary.internalMeasure,
      externalMeasure: String(boundary.internalMeasure),
      occurrence,
      startSeconds,
      endSeconds,
      durationSeconds:
        nextStartSeconds === null ? null : nextStartSeconds - boundary.startSeconds,
      needsReview: nextStartSeconds === null,
      rowNumber: boundary.rowNumber,
    };
  });

  if (!finalBoundary) {
    warnings.push(
      "END is missing. The final bar has no end time and is marked for review; earlier bars can still be used.",
    );
  } else {
    const lastBoundary = boundaries.at(-1)!;
    if (finalBoundary.seconds <= lastBoundary.startSeconds) {
      errors.push(
        `Row ${finalBoundary.rowNumber}: END time must be later than the final bar's time.`,
      );
    }
  }

  validateEntries(entries, warnings, errors);
  return { metadata, entries, warnings, errors };
}

export function measureMapSpreadsheetRowsToCsv(
  rows: unknown[][],
) {
  return Papa.unparse(
    rows.map((row) => row.map(measureMapSpreadsheetCellToText)),
  );
}

function measureMapSpreadsheetCellToText(value: unknown) {
  if (value === null) {
    return "";
  }
  if (value instanceof Date) {
    const seconds =
      value.getUTCHours() * 3600 +
      value.getUTCMinutes() * 60 +
      value.getUTCSeconds() +
      value.getUTCMilliseconds() / 1000;
    return String(seconds);
  }

  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }

  return "";
}

function validateEntries(
  entries: ParsedMeasureMapEntry[],
  warnings: string[],
  errors: string[],
) {
  const byPlayIndex = [...entries].sort((a, b) => a.playIndex - b.playIndex);
  const seen = new Set<number>();

  for (const entry of byPlayIndex) {
    if (seen.has(entry.playIndex)) {
      errors.push(`Duplicate play_index ${entry.playIndex} at row ${entry.rowNumber}.`);
    }
    seen.add(entry.playIndex);

    if (entry.startSeconds === null || entry.endSeconds === null) {
      warnings.push(`Row ${entry.rowNumber}: start or end time is missing.`);
    }
    if (
      entry.startSeconds !== null &&
      entry.endSeconds !== null &&
      entry.endSeconds <= entry.startSeconds
    ) {
      warnings.push(`Row ${entry.rowNumber}: end time should be greater than start time.`);
    }
    if (
      entry.startSeconds !== null &&
      entry.endSeconds !== null &&
      entry.durationSeconds !== null &&
      Math.abs(entry.durationSeconds - (entry.endSeconds - entry.startSeconds)) >
        DURATION_TOLERANCE_SECONDS
    ) {
      warnings.push(`Row ${entry.rowNumber}: duration does not match start and end times.`);
    }
  }

  const missing: number[] = [];
  let previousIndex = 0;
  for (const entry of byPlayIndex) {
    // Retain at most eleven examples; work never scales with an index value.
    for (let gap = previousIndex + 1; gap < entry.playIndex && missing.length < 11; gap += 1) {
      missing.push(gap);
    }
    previousIndex = entry.playIndex;
  }
  if (missing.length > 0) {
    warnings.push(`play_index has gaps: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? ", ..." : ""}.`);
  }

  for (let index = 1; index < byPlayIndex.length; index += 1) {
    const previous = byPlayIndex[index - 1];
    const current = byPlayIndex[index];
    if (
      previous.startSeconds !== null &&
      current.startSeconds !== null &&
      current.startSeconds < previous.startSeconds
    ) {
      warnings.push(`Row ${current.rowNumber}: start time is earlier than the previous playback entry.`);
    }
  }
}

function sortedEntries(entries: MeasureMapEntry[]) {
  return [...entries].sort((a, b) => a.playIndex - b.playIndex);
}

export function isSupportedLoopMeasure(value: number) {
  return Number.isFinite(value) && value > 0 && Number.isInteger(value * 2);
}

export function measureForLoopOccurrence(value: number) {
  return isSupportedLoopMeasure(value) ? Math.floor(value) : null;
}

export function occurrencesForMeasure(
  mapEntries: MeasureMapEntry[],
  measure: number | null,
) {
  if (measure === null) {
    return [];
  }

  return Array.from(
    new Set(
      mapEntries
        .filter((entry) => entry.internalMeasure === measure)
        .map((entry) => entry.occurrence),
    ),
  ).sort((a, b) => a - b);
}

export function approximateMeasureRangeForTimes({
  mapEntries,
  startSeconds,
  endSeconds,
}: {
  mapEntries: MeasureMapEntry[];
  startSeconds: number;
  endSeconds: number;
}): ApproximateMeasureRange {
  const entries = sortedEntries(mapEntries).filter(
    (entry) =>
      entry.startSeconds !== null &&
      entry.endSeconds !== null &&
      Number.isFinite(entry.startSeconds) &&
      Number.isFinite(entry.endSeconds) &&
      entry.endSeconds >= entry.startSeconds,
  );

  return {
    start: approximateMeasurePoint(entries, mapEntries, startSeconds, "start"),
    end: approximateMeasurePoint(entries, mapEntries, endSeconds, "end"),
  };
}

function approximateMeasurePoint(
  entries: MeasureMapEntry[],
  allEntries: MeasureMapEntry[],
  seconds: number,
  side: "start" | "end",
): ApproximateMeasurePoint | null {
  if (!Number.isFinite(seconds)) {
    return null;
  }

  const matches = entries.filter(
    (entry) =>
      entry.startSeconds !== null &&
      entry.endSeconds !== null &&
      seconds >= entry.startSeconds &&
      seconds <= entry.endSeconds,
  );
  let selected = side === "start" ? matches.at(-1) : matches[0];
  const first = entries[0];
  const last = entries.at(-1);

  if (
    !selected &&
    side === "start" &&
    first?.startSeconds !== null &&
    first?.startSeconds !== undefined &&
    seconds <= first.startSeconds
  ) {
    selected = first;
  } else if (
    !selected &&
    side === "end" &&
    last?.endSeconds !== null &&
    last?.endSeconds !== undefined &&
    seconds >= last.endSeconds
  ) {
    selected = last;
  }

  if (!selected) {
    return null;
  }

  return {
    measure: selected.internalMeasure,
    occurrence: selected.occurrence,
    repeated:
      occurrencesForMeasure(allEntries, selected.internalMeasure).length > 1,
  };
}

function selectEntry(
  entries: MeasureMapEntry[],
  internalMeasure: number,
  occurrence: number | undefined,
  warnings: string[],
) {
  const matches = sortedEntries(entries).filter(
    (entry) => entry.internalMeasure === internalMeasure,
  );
  if (matches.length === 0) {
    warnings.push(`Bar ${internalMeasure} is not present in the playback map.`);
    return null;
  }

  if (matches.length > 1 && occurrence === undefined) {
    warnings.push(`Bar ${internalMeasure} appears more than once. Using the first time.`);
  }

  const selected = matches.find((entry) => entry.occurrence === (occurrence ?? 1));
  if (!selected) {
    warnings.push(`Bar ${internalMeasure} does not have occurrence ${occurrence ?? 1}.`);
    return null;
  }

  return selected;
}

function measurePoint(value: number, label: "start" | "end", warnings: string[]) {
  if (!isSupportedLoopMeasure(value)) {
    warnings.push(`The ${label} bar must be a whole bar or a half bar such as 4.5.`);
    return null;
  }

  const measure = measureForLoopOccurrence(value)!;
  const boundary = value % 1 === 0.5 ? "half" : "whole";

  return { measure, boundary } satisfies MeasurePoint;
}

function boundarySeconds(
  entry: MeasureMapEntry,
  point: MeasurePoint,
  side: "start" | "end",
) {
  if (point.boundary === "half") {
    return entry.startSeconds === null || entry.endSeconds === null
      ? null
      : entry.startSeconds + (entry.endSeconds - entry.startSeconds) / 2;
  }

  return side === "start" ? entry.startSeconds : entry.endSeconds;
}

function resolvedLoop(
  entries: MeasureMapEntry[],
  startEntry: MeasureMapEntry | null,
  endEntry: MeasureMapEntry | null,
  startPoint: MeasurePoint | null,
  endPoint: MeasurePoint | null,
  warnings: string[],
): ResolvedMeasureLoop {
  if (!startEntry || !endEntry) {
    return {
      startSeconds: null,
      endSeconds: null,
      startPlayIndex: startEntry?.playIndex ?? null,
      endPlayIndex: endEntry?.playIndex ?? null,
      needsReview: Boolean(startEntry?.needsReview || endEntry?.needsReview),
      warnings,
    };
  }

  if (endEntry.playIndex < startEntry.playIndex) {
    warnings.push("The end bar occurs before the start bar in playback order.");
    return {
      startSeconds: null,
      endSeconds: null,
      startPlayIndex: startEntry.playIndex,
      endPlayIndex: endEntry.playIndex,
      needsReview: true,
      warnings,
    };
  }

  const selected = entries.filter(
    (entry) =>
      entry.playIndex >= startEntry.playIndex && entry.playIndex <= endEntry.playIndex,
  );
  const startSeconds = startPoint ? boundarySeconds(startEntry, startPoint, "start") : null;
  const endSeconds = endPoint ? boundarySeconds(endEntry, endPoint, "end") : null;
  if (startSeconds === null || endSeconds === null) {
    warnings.push("The selected loop is missing a start or end time.");
  }
  if (startSeconds !== null && endSeconds !== null && endSeconds <= startSeconds) {
    warnings.push("The selected loop end must be after the loop start.");
    return {
      startSeconds: null,
      endSeconds: null,
      startPlayIndex: startEntry.playIndex,
      endPlayIndex: endEntry.playIndex,
      needsReview: true,
      warnings,
    };
  }

  return {
    startSeconds,
    endSeconds,
    startPlayIndex: startEntry.playIndex,
    endPlayIndex: endEntry.playIndex,
    needsReview: selected.some((entry) => entry.needsReview),
    warnings,
  };
}

export function resolveMeasureRangeToLoop({
  mapEntries,
  startMeasure,
  endMeasure,
  occurrence,
  startOccurrence,
  endOccurrence,
}: {
  mapEntries: MeasureMapEntry[];
  startMeasure: number;
  endMeasure: number;
  occurrence?: number;
  startOccurrence?: number;
  endOccurrence?: number;
}): ResolvedMeasureLoop {
  const warnings: string[] = [];
  const startPoint = measurePoint(startMeasure, "start", warnings);
  const endPoint = measurePoint(endMeasure, "end", warnings);
  const startEntry = startPoint
    ? selectEntry(
        mapEntries,
        startPoint.measure,
        startOccurrence ?? occurrence,
        warnings,
      )
    : null;
  const endEntry = endPoint
    ? selectEntry(
        mapEntries,
        endPoint.measure,
        endOccurrence ?? occurrence,
        warnings,
      )
    : null;

  return resolvedLoop(mapEntries, startEntry, endEntry, startPoint, endPoint, warnings);
}

export function resolveTransitionToLoop({
  mapEntries,
  startMeasure,
  startOccurrence,
  startPosition,
  endMeasure,
  endOccurrence,
  endPosition,
  leadInBars = 0,
  tailBars = 0,
}: {
  mapEntries: MeasureMapEntry[];
  startMeasure: number;
  startOccurrence: number;
  startPosition: "start" | "end";
  endMeasure: number;
  endOccurrence: number;
  endPosition: "start" | "end";
  leadInBars?: number;
  tailBars?: number;
}): ResolvedMeasureLoop {
  const warnings: string[] = [];
  const ordered = sortedEntries(mapEntries);
  const start = selectEntry(ordered, startMeasure, startOccurrence, warnings);
  const end = selectEntry(ordered, endMeasure, endOccurrence, warnings);

  if (!start || !end) {
    return resolvedLoop(
      ordered,
      start,
      end,
      { measure: startMeasure, boundary: "whole" },
      { measure: endMeasure, boundary: "whole" },
      warnings,
    );
  }

  const startIndex = Math.max(0, ordered.indexOf(start) - Math.max(0, leadInBars));
  const endIndex = Math.min(
    ordered.length - 1,
    ordered.indexOf(end) + Math.max(0, tailBars),
  );
  const expandedStart = ordered[startIndex];
  const expandedEnd = ordered[endIndex];
  const result = resolvedLoop(
    ordered,
    expandedStart,
    expandedEnd,
    { measure: expandedStart.internalMeasure, boundary: "whole" },
    { measure: expandedEnd.internalMeasure, boundary: "whole" },
    warnings,
  );

  if (leadInBars === 0) {
    result.startSeconds =
      startPosition === "start" ? start.startSeconds : start.endSeconds;
  }
  if (tailBars === 0) {
    result.endSeconds = endPosition === "start" ? end.startSeconds : end.endSeconds;
  }
  if (result.startSeconds === null || result.endSeconds === null) {
    warnings.push("The selected transition boundary is missing a time.");
  }

  return result;
}

export function measureMapEntryToImportRow(entry: ParsedMeasureMapEntry) {
  return {
    play_index: entry.playIndex,
    internal_measure: entry.internalMeasure,
    external_measure: entry.externalMeasure,
    occurrence: entry.occurrence,
    start_seconds: entry.startSeconds,
    end_seconds: entry.endSeconds,
    duration_seconds: entry.durationSeconds,
    needs_review: entry.needsReview,
  };
}
