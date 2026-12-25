export type AutomaticWarmupDirection = "up" | "down";
export type WarmupDirection = -1 | 1;

export const defaultWarmupPassCount = 5;
export const minWarmupPassCount = 2;
export const maxWarmupPassCount = 24;

export function warmupDirectionValue(
  direction: AutomaticWarmupDirection,
): WarmupDirection {
  return direction === "down" ? -1 : 1;
}

export function isWarmupPassCountValid(value: string | number) {
  const count = Number(value);

  return (
    Number.isInteger(count) &&
    count >= minWarmupPassCount &&
    count <= maxWarmupPassCount
  );
}

export function normalizeWarmupPassCount(
  value: string | number,
  fallback = defaultWarmupPassCount,
) {
  if (value === "") {
    return fallback;
  }

  const count = Number(value);

  if (!Number.isFinite(count)) {
    return fallback;
  }

  return Math.min(
    maxWarmupPassCount,
    Math.max(minWarmupPassCount, Math.trunc(count)),
  );
}
