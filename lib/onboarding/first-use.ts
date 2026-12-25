// Product setup versions, deliberately independent from software releases.
export const CURRENT_ACCOUNT_ONBOARDING_VERSION = 1;

export function needsOnboarding(stored: unknown, current: number) {
  return !Number.isInteger(stored) || (stored as number) < current;
}

export function accountSetupStep(stored: unknown) {
  return needsOnboarding(stored, CURRENT_ACCOUNT_ONBOARDING_VERSION)
    ? "language" as const
    : "done" as const;
}
