import { selectionWeight, type PracticeRecency, type PracticeSessionItem, type SessionPosition, sessionQuery } from "./session";
import type { GuidedPracticeSettings } from "./session-settings";
import { cardCandidates, enabledFlowSlots, type PracticeCard } from "./session-card-settings";

export function scaleFlowSeconds(seconds: readonly number[], minutes: number): number[] {
  const total = seconds.reduce((sum, value) => sum + value, 0);
  if (!total) return [];
  // Round each suggestion independently; do not force the total back to the
  // requested length. Keep even a very short part at a useful nonzero interval.
  const increment = 15;
  return seconds.map(value => Math.max(increment, Math.round(value * minutes * 60 / total / increment) * increment));
}

export function flowFingerprint(settings: GuidedPracticeSettings): string {
  // A change detector only; authorization always revalidates every source.
  let hash = 2166136261;
  for (const char of JSON.stringify(settings)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16);
}

const overlaps = (a: PracticeSessionItem, b: PracticeSessionItem) => a.id === b.id || a.sourceId === b.sourceId ||
  Boolean(a.practiceSectionId && a.practiceSectionId === b.practiceSectionId);

export function generatePracticeFlow(candidates: readonly PracticeSessionItem[], settings: GuidedPracticeSettings, minutes: number,
  { history = [], now = Date.now(), random = Math.random, restored, adminPreview = false }: {
    history?: readonly PracticeRecency[]; now?: number; random?: () => number; restored?: Map<string, string>; adminPreview?: boolean;
  } = {}): PracticeSessionItem[] {
  if ((settings.version !== 2 && settings.version !== 3) || !settings.allowedMinutes?.includes(minutes)) return [];
  const slots = enabledFlowSlots(settings, minutes);
  const pools = new Map(slots.map(slot => [slot.id, "mode" in slot ? cardCandidates(candidates, slot as PracticeCard, now, adminPreview) : candidates.filter(item => item.sourceType === slot.sourceType)]));
  const pins = new Map(slots.flatMap(slot => {
    const sourceId = "mode" in slot ? (slot.mode === "selected" && slot.sourceIds.length === 1 ? slot.sourceIds[0] : null) : slot.sourceId;
    const item = pools.get(slot.id)!.find(item => item.sourceId === sourceId);
    return item ? [[slot.id, item] as const] : [];
  }));
  const reserved = [...pins.values()];
  const selected: PracticeSessionItem[] = [];
  for (const slot of slots) {
    const start = selected.length;
    const count = "itemCount" in slot ? slot.itemCount : 1;
    for (let index = 0; index < count; index++) {
      const occurrenceId = index === 0 ? slot.id : `${slot.id}:${index + 1}`;
      let item = index === 0 ? pins.get(slot.id) : undefined;
      if (!item) {
        const pool = pools.get(slot.id)!.filter(candidate =>
          ![...reserved, ...selected].some(previous => overlaps(previous, candidate)));
        if (restored) item = pool.find(candidate => candidate.id === restored.get(occurrenceId)) ?? pool[0];
        else if (pool.length) {
          const weights = pool.map(candidate => selectionWeight(candidate, settings.preferVariety ? history : [], now) /
            (selected.some(previous => previous.pieceId && previous.pieceId === candidate.pieceId) ? 2 : 1));
          let threshold = Math.max(0, Math.min(0.999999, random())) * weights.reduce((sum, value) => sum + value, 0);
          item = pool[weights.findIndex(weight => (threshold -= weight) < 0)] ?? pool[0];
        }
      }
      if (!item) break;
      selected.push({ ...item, occurrenceId, suggestedDurationSeconds: slot.suggestedSeconds });
    }
    // Each card retains its weight even when fewer than the requested items exist.
    const actualCount = selected.length - start;
    for (let index = start; index < selected.length; index++) {
      selected[index].suggestedDurationSeconds = slot.suggestedSeconds / actualCount;
    }
  }
  const seconds = scaleFlowSeconds(selected.map(item => item.suggestedDurationSeconds), minutes);
  return selected.map((item, index) => ({ ...item, suggestedDurationSeconds: seconds[index] }));
}

export type PracticeFlowState = { minutes: number; fingerprint: string };
export function flowSessionQuery(items: readonly PracticeSessionItem[], state: SessionPosition, flow: PracticeFlowState): string {
  const query = new URLSearchParams(sessionQuery([], state));
  query.delete("items");
  query.set("flow", "2");
  query.set("minutes", String(flow.minutes));
  query.set("configuration", flow.fingerprint);
  query.set("steps", JSON.stringify(items.map(item => [item.occurrenceId, item.id])));
  return query.toString();
}

export function restorePracticeFlow(query: URLSearchParams, candidates: readonly PracticeSessionItem[], settings: GuidedPracticeSettings): PracticeSessionItem[] | null {
  if (query.get("flow") !== "2" || query.get("configuration") !== flowFingerprint(settings)) return null;
  const minutes = Number(query.get("minutes"));
  if (!settings.allowedMinutes?.includes(minutes)) return null;
  const raw = query.get("steps") ?? "";
  const maxSteps = enabledFlowSlots(settings, minutes).reduce((sum, slot) => sum + ("itemCount" in slot ? slot.itemCount : 1), 0);
  if (raw.length > Math.max(8192, maxSteps * 250 + 2)) return null;
  try {
    const steps: unknown = JSON.parse(raw);
    if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps || !steps.every(step => Array.isArray(step) && step.length === 2 &&
      step.every(value => typeof value === "string" && value.length <= 120)) || new Set(steps.map(step => step[0])).size !== steps.length) return null;
    const result = generatePracticeFlow(candidates, settings, minutes, { restored: new Map(steps) });
    return JSON.stringify(result.map(item => [item.occurrenceId, item.id])) === raw ? result : null;
  } catch { return null; }
}
