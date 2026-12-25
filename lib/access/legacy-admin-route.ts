import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import "server-only";

import { notFound, redirect } from "next/navigation";
import { getSafeAuthenticationDestination } from "@/lib/internal-destination";
import {
  AdminRouteContextError,
  getAdminRouteContext,
  type AdminRouteContext,
} from "@/lib/access/admin-route-context";
import {
  buildLegacyAdminDestination,
  isLegacyAdminRoutePathname,
} from "@/lib/access/legacy-admin-destination";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { buildEnsembleAdminRehearsalsPath } from "@/lib/access/ensemble-route";

type LegacySearchParams = Record<string, string | string[] | undefined>;

const memberStatuses = new Set([
  "all",
  "active",
  "guests",
  "pending",
  "invitations",
  "inactive",
  "denied",
]);
const retentionFeedbackKeys = [
  "saved",
  "cleaned",
  "archived_rehearsals",
  "archived_calendar_events",
  "hidden_rehearsals",
  "hidden_calendar_events",
  "deleted",
  "deleted_rehearsals",
  "deleted_calendar_events",
] as const;

export { isLegacyAdminRoutePathname } from "@/lib/access/legacy-admin-destination";

export async function redirectLegacyAdminRoute(
  legacySegments: readonly string[],
  rawSearchParams: LegacySearchParams = {},
): Promise<never> {
  const mapped = mapLegacyAdminRoute(legacySegments, rawSearchParams);
  let legacyDestination: string;
  try {
    legacyDestination = buildLegacyAdminDestination(
      legacySegments,
      mapped.searchParams,
    );
  } catch (error) {
    if (error instanceof TypeError) {
      notFound();
    }
    throw error;
  }
  const context = await resolveLegacyAdminRouteContext(legacyDestination);
  if (legacySegments[0] === "rehearsals") {
    const rehearsalId =
      legacySegments[1] && legacySegments[1] !== "new"
        ? legacySegments[1]
        : null;
    const ensembleQuery = rehearsalId
      ? context.supabase
          .from("rehearsals")
          .select("ensemble_id")
          .eq("id", rehearsalId)
          .maybeSingle()
      : context.supabase
          .from("ensembles")
          .select("id")
          .eq("status", "active")
          .order("sort_order", { ascending: true })
          .order("name", { ascending: true })
          .order("id", { ascending: true })
          .limit(1)
          .maybeSingle();
    const { data } = await ensembleQuery;
    const ensembleId = data && "ensemble_id" in data ? data.ensemble_id : data?.id;

    if (!data || !ensembleId) {
      notFound();
    }

    redirect(
      buildEnsembleAdminRehearsalsPath(
        context.organizationId,
        ensembleId,
        legacySegments.slice(1),
        mapped.searchParams,
      ),
    );
  }

  const canonicalSegments = await mapped.resolveCanonicalSegments(context);

  redirect(
    buildOrganizationScopedPath(
      context.organizationId,
      canonicalSegments,
      mapped.searchParams,
    ),
  );
}

export async function resolveLegacyAdminRouteContext(
  legacyDestination: string,
): Promise<AdminRouteContext> {
  const parsedDestination = getSafeAuthenticationDestination(
    legacyDestination,
    "",
  );
  if (
    !parsedDestination.accepted ||
    parsedDestination.kind !== "legacy" ||
    !isLegacyAdminRoutePathname(parsedDestination.pathname)
  ) {
    notFound();
  }

  try {
    return await getAdminRouteContext(ORGANIZATION_SETTINGS_ID);
  } catch (error) {
    if (error instanceof AdminRouteContextError) {
      notFound();
    }
    throw error;
  }
}

type LegacyAdminMapping = Readonly<{
  resolveCanonicalSegments: (
    context: AdminRouteContext,
  ) => Promise<readonly string[]>;
  searchParams?: URLSearchParams;
}>;

function mapLegacyAdminRoute(
  segments: readonly string[],
  rawSearchParams: LegacySearchParams,
): LegacyAdminMapping {
  const path = segments.join("/");
  const staticTarget = staticAdminTarget(path);
  if (staticTarget) {
    return {
      resolveCanonicalSegments: async () => staticTarget,
      searchParams: supportedSearchParams(path, rawSearchParams),
    };
  }

  if (segments[0] === "pieces" && segments[1]) {
    const pieceId = segments[1];
    if (segments.length === 2) {
      return pieceSlugMapping(pieceId, ["admin", "pieces"]);
    }
    if (segments.length === 3 && segments[2] === "measure-map") {
      return pieceSlugMapping(pieceId, ["admin", "pieces"], ["measure-map"]);
    }
    if (segments.length === 3 && segments[2] === "preview") {
      return pieceSlugMapping(
        pieceId,
        ["admin", "pieces"],
        ["preview"],
        supportedSearchParams(path, rawSearchParams),
      );
    }
    if (
      segments.length === 4 &&
      segments[2] === "preview" &&
      segments[3] === "interactive"
    ) {
      return pieceSlugMapping(pieceId, ["admin", "pieces"], [
        "preview",
        "interactive",
      ]);
    }
    if (
      segments.length === 6 &&
      segments[2] === "preview" &&
      segments[3] === "files" &&
      segments[4] &&
      segments[5] === "preview"
    ) {
      return pieceSlugMapping(pieceId, ["admin", "pieces"], [
        "files",
        segments[4],
        "preview",
      ]);
    }
  }

  if (segments.length === 2 && segments[0] === "learning") {
    return {
      resolveCanonicalSegments: async (context) => [
        "admin",
        "learning",
        await translateIdToSlug(context, "learning_resources", segments[1]),
      ],
    };
  }

  const unchangedDynamic = unchangedDynamicTarget(segments);
  if (unchangedDynamic) {
    return { resolveCanonicalSegments: async () => unchangedDynamic };
  }

  notFound();
}

