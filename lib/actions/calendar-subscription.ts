"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  decryptCalendarSubscriptionToken,
  encryptCalendarSubscriptionToken,
  generateCalendarSubscriptionToken,
  hashCalendarSubscriptionToken,
} from "@/lib/calendar-subscriptions/crypto";
import {
  readCalendarSubscriptionRecord,
  revokeCalendarSubscriptionRecord,
  saveCalendarSubscriptionRecord,
} from "@/lib/calendar-subscriptions/repository";
import { buildCalendarSubscriptionUrls } from "@/lib/calendar-subscriptions/urls";
import {
  resolveOrganizationAccess,
  ChoirContextError,
} from "@/lib/access/organization-access";
import {
  buildOrganizationScopedPath,
  parseOrganizationRouteId,
} from "@/lib/access/organization-route";
import { assertWritesEnabled } from "@/lib/write-freeze";

export type CalendarSubscriptionActionResult = Readonly<
  | {
      ok: true;
      active: true;
      httpsUrl: string;
      webcalUrl: string;
      createdAt: string;
      lastRotatedAt: string;
    }
  | {
      ok: true;
      active: false;
    }
  | {
      ok: false;
      error: "not_available" | "operation_failed";
    }
>;

const unavailable = Object.freeze({
  ok: false,
  error: "not_available",
} as const);
const failed = Object.freeze({
  ok: false,
  error: "operation_failed",
} as const);

export async function createCalendarSubscriptionAction(
  organizationId: string,
): Promise<CalendarSubscriptionActionResult> {
  assertWritesEnabled();
  const context = await resolveEligibleContext(organizationId);
  if (!context) return unavailable;

  try {
    const token = generateCalendarSubscriptionToken();
    const saved = await saveCalendarSubscriptionRecord({
      membershipId: context.membershipId,
      userId: context.userId,
      tokenHash: hashCalendarSubscriptionToken(token),
      tokenCiphertext: encryptCalendarSubscriptionToken(token),
    });
    revalidateProfile(context.organizationId);

    return Object.freeze({
      ok: true,
      active: true,
      ...buildCalendarSubscriptionUrls(token),
      createdAt: saved.created_at,
      lastRotatedAt: saved.last_rotated_at,
    });
  } catch (error) {
    reportCalendarSubscriptionActionError("create", error);
    return failed;
  }
}

export async function revealCalendarSubscriptionAction(
  organizationId: string,
): Promise<CalendarSubscriptionActionResult> {
  const context = await resolveEligibleContext(organizationId);
  if (!context) return unavailable;

  try {
    const record = await readCalendarSubscriptionRecord(
      await createClient(),
      context.membershipId,
    );
    if (!record) {
      return Object.freeze({ ok: true, active: false });
    }

    const token = decryptCalendarSubscriptionToken(record.token_ciphertext);
    return Object.freeze({
      ok: true,
      active: true,
      ...buildCalendarSubscriptionUrls(token),
      createdAt: record.created_at,
      lastRotatedAt: record.last_rotated_at,
    });
  } catch (error) {
    reportCalendarSubscriptionActionError("reveal", error);
    return failed;
  }
}

export async function revokeCalendarSubscriptionAction(
  organizationId: string,
): Promise<CalendarSubscriptionActionResult> {
  assertWritesEnabled();
  const context = await resolveEligibleContext(organizationId);
  if (!context) return unavailable;

  try {
    await revokeCalendarSubscriptionRecord(
      await createClient(),
      context.membershipId,
    );
    revalidateProfile(context.organizationId);
    return Object.freeze({ ok: true, active: false });
  } catch (error) {
    reportCalendarSubscriptionActionError("revoke", error);
    return failed;
  }
}

async function resolveEligibleContext(organizationId: string) {
  const parsed = parseOrganizationRouteId(organizationId);
  if (!parsed.ok) return null;

  try {
    const context = await resolveOrganizationAccess(parsed.organizationId);
    if (
      context.organizationId !== parsed.organizationId ||
      context.role === "guest"
    ) {
      return null;
    }
    return context;
  } catch (error) {
    if (error instanceof ChoirContextError) return null;
    throw error;
  }
}

function revalidateProfile(organizationId: string) {
  revalidatePath(
    buildOrganizationScopedPath(organizationId, ["profile"]),
  );
}

function reportCalendarSubscriptionActionError(
  operation: "create" | "reveal" | "revoke",
  error: unknown,
) {
  const code =
    error && typeof error === "object" && "code" in error
      ? String(error.code)
      : "unknown";
  console.error("Calendar subscription action failed.", { code, operation });
}
