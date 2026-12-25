import {
  parseEnsembleScopedPathname,
  resolveEnsembleAwareHref,
} from "@/lib/access/ensemble-route";
import { parseOrganizationScopedPathname } from "@/lib/access/organization-route";

export type NavigationMatchItem = Readonly<{
  ensembleScopedActiveSegments?: readonly string[];
  ensembleScopedSegments?: readonly string[];
  exact?: boolean;
  href: string;
}>;

export function resolveNavigationItemHref(
  pathname: string,
  item: NavigationMatchItem,
) {
  return resolveEnsembleAwareHref(
    pathname,
    item.href,
    item.ensembleScopedSegments,
  );
}

/**
 * Matches navigation by canonical path segments, never by an unrelated
 * Organization-root fallback. Ensemble-scoped items only participate in
 * matching when the live path carries an exact Ensemble context.
 */
export function isNavigationItemActive(
  pathname: string,
  item: NavigationMatchItem,
) {
  if (item.ensembleScopedActiveSegments !== undefined) {
    const current = parseEnsembleScopedPathname(pathname);
    const activeSuffix = item.ensembleScopedActiveSegments.length > 0
      ? `/${item.ensembleScopedActiveSegments.join("/")}`
      : "";
    if (
      current &&
      (current.suffix === activeSuffix ||
        (!item.exact && current.suffix.startsWith(`${activeSuffix}/`)))
    ) {
      return true;
    }
  }

  if (
    item.ensembleScopedSegments !== undefined &&
    !parseEnsembleScopedPathname(pathname)
  ) {
    const fallback = parseOrganizationScopedPathname(item.href);
    if (fallback?.suffix === "") {
      return item.ensembleScopedSegments.length === 0 && pathname === item.href;
    }
    return item.exact
      ? pathname === item.href
      : pathname === item.href || pathname.startsWith(`${item.href}/`);
  }

  const href = resolveNavigationItemHref(pathname, item);
  if (href === "/" || item.exact) {
    return pathname === href;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}
