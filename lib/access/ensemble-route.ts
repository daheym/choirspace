import {
  buildOrganizationScopedPath,
  parseOrganizationScopedPathname,
  parseOrganizationRouteId,
  serializeOrganizationRouteId,
  type CanonicalOrganizationRouteId,
} from "@/lib/access/organization-route";

const canonicalEnsembleRouteIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const nonCanonicalEnsembleRouteIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

declare const canonicalEnsembleRouteIdBrand: unique symbol;

export type CanonicalEnsembleRouteId = string & {
  readonly [canonicalEnsembleRouteIdBrand]: true;
};

export type EnsembleRouteIdParseResult =
  | Readonly<{
      ok: true;
      ensembleId: CanonicalEnsembleRouteId;
    }>
  | Readonly<{
      ok: false;
      reason: "malformed" | "noncanonical";
    }>;

export class EnsembleRouteIdError extends TypeError {
  constructor(readonly reason: "malformed" | "noncanonical") {
    super("A canonical Ensemble route ID is required.");
    this.name = "EnsembleRouteIdError";
  }
}

export function parseEnsembleRouteId(
  value: string,
): EnsembleRouteIdParseResult {
  if (canonicalEnsembleRouteIdPattern.test(value)) {
    return {
      ok: true,
      ensembleId: value as CanonicalEnsembleRouteId,
    };
  }

  const trimmed = value.trim();
  return {
    ok: false,
    reason: nonCanonicalEnsembleRouteIdPattern.test(trimmed)
      ? "noncanonical"
      : "malformed",
  };
}

export function serializeEnsembleRouteId(value: string) {
  const parsed = parseEnsembleRouteId(value);
  if (!parsed.ok) {
    throw new EnsembleRouteIdError(parsed.reason);
  }

  return parsed.ensembleId;
}

export function buildEnsembleRootPath(
  organizationId: string,
  ensembleId: string,
) {
  return buildEnsembleScopedPath(organizationId, ensembleId);
}

export function buildEnsembleScopedPath(
  organizationId: string,
  ensembleId: string,
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
) {
  return buildCanonicalEnsembleScopedPath(
    serializeOrganizationRouteId(organizationId),
    serializeEnsembleRouteId(ensembleId),
    segments,
    searchParams,
  );
}

export function buildEnsembleRehearsalsPath(
  organizationId: string,
  ensembleId: string,
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
) {
  return buildEnsembleScopedPath(
    organizationId,
    ensembleId,
    ["rehearsals", ...segments],
    searchParams,
  );
}

export function buildEnsemblePiecesPath(
  organizationId: string,
  ensembleId: string,
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
) {
  return buildEnsembleScopedPath(
    organizationId,
    ensembleId,
    ["pieces", ...segments],
    searchParams,
  );
}

export function buildEnsembleAdminRehearsalsPath(
  organizationId: string,
  ensembleId: string,
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
) {
  return buildEnsembleScopedPath(
    organizationId,
    ensembleId,
    ["admin", "rehearsals", ...segments],
    searchParams,
  );
}

export function buildEnsembleAdminPracticePath(
  organizationId: string,
  ensembleId: string,
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
) {
  return buildEnsembleScopedPath(
    organizationId,
    ensembleId,
    ["admin", "practice", ...segments],
    searchParams,
  );
}

export function buildEnsembleSettingsPath(
  organizationId: string,
  ensembleId: string,
) {
  return buildEnsembleScopedPath(organizationId, ensembleId, ["settings"]);
}

export function parseEnsembleScopedPathname(pathname: string) {
  const match = pathname.match(/^\/o\/([^/]+)\/e\/([^/]+)(\/.*)?$/u);
  if (!match) return null;

  const organization = parseOrganizationRouteId(match[1]);
  const ensemble = parseEnsembleRouteId(match[2]);
  if (!organization.ok || !ensemble.ok) return null;

  return {
    ensembleId: ensemble.ensembleId,
    organizationId: organization.organizationId,
    suffix: match[3] ?? "",
  } as const;
}

export function replaceEnsembleInScopedPathname(
  pathname: string,
  organizationId: string,
  ensembleId: string,
) {
  const current = parseEnsembleScopedPathname(pathname);
  if (
    !current ||
    current.organizationId !== serializeOrganizationRouteId(organizationId)
  ) {
    return buildEnsembleRootPath(organizationId, ensembleId);
  }

  return `${buildEnsembleRootPath(organizationId, ensembleId)}${current.suffix}`;
}

export function resolveEnsembleAwareHref(
  pathname: string,
  fallbackHref: string,
  ensembleScopedSegments?: readonly string[],
) {
  if (!ensembleScopedSegments) return fallbackHref;

  const current = parseEnsembleScopedPathname(pathname);
  const fallback = parseOrganizationScopedPathname(fallbackHref);
  return current && fallback?.organizationId === current.organizationId
    ? buildEnsembleScopedPath(
        current.organizationId,
        current.ensembleId,
        ensembleScopedSegments,
      )
    : fallbackHref;
}

function buildCanonicalEnsembleScopedPath(
  organizationId: CanonicalOrganizationRouteId,
  ensembleId: CanonicalEnsembleRouteId,
  segments: readonly string[],
  searchParams?: URLSearchParams,
) {
  return buildOrganizationScopedPath(
    organizationId,
    ["e", ensembleId, ...segments],
    searchParams,
  );
}
