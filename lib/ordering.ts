export const POSITION_STEP = 10;

type Identified = {
  id: string;
};

type Positioned = {
  sort_order: number | null;
};

type Titled = Identified & {
  title: string;
};

export type OrderablePracticeAssignment = Titled & {
  created_at: string | null;
  due_at: string | null;
};

export type OrderablePracticeSection = Titled & {
  created_at: string | null;
  start_measure: number | null;
};

export type OrderableRecording = Titled & {
  created_at: string | null;
  recording_date: string | null;
};

export type PieceFileOrderSection =
  | "audio"
  | "musicxml"
  | "other"
  | "pdf"
  | "text";

const titleCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

export function comparePiecesByTitle(a: Titled, b: Titled) {
  return compareTitles(a, b);
}

export function comparePracticeAssignments(
  a: OrderablePracticeAssignment,
  b: OrderablePracticeAssignment,
) {
  const dueDateComparison = compareNullableDateAscending(a.due_at, b.due_at);

  if (dueDateComparison !== 0) {
    return dueDateComparison;
  }

  const createdDateComparison = compareNullableDateAscending(
    a.created_at,
    b.created_at,
  );

  return createdDateComparison || compareTitles(a, b);
}

export function comparePracticeSections(
  a: OrderablePracticeSection,
  b: OrderablePracticeSection,
) {
  const measureComparison = compareNullableNumberAscending(
    a.start_measure,
    b.start_measure,
  );

  if (measureComparison !== 0) {
    return measureComparison;
  }

  return (
    compareTitles(a, b) ||
    compareNullableDateAscending(a.created_at, b.created_at)
  );
}

export function compareRecordings(
  a: OrderableRecording,
  b: OrderableRecording,
) {
  const recordingDateComparison = compareNullableDateDescending(
    a.recording_date,
    b.recording_date,
  );

  if (recordingDateComparison !== 0) {
    return recordingDateComparison;
  }

  return (
    compareTitles(a, b) ||
    compareNullableDateDescending(a.created_at, b.created_at)
  );
}

export function nextManualPosition(items: Positioned[]) {
  const maximum = items.reduce(
    (currentMaximum, item) =>
      Math.max(currentMaximum, item.sort_order ?? 0),
    0,
  );

  return maximum + POSITION_STEP;
}

export function normalizedPositions(ids: string[]) {
  return ids.map((id, index) => ({
    id,
    sortOrder: (index + 1) * POSITION_STEP,
  }));
}

export function moveId(ids: string[], activeId: string, overId: string) {
  const activeIndex = ids.indexOf(activeId);
  const overIndex = ids.indexOf(overId);

  if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
    return ids;
  }

  const nextIds = [...ids];
  const [movedId] = nextIds.splice(activeIndex, 1);
  nextIds.splice(overIndex, 0, movedId);

  return nextIds;
}

export function pieceFileOrderSection(fileType: string): PieceFileOrderSection {
  if (
    fileType === "audio" ||
    fileType === "musicxml" ||
    fileType === "pdf" ||
    fileType === "text"
  ) {
    return fileType;
  }

  return "other";
}

function compareTitles(a: Titled, b: Titled) {
  return titleCollator.compare(a.title, b.title) || a.id.localeCompare(b.id);
}

function compareNullableDateAscending(
  a: string | null,
  b: string | null,
) {
  if (!a && !b) {
    return 0;
  }

  if (!a) {
    return 1;
  }

  if (!b) {
    return -1;
  }

  return new Date(a).getTime() - new Date(b).getTime();
}

function compareNullableDateDescending(
  a: string | null,
  b: string | null,
) {
  if (!a && !b) {
    return 0;
  }

  if (!a) {
    return 1;
  }

  if (!b) {
    return -1;
  }

  return new Date(b).getTime() - new Date(a).getTime();
}

function compareNullableNumberAscending(
  a: number | null,
  b: number | null,
) {
  if (a === null && b === null) {
    return 0;
  }

  if (a === null) {
    return 1;
  }

  if (b === null) {
    return -1;
  }

  return a - b;
}
