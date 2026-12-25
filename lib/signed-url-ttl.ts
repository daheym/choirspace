import "server-only";

import { getCurrentUserAndProfile } from "@/lib/auth";
import type { ChoirContext } from "@/lib/access/choir-context";

export const DEFAULT_SIGNED_URL_TTL_SECONDS = 60 * 60;

export function signedUrlTtlForChoirContext(
  choirContext: Pick<
    ChoirContext,
    "role" | "status" | "guestAccessExpiresAt"
  > | null,
  nowMs = Date.now(),
) {
  if (choirContext?.role !== "guest") {
    return DEFAULT_SIGNED_URL_TTL_SECONDS;
  }

  if (choirContext.status !== "active") {
    return 0;
  }

  if (!choirContext.guestAccessExpiresAt) {
    return DEFAULT_SIGNED_URL_TTL_SECONDS;
  }

  const expiresAtMs = new Date(choirContext.guestAccessExpiresAt).getTime();

  if (!Number.isFinite(expiresAtMs)) {
    return 0;
  }

  return Math.max(
    0,
    Math.min(
      DEFAULT_SIGNED_URL_TTL_SECONDS,
      Math.floor((expiresAtMs - nowMs) / 1000),
    ),
  );
}

export async function getPrivateAssetSignedUrlTtl(
  explicitChoirContext?: Pick<
    ChoirContext,
    "role" | "status" | "guestAccessExpiresAt"
  >,
) {
  if (explicitChoirContext) {
    return signedUrlTtlForChoirContext(explicitChoirContext);
  }

  const { choirContext } = await getCurrentUserAndProfile();

  return signedUrlTtlForChoirContext(choirContext);
}
