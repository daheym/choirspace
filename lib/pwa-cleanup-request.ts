import "server-only";

import { cookies } from "next/headers";
import { pwaPrivateCleanupRequiredCookieName } from "@/lib/pwa";

export const pwaPrivateCleanupRequestCookieOptions = {
  httpOnly: false,
  maxAge: 24 * 60 * 60,
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
} as const;

type PrivatePwaCleanupCookieWriter = Readonly<{
  set: (
    name: string,
    value: string,
    options: typeof pwaPrivateCleanupRequestCookieOptions,
  ) => void;
}>;

export function markPrivatePwaCleanupRequested(
  cookieWriter: PrivatePwaCleanupCookieWriter,
) {
  cookieWriter.set(
    pwaPrivateCleanupRequiredCookieName,
    "1",
    pwaPrivateCleanupRequestCookieOptions,
  );
}

/**
 * Server redirects cannot clear browser storage themselves. Mark the next
 * rendered page so PwaSessionBoundary performs the same private-data cleanup
 * as an interactive logout, including its retry marker on partial failure.
 */
export async function requestPrivatePwaCleanup() {
  const cookieStore = await cookies();
  markPrivatePwaCleanupRequested(cookieStore);
}
