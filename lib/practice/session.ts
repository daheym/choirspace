import type { PieceStatus } from "@/lib/pieces";

export const SESSION_DURATIONS = [10, 15, 20] as const;
export type PracticeSessionMinutes = typeof SESSION_DURATIONS[number];
export function isPracticeSessionMinutes(value: unknown): value is PracticeSessionMinutes {
  return SESSION_DURATIONS.some(minutes => minutes === value);
}

/** Planning weights, never deadlines. Inputs must already be authorized. */
export const SESSION_DEFAULTS = {
  seconds: { warmup: 120, exercise: 180, assignment: 240, passage: 240, piece: 300, theory: 120 },
  weights: { warmup: 10, exercise: 30, assignment: 100, passage: 65, piece: 55, theory: 4 },
  toleranceSeconds: 120,
  maxItems: 6,
  recencyDays: 7,
  recentMultiplier: 0.25,
  historyLimit: 60,
} as const;
export type PracticeSourceType = keyof typeof SESSION_DEFAULTS.seconds;
export function learningPracticeType(category: string): PracticeSourceType {
  return category === "Warmups" ? "warmup" :
    ["Choir Practice", "Breathing", "Intervals", "Intonation"].includes(category) ? "exercise" : "theory";
}
export type PracticeSessionItem = {
  occurrenceId?: string;
  id: string;
  sourceId: string;
  sourceType: PracticeSourceType;
  title: string;
  suggestedDurationSeconds: number;
  pieceId?: string;
  pieceSlug?: string;
  practiceSectionId?: string;
  learningSlug?: string;
  relevance?: number;
  pieceStatus?: PieceStatus;
  pieceCategory?: string;
  pieceTitle?: string;
  learningCategory?: string;
  assignmentCompleted?: boolean;
  assignmentDueAt?: string | null;
  fixed?: boolean;
};
export type PracticeRecency = { id: string; at: number; skipped: boolean };
export function sessionItem(sourceType: PracticeSourceType, sourceId: string, title: string,
  extra: Partial<PracticeSessionItem> = {}): PracticeSessionItem {
  return { ...extra, id: `${sourceType}:${sourceId}`, sourceId, sourceType, title,
    suggestedDurationSeconds: SESSION_DEFAULTS.seconds[sourceType] };
}
export function selectionWeight(item: PracticeSessionItem, history: readonly PracticeRecency[], now: number) {
  const recent = history.some(entry => entry.id === item.id && entry.at <= now &&
    now - entry.at < SESSION_DEFAULTS.recencyDays * 86400000);
  return SESSION_DEFAULTS.weights[item.sourceType] * (item.relevance ?? 1) *
    (recent ? SESSION_DEFAULTS.recentMultiplier : 1);
}
export function generatePracticeSession(candidates: readonly PracticeSessionItem[], minutes: PracticeSessionMinutes,
  { random = Math.random, history = [], now = Date.now() }: {
    random?: () => number; history?: readonly PracticeRecency[]; now?: number;
  } = {}): PracticeSessionItem[] {
  const selected: PracticeSessionItem[] = [];
  const target = minutes * 60;
  let total = 0;
  const fixed = candidates.filter(item => item.fixed && item.sourceType === "piece")
    .filter((item, index, items) => items.findIndex(other => other.id === item.id) === index).slice(0, 2);
  const reservedSeconds = fixed.reduce((sum, item) => sum + item.suggestedDurationSeconds, 0);
  const eligible = (item: PracticeSessionItem) => !selected.some(previous =>
    previous.id === item.id || previous.sourceId === item.sourceId ||
    (previous.practiceSectionId && previous.practiceSectionId === item.practiceSectionId)) &&
    selected.filter(previous => previous.sourceType === item.sourceType).length <
      (item.sourceType === "assignment" || (item.sourceType === "piece" && !candidates.some(candidate => ["assignment", "passage", "exercise"].includes(candidate.sourceType))) ? 2 : 1) &&
    total + item.suggestedDurationSeconds <= target + SESSION_DEFAULTS.toleranceSeconds;
  const pick = (pool: readonly PracticeSessionItem[]) => {
    if (!pool.length) return;
    const weights = pool.map(item => selectionWeight(item, history, now) /
      (selected.some(previous => previous.pieceId && previous.pieceId === item.pieceId) ? 2 : 1));
    let threshold = Math.max(0, Math.min(0.999999, random())) * weights.reduce((a, b) => a + b, 0);
    const item = pool[weights.findIndex(weight => (threshold -= weight) < 0)] ?? pool[0];
    selected.push(item);
    total += item.suggestedDurationSeconds;
  };
  pick(candidates.filter(item => eligible(item) && item.sourceType === "warmup" &&
    item.suggestedDurationSeconds + reservedSeconds <= target + SESSION_DEFAULTS.toleranceSeconds));
  for (const item of fixed) {
    if (total + item.suggestedDurationSeconds > target + SESSION_DEFAULTS.toleranceSeconds) continue;
    selected.push(item);
    total += item.suggestedDurationSeconds;
  }
  pick(candidates.filter(item => eligible(item) && item.sourceType === "assignment"));
  while (total < target - 60 && selected.length < SESSION_DEFAULTS.maxItems) {
    const pool = candidates.filter(eligible);
    if (!pool.length) break;
    // Concrete practice always precedes optional theory. Warmups cannot fill a session.
    const practical = pool.filter(item => item.sourceType !== "theory" && item.sourceType !== "warmup");
    pick(practical.length ? practical : pool.filter(item => item.sourceType === "theory"));
    if (!practical.length && !pool.some(item => item.sourceType === "theory")) break;
  }
  return selected;
}
export type SessionPosition = { index: number; ended: boolean; outcomes: string };
export function advanceSession(state: SessionPosition, action: "previous" | "next" | "skip" | "end" | "continue", count: number): SessionPosition {
  if (action === "end") return { ...state, ended: true };
  if (action === "continue") return { ...state, ended: false };
  if (action === "previous") return { ...state, ended: false, index: Math.max(0, state.index - 1) };
  const outcomes = state.outcomes.padEnd(count, "-").split("");
  outcomes[state.index] = action === "skip" ? "s" : "c";
  return { outcomes: outcomes.join(""), index: Math.min(count - 1, state.index + 1), ended: state.index + 1 >= count };
}
export function readSessionPosition(params: URLSearchParams, count: number): SessionPosition {
  const index = Number(params.get("index") ?? 0);
  return { index: Number.isInteger(index) ? Math.max(0, Math.min(count - 1, index)) : 0,
    ended: params.get("ended") === "1", outcomes: (params.get("outcomes") ?? "").replace(/[^cs-]/g, "").slice(0, count) };
}
export function sessionQuery(ids: readonly string[], state: SessionPosition): string {
  return new URLSearchParams({ items: ids.join(","), index: String(state.index), outcomes: state.outcomes, ended: state.ended ? "1" : "0" }).toString();
}