function staticAdminTarget(path: string): readonly string[] | null {
  const targets: Record<string, readonly string[]> = {
    "": ["admin"],
    account: ["admin", "account"],
    calendar: ["admin", "calendar"],
    "calendar/batch": ["admin", "calendar", "batch"],
    "calendar/new": ["admin", "calendar", "new"],
    "calendar/retention": ["admin", "calendar", "retention"],
    "calendar-events": ["admin", "calendar"],
    "calendar-events/batch": ["admin", "calendar", "batch"],
    "calendar-events/new": ["admin", "calendar", "new"],
    "calendar-retention": ["admin", "calendar", "retention"],
    concerts: ["admin", "concerts"],
    "concerts/new": ["admin", "concerts", "new"],
    learning: ["admin", "learning"],
    "learning/new": ["admin", "learning", "new"],
    members: ["admin", "members"],
    "members/create": ["admin", "members", "create"],
    "members/create-guest": ["admin", "members", "create-guest"],
    "members/invite": ["admin", "members", "invite"],
    pieces: ["admin", "pieces"],
    "pieces/new": ["admin", "pieces", "new"],
    practice: ["admin", "practice"],
    "practice/new": ["admin", "practice", "new"],
    projects: ["admin", "concerts"],
    "projects/new": ["admin", "concerts", "new"],
    recordings: ["admin", "recordings"],
    "recordings/new": ["admin", "recordings", "new"],
    rehearsals: ["admin", "rehearsals"],
    "rehearsals/new": ["admin", "rehearsals", "new"],
    settings: ["admin", "settings"],
    "theme-preview": ["admin", "settings"],
  };
  return targets[path] ?? null;
}

function unchangedDynamicTarget(
  segments: readonly string[],
): readonly string[] | null {
  if (segments.length === 2 && segments[1]) {
    const [section, id] = segments;
    if (section === "calendar" || section === "calendar-events") {
      return ["admin", "calendar", id];
    }
    if (section === "concerts" || section === "projects") {
      return ["admin", "concerts", id];
    }
    if (section === "practice") {
      return ["admin", "practice", "assignments", id];
    }
    if (section === "recordings" || section === "rehearsals") {
      return ["admin", section, id];
    }
  }

  if (
    segments.length === 3 &&
    segments[0] === "rehearsals" &&
    segments[1] &&
    segments[2] === "archive-notes"
  ) {
    return ["admin", "rehearsals", segments[1], "archive-notes"];
  }

  return null;
}

function pieceSlugMapping(
  pieceId: string,
  prefix: readonly string[],
  suffix: readonly string[] = [],
  searchParams?: URLSearchParams,
): LegacyAdminMapping {
  return {
    resolveCanonicalSegments: async (context) => [
      ...prefix,
      await translateIdToSlug(context, "pieces", pieceId),
      ...suffix,
    ],
    searchParams,
  };
}

async function translateIdToSlug(
  context: AdminRouteContext,
  table: "learning_resources" | "pieces",
  id: string,
) {
  const { data, error } = await context.supabase
    .from(table)
    .select("id, slug")
    .eq("id", id)
    .maybeSingle();

  if (
    error ||
    !data ||
    data.id !== id ||
    !data.slug
  ) {
    notFound();
  }

  return data.slug;
}

function supportedSearchParams(
  path: string,
  rawSearchParams: LegacySearchParams,
) {
  const result = new URLSearchParams();

  if (path === "members") {
    const status = singleValue(rawSearchParams.status);
    if (status && memberStatuses.has(status)) {
      result.set("status", status);
    }
  } else if (path === "practice/new") {
    appendSafeValue(result, "piece_id", rawSearchParams.piece_id);
  } else if (path === "recordings/new") {
    appendSafeValue(result, "project_id", rawSearchParams.project_id);
  } else if (path === "calendar/retention" || path === "calendar-retention") {
    for (const key of retentionFeedbackKeys) {
      appendSafeValue(result, key, rawSearchParams[key]);
    }
  } else if (/^pieces\/[^/]+\/preview$/u.test(path)) {
    const playbacks = singleValue(rawSearchParams.playbacks);
    if (playbacks === "my" || playbacks === "all") {
      result.set("playbacks", playbacks);
    }
  }

  return result.size > 0 ? result : undefined;
}

function appendSafeValue(
  target: URLSearchParams,
  key: string,
  rawValue: string | string[] | undefined,
) {
  const value = singleValue(rawValue);
  if (
    value &&
    value.length <= 256 &&
    !/[\u0000-\u001f\u007f]/u.test(value)
  ) {
    target.set(key, value);
  }
}

function singleValue(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}
