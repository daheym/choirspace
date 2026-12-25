import {
  getOrganizationRouteContext,
  OrganizationRouteContextError,
} from "@/lib/access/organization-route-context";
import { renderBrandingFavicon } from "@/lib/organization/favicon";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ScopedBrandingFaviconRouteContext = Readonly<{
  params: Promise<{ organizationId: string }>;
}>;

export async function GET(
  _request: Request,
  { params }: ScopedBrandingFaviconRouteContext,
) {
  const { organizationId } = await params;
  let routeContext;

  try {
    routeContext = await getOrganizationRouteContext(organizationId);
  } catch (error) {
    if (error instanceof OrganizationRouteContextError) {
      return inaccessibleFaviconResponse();
    }

    throw error;
  }

  const { organization } = routeContext;
  const favicon = await renderBrandingFavicon(
    routeContext.organizationId,
    organization.logoPath,
    organization.logoUrl,
  );

  return new Response(new Uint8Array(favicon), {
    headers: faviconHeaders({ contentLength: favicon.byteLength }),
  });
}

function inaccessibleFaviconResponse() {
  return new Response(null, {
    status: 404,
    headers: faviconHeaders(),
  });
}

function faviconHeaders({
  contentLength,
}: Readonly<{ contentLength?: number }> = {}) {
  const headers = new Headers({
    "Cache-Control": "private, no-store, max-age=0, must-revalidate",
    "Content-Type": "image/png",
    Vary: "Cookie",
    "X-Content-Type-Options": "nosniff",
  });

  if (contentLength !== undefined) {
    headers.set("Content-Length", String(contentLength));
  }

  return headers;
}
