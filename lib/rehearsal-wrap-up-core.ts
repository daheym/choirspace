import { parsePracticeTaskRange, type PracticeTaskRange } from "@/lib/practice/task";
import type { AudienceScope } from "@/types/database";

export type RehearsalWrapUpAssignmentDraft = Readonly<{
  description: string;
  dueAt: string;
  id: string;
  pieceId: string;
  targetRehearsalId: string;
  taskRange?: PracticeTaskRange;
  title: string;
  audienceScope: AudienceScope;
  voiceGroupIds: readonly string[];
}>;

export type RehearsalWrapUpSectionDraft = Readonly<{
  audioEndSeconds: number | null;
  audioFileId: string;
  audioStartSeconds: number | null;
  description: string;
  endMeasure: number | null;
  id: string;
  pieceId: string;
  startMeasure: number | null;
  title: string;
  voiceGroupId: string;
}>;

export type RehearsalWrapUpAttendanceDraft = Readonly<{
  userId: string;
  attended: boolean | null;
  note: string;
}>;

export type RehearsalWrapUpDraft = Readonly<{
  privateNotes: string;
  workedOnNotes: string;
  correctionNotes: string;
  homeworkNotes: string;
  pieceNotes: Readonly<Record<string, string>>;
  attendance: readonly RehearsalWrapUpAttendanceDraft[];
  assignments: readonly RehearsalWrapUpAssignmentDraft[];
  pieceIds: readonly string[];
  sections: readonly RehearsalWrapUpSectionDraft[];
  summary: string;
}>;

export type RehearsalWrapUpValidationError =
  | "attendance_invalid"
  | "assignment_invalid"
  | "draft_invalid"
  | "passage_invalid"
  | "summary_invalid";

export type RehearsalWrapUpValidationResult = Readonly<
  | { ok: true; value: RehearsalWrapUpDraft }
  | { ok: false; error: RehearsalWrapUpValidationError }
>;

const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const maxSummaryLength = 4_000;
const maxTextLength = 2_000;
const maxItems = 50;

export function validateRehearsalWrapUpDraft(
  input: unknown,
): RehearsalWrapUpValidationResult {
  if (!isRecord(input)) {
    return { ok: false, error: "draft_invalid" };
  }

  const summary = text(input.summary);
  const pieceIds = stringArray(input.pieceIds);
  const assignments = Array.isArray(input.assignments)
    ? input.assignments
    : null;
  const sections = Array.isArray(input.sections) ? input.sections : null;

  if (
    summary === null ||
    summary.length > maxSummaryLength ||
    !pieceIds ||
    pieceIds.length > maxItems ||
    new Set(pieceIds).size !== pieceIds.length ||
    pieceIds.some((id) => !isUuid(id)) ||
    !assignments ||
    assignments.length > maxItems ||
    !sections ||
    sections.length > maxItems
  ) {
    return { ok: false, error: "draft_invalid" };
  }

  if (!summary.trim() && pieceIds.length === 0) {
    return { ok: false, error: "summary_invalid" };
  }

  const noteFields = [
    input.privateNotes,
    input.workedOnNotes,
    input.correctionNotes,
    input.homeworkNotes,
  ];
  if (
    noteFields.some(
      (value) => typeof value !== "string" || value.length > maxSummaryLength,
    ) ||
    !isRecord(input.pieceNotes) ||
    Object.entries(input.pieceNotes).some(
      ([id, value]) =>
        !pieceIds.includes(id) ||
        typeof value !== "string" ||
        value.length > maxSummaryLength,
    ) ||
    !Array.isArray(input.attendance)
  ) {
    return { ok: false, error: "draft_invalid" };
  }
  const attendance: RehearsalWrapUpAttendanceDraft[] = [];
  const attendanceIds = new Set<string>();
  for (const row of input.attendance) {
    if (
      !isRecord(row) ||
      typeof row.userId !== "string" ||
      !isUuid(row.userId) ||
      attendanceIds.has(row.userId.toLowerCase()) ||
      (row.attended !== null && typeof row.attended !== "boolean") ||
      typeof row.note !== "string" ||
      row.note.length > maxSummaryLength
    ) {
      return { ok: false, error: "draft_invalid" };
    }
    if (row.attended === null && row.note.trim())
      return { ok: false, error: "attendance_invalid" };
    attendanceIds.add(row.userId.toLowerCase());
    attendance.push({
      userId: row.userId,
      attended: row.attended,
      note: row.note.trim(),
    });
  }

  const parsedAssignments: RehearsalWrapUpAssignmentDraft[] = [];
  const assignmentIds = new Set<string>();
  for (const candidate of assignments) {
    const parsed = parseAssignment(candidate, pieceIds);
    if (!parsed || assignmentIds.has(parsed.id)) {
      return { ok: false, error: "assignment_invalid" };
    }
    assignmentIds.add(parsed.id);
    parsedAssignments.push(parsed);
  }

  const parsedSections: RehearsalWrapUpSectionDraft[] = [];
  const sectionIds = new Set<string>();
  for (const candidate of sections) {
    const parsed = parseSection(candidate, pieceIds);
    if (!parsed || sectionIds.has(parsed.id)) {
      return { ok: false, error: "passage_invalid" };
    }
    sectionIds.add(parsed.id);
    parsedSections.push(parsed);
  }

  return {
    ok: true,
    value: {
      privateNotes: (input.privateNotes as string).trim(),
      workedOnNotes: (input.workedOnNotes as string).trim(),
      correctionNotes: (input.correctionNotes as string).trim(),
      homeworkNotes: (input.homeworkNotes as string).trim(),
      pieceNotes: Object.fromEntries(
        Object.entries(input.pieceNotes).map(([id, note]) => [
          id,
          (note as string).trim(),
        ]),
      ),
      attendance,
      assignments: parsedAssignments,
      pieceIds,
      sections: parsedSections,
      summary: summary.trim(),
    },
  };
}

