import { PIECE_STATUSES, isPieceStatus, type PieceStatus } from "@/lib/pieces";
import { isPracticeSessionMinutes, type PracticeSessionItem, type PracticeSourceType } from "./session";
import { parseCardSettings, type PracticeCardSettings, cardCandidates } from "./session-card-settings";

export const PRACTICE_SOURCE_TYPES = ["warmup", "exercise", "assignment", "passage", "piece", "theory"] as const;
export const PRACTICE_CATEGORIES = ["Warmups", "Choir Practice", "Breathing", "Intervals", "Intonation", "Reading Notes", "Rhythm", "Keys", "Dynamics", "Tempo"] as const;
export const ASSIGNMENT_MODES = ["all", "open", "due"] as const;
export type GuidedPracticeSettings = LegacyGuidedPracticeSettings | PracticeCardSettings;
export type LegacyGuidedPracticeSettings = {
  version?: 2;
  allowedMinutes?: number[];
  slots?: PracticeFlowSlot[];
  sourceTypes: PracticeSourceType[];
  categories: string[] | null;
  pieceStatuses: PieceStatus[];
  pieceIds: string[] | null;
  fixedPieceIds: string[];
  assignments: typeof ASSIGNMENT_MODES[number];
  dueWithinDays: number;
  defaultMinutes: number;
  preferVariety: boolean;
};

export type PracticeFlowSlot = {
  id: string;
  sourceType: PracticeSourceType;
  sourceId: string | null;
  suggestedSeconds: number;
};

export function editableGuidedPracticeSettings(settings = defaultGuidedPracticeSettings()): LegacyGuidedPracticeSettings {
  if (settings.version === 2) return settings;
  const order: PracticeSourceType[] = ["warmup", "assignment", "passage", "exercise", "piece", "theory"];
  const seconds = { warmup: 120, assignment: 240, passage: 240, exercise: 180, piece: 300, theory: 120 };
  const slots: PracticeFlowSlot[] = order.filter(type => settings.sourceTypes.includes(type) && !(type === "piece" && settings.fixedPieceIds.length))
    .map(type => ({ id: `default-${type}`, sourceType: type, sourceId: null, suggestedSeconds: seconds[type] }));
  slots.splice(slots[0]?.sourceType === "warmup" ? 1 : 0, 0, ...settings.fixedPieceIds.map((sourceId, index) => ({
    id: `fixed-${index}`, sourceType: "piece" as const, sourceId, suggestedSeconds: 300,
  })));
  return { ...settings, version: 2, allowedMinutes: [10, 15, 20], slots, fixedPieceIds: [] };
}

export function defaultGuidedPracticeSettings(): LegacyGuidedPracticeSettings {
  return { sourceTypes: [...PRACTICE_SOURCE_TYPES], categories: null, pieceStatuses: ["in_progress", "ready"],
    pieceIds: null, fixedPieceIds: [], assignments: "all", dueWithinDays: 7, defaultMinutes: 10, preferVariety: true };
}

