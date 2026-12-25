import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import "server-only";

import { notFound, redirect } from "next/navigation";
import { getSafeAuthenticationDestination } from "@/lib/internal-destination";
import { createClient } from "@/lib/supabase/server";
import {
  resolveOrganizationAccess,
  ChoirContextError,
  type ChoirContext,
} from "@/lib/access/organization-access";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { buildEnsembleRehearsalsPath } from "@/lib/access/ensemble-route";
import {
  buildLegacyMemberDestination,
} from "@/lib/access/legacy-member-destination";

export {
  buildLegacyMemberDestination,
  isLegacyMemberRoutePathname,
} from "@/lib/access/legacy-member-destination";

export type LegacyMemberRouteContext = Readonly<{
  organizationId: string;
  supabase: Awaited<ReturnType<typeof createClient>>;
  choirContext: ChoirContext;
}>;

export async function resolveLegacyMemberRouteContext(
  legacyDestination = "/",
): Promise<
  LegacyMemberRouteContext
> {
  const parsed = getSafeAuthenticationDestination(legacyDestination, "");
  if (!parsed.accepted) notFound();
  try {
    const choirContext = await resolveOrganizationAccess(ORGANIZATION_SETTINGS_ID);
    return Object.freeze({
      organizationId: choirContext.organizationId,
      supabase: await createClient(),
      choirContext,
    });
  } catch (error) {
    if (error instanceof ChoirContextError) {
      redirect("/");
    }

    throw error;
  }
}

export async function redirectLegacyMemberRoute(
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
  legacySegments: readonly string[] = segments,
): Promise<never> {
  const legacyDestination = buildLegacyMemberDestination(
    legacySegments,
    searchParams,
  );
  const context = await resolveLegacyMemberRouteContext(legacyDestination);
  if (segments[0] === "rehearsals") {
    const { data: ensemble } = await context.supabase
      .from("ensembles")
      .select("id")
      .eq("status", "active")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!ensemble) {
      notFound();
    }

    redirect(
      buildEnsembleRehearsalsPath(
        context.organizationId,
        ensemble.id,
        segments.slice(1),
        searchParams,
      ),
    );
  }

  redirect(
    buildOrganizationScopedPath(
      context.organizationId,
      segments,
      searchParams,
    ),
  );
}
