"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  resolveOrganizationAccess,
  ChoirContextError,
  type ChoirContext,
} from "@/lib/access/organization-access";
import {
  buildOrganizationScopedPath,
  parseOrganizationRouteId,
} from "@/lib/access/organization-route";
import { assertWritesEnabled } from "@/lib/write-freeze";

export type ScopedProfileMutationResult = Readonly<
  | {
      ok: true;
      displayName: string;
    }
  | {
      ok: false;
      error:
        | "display_name_required"
        | "display_name_too_long"
        | "profile_mutation_failed";
    }
>;

const mutationFailed = Object.freeze({
  ok: false,
  error: "profile_mutation_failed",
} as const);

export async function updateScopedProfilePresentationAction(
  organizationId: string,
  input: unknown,
): Promise<ScopedProfileMutationResult> {
  assertWritesEnabled();

  if (typeof organizationId !== "string") {
    return mutationFailed;
  }

  const parsedOrganizationId = parseOrganizationRouteId(organizationId);
  if (!parsedOrganizationId.ok) {
    return mutationFailed;
  }

  const parsedInput = parseScopedProfileInput(input);
  if (!parsedInput.ok) {
    return parsedInput.result;
  }

  let choirContext: ChoirContext;
  try {
    choirContext = await resolveOrganizationAccess(
      parsedOrganizationId.organizationId,
    );
  } catch (error) {
    if (error instanceof ChoirContextError) {
      return mutationFailed;
    }
    throw error;
  }

  if (choirContext.organizationId !== parsedOrganizationId.organizationId) {
    return mutationFailed;
  }

  const supabase = await createClient();
  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims();

  if (
    claimsError ||
    !claimsData?.claims.sub ||
    claimsData.claims.sub !== choirContext.userId
  ) {
    return mutationFailed;
  }

  const { data, error } = await supabase
    .rpc("update_profile_display_name", {
      target_membership_id: choirContext.membershipId,
      target_display_name: parsedInput.displayName,
    })
    .maybeSingle();

  if (
    error ||
    !data ||
    data.display_name !== parsedInput.displayName
  ) {
    if (error) {
      console.error("Failed to update scoped Profile presentation.", {
        code: error.code,
        message: error.message,
      });
    }
    return mutationFailed;
  }

  revalidatePath(
    buildOrganizationScopedPath(parsedOrganizationId.organizationId),
  );
  revalidatePath(
    buildOrganizationScopedPath(parsedOrganizationId.organizationId, [
      "profile",
    ]),
  );

  return Object.freeze({
    ok: true,
    displayName: data.display_name,
  });
}

type ParsedProfileInput = Readonly<{
  ok: true;
  displayName: string;
}>;

function parseScopedProfileInput(
  input: unknown,
):
  | ParsedProfileInput
  | Readonly<{ ok: false; result: ScopedProfileMutationResult }> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, result: mutationFailed };
  }

  const prototype = Object.getPrototypeOf(input);
  const keys = Object.keys(input);
  if (
    (prototype !== Object.prototype && prototype !== null) ||
    keys.some((key) => key !== "displayName")
  ) {
    return { ok: false, result: mutationFailed };
  }

  const submitted = input as Record<string, unknown>;
  if (typeof submitted.displayName !== "string") {
    return {
      ok: false,
      result: { ok: false, error: "display_name_required" },
    };
  }

  const displayName = submitted.displayName.trim();
  if (!displayName) {
    return {
      ok: false,
      result: { ok: false, error: "display_name_required" },
    };
  }

  if (Array.from(displayName).length > 120) {
    return {
      ok: false,
      result: { ok: false, error: "display_name_too_long" },
    };
  }

  return {
    ok: true,
    displayName,
  };
}