/** Reject malformed writes; unversioned rows retain their legacy semantics. */
export function parseGuidedPracticeSettings(value: unknown): GuidedPracticeSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.version === 3) return parseCardSettings(v);
  const strings = (input: unknown, max: number): input is string[] => Array.isArray(input) && input.length <= max &&
    input.every(item => typeof item === "string" && item.length > 0 && item.length <= 120) && new Set(input).size === input.length;
  const ids = (input: unknown): input is string[] => strings(input, 500) && input.every(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
  if (!strings(v.sourceTypes, 6) || !v.sourceTypes.every(type => PRACTICE_SOURCE_TYPES.includes(type as PracticeSourceType)) ||
    !(v.categories === null || strings(v.categories, 100)) ||
    !strings(v.pieceStatuses, PIECE_STATUSES.length) || !v.pieceStatuses.every(isPieceStatus) ||
    !(v.pieceIds === null || ids(v.pieceIds)) || !ids(v.fixedPieceIds) || v.fixedPieceIds.length > 2 ||
    !ASSIGNMENT_MODES.includes(v.assignments as LegacyGuidedPracticeSettings["assignments"]) ||
    !Number.isInteger(v.dueWithinDays) || Number(v.dueWithinDays) < 0 || Number(v.dueWithinDays) > 30 ||
    !(v.version === 2 ? Number.isInteger(v.defaultMinutes) && Number(v.defaultMinutes) >= 5 && Number(v.defaultMinutes) <= 60 : isPracticeSessionMinutes(v.defaultMinutes)) || typeof v.preferVariety !== "boolean") return null;
  if (v.version !== undefined && v.version !== 2) return null;
  if (v.version === 2 && (!Array.isArray(v.allowedMinutes) || !v.allowedMinutes.length || v.allowedMinutes.length > 56 ||
    !v.allowedMinutes.every(n => Number.isInteger(n) && n >= 5 && n <= 60) || new Set(v.allowedMinutes).size !== v.allowedMinutes.length ||
    !v.allowedMinutes.includes(v.defaultMinutes) || !Array.isArray(v.slots) || v.slots.length > 24 ||
    !v.slots.every(slot => slot && typeof slot === "object" && typeof slot.id === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(slot.id) &&
      PRACTICE_SOURCE_TYPES.includes(slot.sourceType) && (slot.sourceId === null || ids([slot.sourceId])) &&
      Number.isInteger(slot.suggestedSeconds) && slot.suggestedSeconds >= 30 && slot.suggestedSeconds <= 3600 && slot.suggestedSeconds % 30 === 0) ||
    new Set(v.slots.map(slot => slot.id)).size !== v.slots.length || v.fixedPieceIds.length)) return null;
  return { sourceTypes: v.sourceTypes as PracticeSourceType[], categories: v.categories,
    pieceStatuses: v.pieceStatuses as LegacyGuidedPracticeSettings["pieceStatuses"], pieceIds: v.pieceIds,
    fixedPieceIds: v.fixedPieceIds, assignments: v.assignments as LegacyGuidedPracticeSettings["assignments"],
    dueWithinDays: Number(v.dueWithinDays), defaultMinutes: Number(v.defaultMinutes), preferVariety: v.preferVariety,
    ...(v.version === 2 ? { version: 2 as const, allowedMinutes: [...v.allowedMinutes as number[]].sort((a, b) => a - b),
      slots: (v.slots as PracticeFlowSlot[]).map(({ id, sourceType, sourceId, suggestedSeconds }) => ({ id, sourceType, sourceId, suggestedSeconds })) } : {}) };
}

/** Settings only narrow an already authorized pool. Fixed pieces never bypass visibility. */
export function configureSessionCandidates(candidates: readonly PracticeSessionItem[], settings: GuidedPracticeSettings, now = Date.now()) {
  if (settings.version === 3) {
    const allowed = new Set(settings.slots.filter(slot => slot.enabled).flatMap(slot => cardCandidates(candidates, slot, now).map(item => item.id)));
    return candidates.filter(item => allowed.has(item.id));
  }
  const pinnedPieces = new Set(settings.version === 2 ? settings.slots?.filter(slot => settings.sourceTypes.includes(slot.sourceType))
    .flatMap(slot => slot.sourceId ? candidates.filter(item => item.sourceType === slot.sourceType && item.sourceId === slot.sourceId).flatMap(item => item.pieceId ? [item.pieceId] : []) : []) : []);
  return candidates.filter(item => {
    if (!settings.sourceTypes.includes(item.sourceType)) return false;
    if (item.learningCategory && settings.categories !== null && !settings.categories.includes(item.learningCategory)) return false;
    if (item.pieceId) {
      if (settings.pieceIds !== null && !settings.pieceIds.includes(item.pieceId)) return false;
      const explicit = settings.version === 2 && (settings.pieceIds?.includes(item.pieceId) || pinnedPieces.has(item.pieceId));
      if (!explicit && (!item.pieceStatus || !settings.pieceStatuses.includes(item.pieceStatus))) return false;
    }
    if (item.sourceType === "assignment" && settings.assignments !== "all") {
      if (item.assignmentCompleted !== false) return false;
      if (settings.assignments === "due" && (!item.assignmentDueAt ||
        !Number.isFinite(Date.parse(item.assignmentDueAt)) || Date.parse(item.assignmentDueAt) > now + settings.dueWithinDays * 86400000)) return false;
    }
    return true;
  }).map(item => ({ ...item, fixed: item.sourceType === "piece" && settings.fixedPieceIds.includes(item.sourceId) }));
}
