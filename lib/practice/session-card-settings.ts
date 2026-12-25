import { PIECE_CATEGORIES, PIECE_STATUSES, type PieceStatus } from "@/lib/pieces";
import { SESSION_DEFAULTS, learningPracticeType, type PracticeSessionItem, type PracticeSourceType } from "./session";
import { ASSIGNMENT_MODES, PRACTICE_SOURCE_TYPES, defaultGuidedPracticeSettings, editableGuidedPracticeSettings, type GuidedPracticeSettings } from "./session-settings";

export const MAX_PRACTICE_CARD_ITEMS = 10;

export type PracticeCard = {
  id: string;
  sourceType: PracticeSourceType;
  enabled: boolean;
  /** Absent means every offered duration, including newly added versions. */
  includedMinutes?: number[];
  suggestedSeconds: number;
  itemCount: number;
  mode: "automatic" | "selected" | "category";
  sourceIds: string[];
  category: string | null;
  /** Multiple category choices; absent on older single-category cards. */
  selectedCategories?: string[];
  pieceStatuses: PieceStatus[];
  pieceIds: string[] | null;
  /** Visible compatibility exceptions inherited from version 2 explicit repertoire. */
  statusExceptionPieceIds: string[];
  categories: string[] | null;
  assignments: "all" | "open" | "due";
  dueWithinDays: number;
};
export type PracticeCardSettings = {
  version: 3;
  allowedMinutes: number[];
  defaultMinutes: number;
  preferVariety: boolean;
  slots: PracticeCard[];
};

export function newPracticeCard(id: string, sourceType: PracticeSourceType): PracticeCard {
  return { id, sourceType, enabled: true, suggestedSeconds: SESSION_DEFAULTS.seconds[sourceType], itemCount: 1, mode: "automatic",
    sourceIds: [], category: null, pieceStatuses: ["in_progress", "ready"], pieceIds: null,
    statusExceptionPieceIds: [], categories: null, assignments: "all", dueWithinDays: 7 };
}

export function editablePracticeCards(settings: GuidedPracticeSettings = defaultGuidedPracticeSettings(), catalog: readonly PracticeSessionItem[] = []): PracticeCardSettings {
  if (settings.version === 3) return settings;
  const flow = editableGuidedPracticeSettings(settings);
  const exceptions = settings.version === 2 ? [...new Set([...(settings.pieceIds ?? []), ...(settings.slots ?? [])
    .filter(slot => settings.sourceTypes.includes(slot.sourceType))
    .flatMap(slot => catalog.filter(item => item.sourceType === slot.sourceType && item.sourceId === slot.sourceId)
      .flatMap(item => item.pieceId ? [item.pieceId] : []))])] : [];
  return { version: 3, allowedMinutes: [...flow.allowedMinutes!], defaultMinutes: settings.defaultMinutes,
    preferVariety: settings.preferVariety, slots: flow.slots!.map(slot => {
      const learning = ["warmup", "exercise", "theory"].includes(slot.sourceType);
      const selectedPieces = slot.sourceType === "piece" && !slot.sourceId && settings.pieceIds !== null;
      return { ...newPracticeCard(slot.id, slot.sourceType),
      enabled: settings.sourceTypes.includes(slot.sourceType), suggestedSeconds: slot.suggestedSeconds,
      mode: slot.sourceId || selectedPieces ? "selected" : "automatic", sourceIds: slot.sourceId ? [slot.sourceId] : selectedPieces ? [...settings.pieceIds!] : [],
      pieceStatuses: [...settings.pieceStatuses], pieceIds: learning || selectedPieces || settings.pieceIds === null ? null : [...settings.pieceIds],
      statusExceptionPieceIds: learning ? [] : [...exceptions], categories: !learning || settings.categories === null ? null : [...settings.categories],
      assignments: settings.assignments, dueWithinDays: settings.dueWithinDays,
    }; }) };
}

/** Called only on already authorized sources. An empty chosen pool never widens. */
export function cardCandidates(candidates: readonly PracticeSessionItem[], card: PracticeCard, now = Date.now(), adminPreview = false) {
  return candidates.filter(item => {
    if (item.sourceType !== card.sourceType) return false;
    if (card.mode === "selected" && !card.sourceIds.includes(item.sourceId)) return false;
    if (card.mode === "category" && !cardSelectedCategories(card).includes((card.sourceType === "piece" ? item.pieceCategory : item.learningCategory) ?? "")) return false;
    if (item.learningCategory && card.categories !== null && !card.categories.includes(item.learningCategory)) return false;
    if (item.pieceId) {
      if (card.pieceIds !== null && !card.pieceIds.includes(item.pieceId)) return false;
      if (!card.statusExceptionPieceIds.includes(item.pieceId) && (!item.pieceStatus || !card.pieceStatuses.includes(item.pieceStatus))) return false;
    }
    // Admins cannot preview another member's completion state.
    if (item.sourceType === "assignment" && card.assignments !== "all") {
      if (!adminPreview && item.assignmentCompleted !== false) return false;
      if (card.assignments === "due" && (!item.assignmentDueAt || !Number.isFinite(Date.parse(item.assignmentDueAt)) ||
        Date.parse(item.assignmentDueAt) > now + card.dueWithinDays * 86400000)) return false;
    }
    return true;
  });
}

export function cardSelectedCategories(card: PracticeCard): string[] {
  return card.selectedCategories ?? (card.category ? [card.category] : []);
}

export function cardIncludedAtMinutes(card: PracticeCard, minutes: number): boolean {
  return card.enabled && (card.includedMinutes === undefined || card.includedMinutes.includes(minutes));
}

