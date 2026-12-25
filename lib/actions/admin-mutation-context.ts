import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { assertWritesEnabled } from "@/lib/write-freeze";
import {
  getAdminRouteContext,
  type AdminRouteContext,
} from "@/lib/access/admin-route-context";
import type { ChoirContext } from "@/lib/access/organization-access";
import {
  roleHasCapability,
  type OrganizationCapability,
} from "@/lib/access/organization-access";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import {
  getEnsembleRouteContext,
  type EnsembleRouteContext,
} from "@/lib/access/ensemble-route-context";
import { buildEnsembleScopedPath } from "@/lib/access/ensemble-route";

export type AdminMutationContext = Readonly<{
  organizationId: string;
  supabase: AdminRouteContext["supabase"];
  choirContext: ChoirContext;
}>;

const canonicalMutationContext = new AsyncLocalStorage<AdminMutationContext>();
export type EnsembleAdminMutationContext = AdminMutationContext & Readonly<{
  ensembleId: string;
}>;
const canonicalEnsembleMutationContext =
  new AsyncLocalStorage<EnsembleAdminMutationContext>();

export async function requireAdminMutationContext(
  requiredCapability: OrganizationCapability = "content_management",
): Promise<AdminMutationContext> {
  const scoped = canonicalMutationContext.getStore();
  if (scoped) {
    assertMutationCapability(scoped, requiredCapability);
    return scoped;
  }

  throw new Error("An exact canonical Admin mutation context is required.");
}

export async function runCanonicalAdminMutation<T>(
  routeOrganizationId: string,
  operation: (context: AdminMutationContext) => Promise<T>,
  requiredCapability: OrganizationCapability = "content_management",
): Promise<T> {
  assertWritesEnabled();
  const context = await getAdminRouteContext(routeOrganizationId);

  if (context.organizationId !== context.choirContext.organizationId) {
    throw new Error("The requested organization administration route is inaccessible.");
  }

  assertMutationCapability(context, requiredCapability);

  return canonicalMutationContext.run(context, () => operation(context));
}

export async function requireEnsembleAdminMutationContext() {
  const scoped = canonicalEnsembleMutationContext.getStore();
  if (!scoped) {
    throw new Error("An exact canonical Ensemble Admin mutation context is required.");
  }

  assertMutationCapability(scoped, "content_management");
  return scoped;
}

export async function runCanonicalEnsembleAdminMutation<T>(
  routeOrganizationId: string,
  routeEnsembleId: string,
  operation: (context: EnsembleAdminMutationContext) => Promise<T>,
): Promise<T> {
  assertWritesEnabled();
  const ensembleContext: EnsembleRouteContext = await getEnsembleRouteContext(
    routeOrganizationId,
    routeEnsembleId,
    "ensemble_rehearsals_management",
  );
  const context: EnsembleAdminMutationContext = Object.freeze({
    ensembleId: ensembleContext.ensembleId,
    organizationId: ensembleContext.organizationId,
    supabase: ensembleContext.organizationContext.supabase,
    choirContext: ensembleContext.organizationContext.choirContext,
  });

  assertMutationCapability(context, "content_management");
  return canonicalMutationContext.run(context, () =>
    canonicalEnsembleMutationContext.run(context, () => operation(context)),
  );
}

/**
 * Owner-exclusive variant of `runCanonicalAdminMutation`.
 *
 * The route only names the organization; authority still comes from a fresh
 * membership and capability resolution. In addition to the requested
 * capability, the actor must currently hold the Owner role of exactly this
 * organization, so Owner-exclusive surfaces cannot be reached by an
 * administrator posting the same form.
 */
export async function runCanonicalOwnerMutation<T>(
  routeOrganizationId: string,
  operation: (context: AdminMutationContext) => Promise<T>,
  requiredCapability: OrganizationCapability = "owner_transfer",
): Promise<T> {
  return runCanonicalAdminMutation(
    routeOrganizationId,
    async (context) => {
      assertOwnerMutationAuthority(context);
      return operation(context);
    },
    requiredCapability,
  );
}