function parseAssignment(
  candidate: unknown,
  pieceIds: readonly string[],
): RehearsalWrapUpAssignmentDraft | null {
  if (!isRecord(candidate)) return null;
  const id = text(candidate.id);
  const title = text(candidate.title);
  const description = text(candidate.description);
  const pieceId = text(candidate.pieceId);
  const targetRehearsalId = text(candidate.targetRehearsalId);
  const dueAt = text(candidate.dueAt);
  // Older open clients still submit the single-group field.
  const legacyGroup = text(candidate.voiceGroupId);
  const hasAudience = candidate.audienceScope !== undefined || candidate.voiceGroupIds !== undefined;
  const audienceScope = hasAudience
    ? candidate.audienceScope
    : legacyGroup ? "selected" : "all";
  const voiceGroupIds = hasAudience
    ? stringArray(candidate.voiceGroupIds)?.map((id) => id.toLowerCase()) ?? null
    : legacyGroup ? [legacyGroup.toLowerCase()] : legacyGroup === "" ? [] : null;
  const taskRange = candidate.taskRange === undefined ? undefined : parsePracticeTaskRange(candidate.taskRange);
  if (taskRange === null || (taskRange && taskRange.rangeMode !== "none" && !pieceId)) return null;

  if (
    !id ||
    !isUuid(id) ||
    !title?.trim() ||
    title.length > maxTextLength ||
    description === null ||
    description.length > maxTextLength ||
    pieceId === null ||
    (pieceId !== "" && (!isUuid(pieceId) || !pieceIds.includes(pieceId))) ||
    targetRehearsalId === null ||
    (targetRehearsalId !== "" && !isUuid(targetRehearsalId)) ||
    dueAt === null ||
    (dueAt !== "" && !validIsoDate(dueAt)) ||
    (audienceScope !== "all" && audienceScope !== "selected") ||
    !voiceGroupIds ||
    voiceGroupIds.length > maxItems ||
    voiceGroupIds.some((id) => !isUuid(id)) ||
    new Set(voiceGroupIds).size !== voiceGroupIds.length ||
    (audienceScope === "selected" && voiceGroupIds.length === 0) ||
    (audienceScope === "all" && voiceGroupIds.length !== 0)
  ) {
    return null;
  }

  return {
    description: description.trim(),
    dueAt,
    id,
    pieceId,
    targetRehearsalId,
    ...(taskRange ? { taskRange } : {}),
    title: title.trim(),
    audienceScope,
    voiceGroupIds,
  };
}

function parseSection(
  candidate: unknown,
  pieceIds: readonly string[],
): RehearsalWrapUpSectionDraft | null {
  if (!isRecord(candidate)) return null;
  if (
    !isNullableFiniteNumber(candidate.startMeasure) ||
    !isNullableFiniteNumber(candidate.endMeasure) ||
    !isNullableFiniteNumber(candidate.audioStartSeconds) ||
    !isNullableFiniteNumber(candidate.audioEndSeconds)
  ) {
    return null;
  }
  const id = text(candidate.id);
  const pieceId = text(candidate.pieceId);
  const title = text(candidate.title);
  const description = text(candidate.description);
  const voiceGroupId = text(candidate.voiceGroupId);

  const audioFileId = text(candidate.audioFileId);
  const startMeasure = nullableNumber(candidate.startMeasure);
  const endMeasure = nullableNumber(candidate.endMeasure);
  const audioStartSeconds = nullableNumber(candidate.audioStartSeconds);
  const audioEndSeconds = nullableNumber(candidate.audioEndSeconds);

  if (
    !id ||
    !isUuid(id) ||
    !pieceId ||
    !isUuid(pieceId) ||
    !pieceIds.includes(pieceId) ||
    !title?.trim() ||
    title.length > maxTextLength ||
    description === null ||
    description.length > maxTextLength ||
    voiceGroupId === null ||
    (voiceGroupId !== "" && !isUuid(voiceGroupId)) ||
    audioFileId === null ||
    (audioFileId !== "" && !isUuid(audioFileId)) ||
    !supportedMeasure(startMeasure) ||
    !supportedMeasure(endMeasure) ||
    endMeasure < startMeasure ||
    (audioStartSeconds === null) !== (audioEndSeconds === null) ||
    (audioStartSeconds !== null && audioStartSeconds < 0) ||
    (audioEndSeconds !== null &&
      audioEndSeconds <= (audioStartSeconds ?? -1)) ||
    (audioFileId === "" && audioStartSeconds !== null)
  ) {
    return null;
  }

  return {
    audioEndSeconds,
    audioFileId,
    audioStartSeconds,
    description: description.trim(),
    endMeasure,
    id,
    pieceId,
    startMeasure,
    title: title.trim(),
    voiceGroupId,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function text(value: unknown) {
  return typeof value === "string" ? value : null;
}

function stringArray(value: unknown) {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
    ? value
    : null;
}

function nullableNumber(value: unknown) {
  return value === null || (typeof value === "number" && Number.isFinite(value))
    ? value
    : null;
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return (
    value === null || (typeof value === "number" && Number.isFinite(value))
  );
}

function supportedMeasure(value: number | null): value is number {
  return value !== null && value > 0 && Number.isInteger(value * 2);
}

function isUuid(value: string) {
  return canonicalUuidPattern.test(value);
}

function validIsoDate(value: string) {
  return Number.isFinite(new Date(value).getTime());
}