export function enabledFlowSlots(settings: GuidedPracticeSettings, minutes?: number) {
  return settings.version === 3 ? settings.slots.filter(slot => minutes === undefined ? slot.enabled : cardIncludedAtMinutes(slot, minutes)) :
    (settings.slots ?? []).filter(slot => settings.sourceTypes.includes(slot.sourceType));
}

export function parseCardSettings(v: Record<string, unknown>): PracticeCardSettings | null {
  const strings = (value: unknown, max: number): value is string[] => Array.isArray(value) && value.length <= max &&
    value.every(item => typeof item === "string" && item.length > 0 && item.length <= 120) && new Set(value).size === value.length;
  const ids = (value: unknown): value is string[] => strings(value, 500) && value.every(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
  if (!Array.isArray(v.allowedMinutes) || !v.allowedMinutes.length || v.allowedMinutes.length > 56 ||
    !v.allowedMinutes.every(n => Number.isInteger(n) && n >= 5 && n <= 60) || new Set(v.allowedMinutes).size !== v.allowedMinutes.length ||
    !v.allowedMinutes.includes(v.defaultMinutes) || typeof v.preferVariety !== "boolean" || !Array.isArray(v.slots) || v.slots.length > 24) return null;
  const slots: PracticeCard[] = [];
  const allowedMinutes = v.allowedMinutes as number[];
  for (const raw of v.slots) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const s = raw as Record<string, unknown>;
    const itemCount = s.itemCount === undefined ? 1 : s.itemCount;
    const selectedCategories = s.selectedCategories === undefined ? (s.category ? [s.category] : []) : s.selectedCategories;
    if (s.includedMinutes !== undefined && (!Array.isArray(s.includedMinutes) || s.includedMinutes.length > allowedMinutes.length ||
      !s.includedMinutes.every(n => Number.isInteger(n) && allowedMinutes.includes(n)) ||
      new Set(s.includedMinutes).size !== s.includedMinutes.length)) return null;
    if (typeof s.id !== "string" || !/^[a-zA-Z0-9-]{1,64}$/.test(s.id) || !PRACTICE_SOURCE_TYPES.includes(s.sourceType as PracticeSourceType) ||
      !Number.isInteger(itemCount) || Number(itemCount) < 1 || Number(itemCount) > MAX_PRACTICE_CARD_ITEMS ||
      typeof s.enabled !== "boolean" || !Number.isInteger(s.suggestedSeconds) || Number(s.suggestedSeconds) < 30 || Number(s.suggestedSeconds) > 3600 || Number(s.suggestedSeconds) % 30 ||
      !["automatic", "selected", "category"].includes(String(s.mode)) || !ids(s.sourceIds) ||
      !(s.category === null || typeof s.category === "string" && s.category.length > 0 && s.category.length <= 120) ||
      !strings(selectedCategories, 100) ||
      !strings(s.pieceStatuses, 3) || !s.pieceStatuses.every(status => PIECE_STATUSES.includes(status as PieceStatus)) ||
      !(s.pieceIds === null || ids(s.pieceIds)) || !ids(s.statusExceptionPieceIds) || !(s.categories === null || strings(s.categories, 100)) ||
      !ASSIGNMENT_MODES.includes(s.assignments as PracticeCard["assignments"]) || !Number.isInteger(s.dueWithinDays) || Number(s.dueWithinDays) < 0 || Number(s.dueWithinDays) > 30) return null;
    if (s.mode !== "selected" && s.sourceIds.length || s.mode !== "category" && (s.category !== null || selectedCategories.length)) return null;
    if (s.mode === "category" && (s.sourceType === "assignment" || s.sourceType === "passage" || !selectedCategories.length ||
      !selectedCategories.every(category => s.sourceType === "piece" ? PIECE_CATEGORIES.includes(category as typeof PIECE_CATEGORIES[number]) : learningPracticeType(category) === s.sourceType))) return null;
    slots.push({ id: s.id, sourceType: s.sourceType as PracticeSourceType, enabled: s.enabled, suggestedSeconds: Number(s.suggestedSeconds), itemCount: Number(itemCount),
      ...(s.includedMinutes === undefined ? {} : { includedMinutes: [...s.includedMinutes as number[]].sort((a, b) => a - b) }),
      mode: s.mode as PracticeCard["mode"], sourceIds: [...s.sourceIds], category: s.category as string | null,
      ...(s.selectedCategories === undefined ? {} : { selectedCategories: [...selectedCategories] }),
      pieceStatuses: [...s.pieceStatuses] as PieceStatus[], pieceIds: s.pieceIds === null ? null : [...s.pieceIds],
      statusExceptionPieceIds: [...s.statusExceptionPieceIds], categories: s.categories === null ? null : [...s.categories],
      assignments: s.assignments as PracticeCard["assignments"], dueWithinDays: Number(s.dueWithinDays) });
  }
  if (new Set(slots.map(slot => slot.id)).size !== slots.length) return null;
  const result: PracticeCardSettings = { version: 3, allowedMinutes: [...v.allowedMinutes as number[]].sort((a, b) => a - b),
    defaultMinutes: Number(v.defaultMinutes), preferVariety: v.preferVariety, slots };
  // PostgreSQL jsonb adds whitespace; reserve that overhead before its 64 KiB check.
  if (new TextEncoder().encode(JSON.stringify(result, null, 1)).length > 65536) return null;
  return result;
}

export function validCardReferences(settings: PracticeCardSettings, catalog: readonly PracticeSessionItem[]) {
  const pieces = new Set(catalog.flatMap(item => item.pieceId ? [item.pieceId] : []));
  return settings.slots.every(slot => slot.sourceIds.every(id => catalog.some(item => item.sourceType === slot.sourceType && item.sourceId === id)) &&
    [...(slot.pieceIds ?? []), ...slot.statusExceptionPieceIds].every(id => pieces.has(id)));
}
