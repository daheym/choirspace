import { redirectLegacyAdminRoute } from "@/lib/access/legacy-admin-route";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function LegacyAdminRouteAdapter({
  params,
  searchParams,
}: {
  params: Promise<{ legacyAdminPath?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ legacyAdminPath = [] }, query] = await Promise.all([
    params,
    searchParams,
  ]);

  return redirectLegacyAdminRoute(legacyAdminPath, query);
}
