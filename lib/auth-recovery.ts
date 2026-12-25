export { getSafeInternalPath } from "@/lib/internal-destination";

const RECOVERY_LINK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const PASSWORD_RECOVERY_COOKIE = "password-recovery-user";
export const PASSWORD_RECOVERY_PROOF_COOKIE = "password-recovery-proof";
export const PASSWORD_RECOVERY_DESTINATION_COOKIE =
  "password-recovery-destination";
export const PASSWORD_RECOVERY_INTENT_PARAMETER = "recovery_intent";
export const PASSWORD_RECOVERY_COOKIE_MAX_AGE = 15 * 60;
export const RESET_PASSWORD_PATH = "/reset-password";

export function hasRecentRecoveryRequest(
  recoverySentAt: string | null | undefined,
  now = Date.now(),
) {
  if (!recoverySentAt) {
    return false;
  }

  const sentAt = Date.parse(recoverySentAt);

  return (
    Number.isFinite(sentAt) &&
    sentAt <= now + 60_000 &&
    now - sentAt <= RECOVERY_LINK_MAX_AGE_MS
  );
}
