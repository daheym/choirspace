import type { MeasureMapEntry } from "@/lib/measure-maps";

export type LoopSource = "quick" | "bars";

export type PlayerLoopState = {
  startTime: number | null;
  endTime: number | null;
  enabled: boolean;
  source: LoopSource | null;
  startBar: number | null;
  endBar: number | null;
  startOccurrence: number | null;
  endOccurrence: number | null;
};

export function createInitialLoopState(
  startTime: number | null,
  endTime: number | null,
): PlayerLoopState {
  const state = {
    startTime: finiteTimeOrNull(startTime),
    endTime: finiteTimeOrNull(endTime),
    enabled: false,
    source: startTime !== null || endTime !== null ? ("quick" as const) : null,
    startBar: null,
    endBar: null,
    startOccurrence: null,
    endOccurrence: null,
  };

  return {
    ...state,
    enabled: hasValidLoop(state),
  };
}

export function hasLoopData(state: PlayerLoopState) {
  return (
    state.startTime !== null ||
    state.endTime !== null ||
    state.startBar !== null ||
    state.endBar !== null
  );
}

export function hasValidLoop(state: Pick<PlayerLoopState, "startTime" | "endTime">) {
  return (
    state.startTime !== null &&
    state.endTime !== null &&
    Number.isFinite(state.startTime) &&
    Number.isFinite(state.endTime) &&
    state.endTime > state.startTime
  );
}

export function isLoopActive(state: PlayerLoopState) {
  return state.enabled && hasValidLoop(state);
}

export function stopTargetTime(state: PlayerLoopState) {
  return isLoopActive(state) && state.startTime !== null ? state.startTime : 0;
}

export function shouldBypassLoopAfterSeek(
  state: PlayerLoopState,
  targetTime: number,
) {
  return (
    isLoopActive(state) &&
    state.endTime !== null &&
    Number.isFinite(targetTime) &&
    targetTime > state.endTime
  );
}

export function setPlayerLoopEnabled(
  state: PlayerLoopState,
  enabled: boolean,
): PlayerLoopState {
  return {
    ...state,
    enabled: enabled && hasValidLoop(state),
  };
}

export function advanceLoopControl(
  state: PlayerLoopState,
  panelOpen: boolean,
): { state: PlayerLoopState; panelOpen: boolean } {
  if (isLoopActive(state) && panelOpen) {
    return { state, panelOpen: false };
  }

  if (isLoopActive(state)) {
    return {
      state: setPlayerLoopEnabled(state, false),
      panelOpen: false,
    };
  }

  if (panelOpen) {
    return {
      state: setPlayerLoopEnabled(state, false),
      panelOpen: false,
    };
  }

  return {
    state: setPlayerLoopEnabled(state, true),
    panelOpen: true,
  };
}

export function setQuickLoopStart(
  state: PlayerLoopState,
  startTime: number,
): PlayerLoopState {
  const nextStart = finiteTimeOrNull(startTime);
  if (nextStart === null) {
    return state;
  }

  const nextEnd =
    state.endTime !== null && state.endTime > nextStart ? state.endTime : null;

  return {
    startTime: nextStart,
    endTime: nextEnd,
    enabled: nextEnd !== null,
    source: "quick",
    startBar: null,
    endBar: null,
    startOccurrence: null,
    endOccurrence: null,
  };
}

export function setQuickLoopEnd(
  state: PlayerLoopState,
  endTime: number,
): { state: PlayerLoopState; valid: boolean } {
  const nextEnd = finiteTimeOrNull(endTime);
  if (
    state.startTime === null ||
    nextEnd === null ||
    nextEnd <= state.startTime
  ) {
    return { state, valid: false };
  }

  return {
    state: {
      startTime: state.startTime,
      endTime: nextEnd,
      enabled: true,
      source: "quick",
      startBar: null,
      endBar: null,
      startOccurrence: null,
      endOccurrence: null,
    },
    valid: true,
  };
}

export function createBarLoopState({
  startTime,
  endTime,
  startBar,
  endBar,
  startOccurrence = 1,
  endOccurrence = 1,
}: {
  startTime: number;
  endTime: number;
  startBar: number;
  endBar: number;
  startOccurrence?: number;
  endOccurrence?: number;
}): PlayerLoopState | null {
  const state = {
    startTime: finiteTimeOrNull(startTime),
    endTime: finiteTimeOrNull(endTime),
    enabled: true,
    source: "bars" as const,
    startBar,
    endBar,
    startOccurrence,
    endOccurrence,
  };

  return hasValidLoop(state) &&
    Number.isFinite(startBar) &&
    Number.isFinite(endBar) &&
    endBar >= startBar
    ? state
    : null;
}

export function clearPlayerLoop(): PlayerLoopState {
  return {
    startTime: null,
    endTime: null,
    enabled: false,
    source: null,
    startBar: null,
    endBar: null,
    startOccurrence: null,
    endOccurrence: null,
  };
}

export function hasValidMeasureMap(mapEntries: MeasureMapEntry[]) {
  return mapEntries.some(
    (entry) =>
      Number.isInteger(entry.playIndex) &&
      entry.playIndex > 0 &&
      Number.isInteger(entry.internalMeasure) &&
      entry.internalMeasure > 0 &&
      entry.startSeconds !== null &&
      entry.endSeconds !== null &&
      Number.isFinite(entry.startSeconds) &&
      Number.isFinite(entry.endSeconds) &&
      entry.endSeconds > entry.startSeconds,
  );
}

export function tempoPercentToPlaybackRate(tempoPercent: number) {
  return tempoPercent > 0 && Number.isFinite(tempoPercent)
    ? tempoPercent / 100
    : 1;
}

export function stepLoopBarValue(value: string, direction: 1 | -1) {
  const parsed = Number(value);
  const current =
    value.trim() && Number.isFinite(parsed) ? parsed : direction === 1 ? 0 : 2;
  const next = Math.max(1, current + direction);

  return String(next);
}

export function formatLoopBarReference(
  value: number,
  occurrence: number | null,
  repeated: boolean,
) {
  const bar = Number.isInteger(value) ? String(value) : value.toFixed(1);

  return `${bar}${repeated ? `[${occurrence ?? 1}]` : ""}`;
}

function finiteTimeOrNull(value: number | null) {
  return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
}