function assertOwnerMutationAuthority(context: AdminMutationContext) {
  if (
    context.choirContext.status !== "active" ||
    context.choirContext.role !== "owner" ||
    !roleHasCapability(context.choirContext.role, "owner_transfer")
  ) {
    throw new Error("The requested organization Owner operation is not authorized.");
  }
}

function assertMutationCapability(
  context: AdminMutationContext,
  requiredCapability: OrganizationCapability,
) {
  if (
    context.choirContext.status !== "active" ||
    !roleHasCapability(context.choirContext.role, requiredCapability)
  ) {
    throw new Error("The requested organization operation is not authorized.");
  }
}

export function resolveAdminMutationPath(path: string) {
  const context = canonicalMutationContext.getStore();
  if (!context) {
    throw new Error("An exact canonical Admin mutation context is required.");
  }

  const ensembleContext = canonicalEnsembleMutationContext.getStore();
  const ensembleAdminPath = path.startsWith("ensemble-admin:");
  const ensembleMemberPath = path.startsWith("ensemble:");
  const adminPath = path.startsWith("admin:");
  const ownerPath = path.startsWith("owner:");
  const relativePath = adminPath || ownerPath || ensembleAdminPath || ensembleMemberPath
    ? path.slice(path.indexOf(":") + 1)
    : path;
  const url = new URL(relativePath, "https://choirspace.invalid");
  if ((ensembleAdminPath || ensembleMemberPath) && !ensembleContext) {
    throw new Error("An exact Ensemble mutation path requires Ensemble context.");
  }
  const canonicalPathname = ensembleAdminPath
    ? buildEnsembleScopedPath(
        context.organizationId,
        ensembleContext!.ensembleId,
        ["admin", ...url.pathname.split("/").filter(Boolean)],
      )
    : ensembleMemberPath
      ? buildEnsembleScopedPath(
          context.organizationId,
          ensembleContext!.ensembleId,
          url.pathname.split("/").filter(Boolean),
        )
      : adminPath
        ? canonicalizeAdminPathname(context.organizationId, url.pathname)
        : ownerPath
          ? canonicalizeOwnerPathname(context.organizationId, url.pathname)
          : canonicalizeMemberPathname(context.organizationId, url.pathname);

  return `${canonicalPathname}${url.search}${url.hash}`;
}

function canonicalizeOwnerPathname(organizationId: string, pathname: string) {
  const segments = pathname.split("/").filter(Boolean);

  return buildOrganizationScopedPath(organizationId, ["owner", ...segments]);
}

function canonicalizeMemberPathname(organizationId: string, pathname: string) {
  if (pathname === "/") {
    return buildOrganizationScopedPath(organizationId);
  }

  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] === "o") {
    throw new Error("A mutation cannot supply a scoped redirect or revalidation path.");
  }

  if (segments[0] === "projects") {
    segments[0] = "concerts";
  }

  return buildOrganizationScopedPath(organizationId, segments);
}

function canonicalizeAdminPathname(organizationId: string, pathname: string) {
  const adminSegments = pathname.split("/").filter(Boolean);
  if (adminSegments[0] === "projects") {
    adminSegments[0] = "concerts";
  }
  if (adminSegments[0] === "calendar-events") {
    adminSegments[0] = "calendar";
  }
  if (adminSegments[0] === "calendar-retention") {
    adminSegments.splice(0, 1, "calendar", "retention");
  }
  if (
    adminSegments[0] === "practice" &&
    adminSegments[1] &&
    !["assignments", "new"].includes(adminSegments[1])
  ) {
    adminSegments.splice(1, 0, "assignments");
  }

  return buildOrganizationScopedPath(organizationId, ["admin", ...adminSegments]);
}
