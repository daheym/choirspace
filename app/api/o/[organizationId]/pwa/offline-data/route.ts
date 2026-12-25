import { NextResponse } from "next/server";
import {
  isOfflineSnapshotEnvelope,
  parseOfflineDataUrl,
} from "@/lib/pwa";
import { loadOfflineSnapshot } from "@/lib/pwa-offline-data";
import { createClient } from "@/lib/supabase/server";
import {
  resolveOrganizationAccess,
  ChoirContextError,
} from "@/lib/access/organization-access";
import { parseOrganizationRouteId } from "@/lib/access/organization-route";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Vary: "Cookie",
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ organizationId: string }> },
) {
  const { organizationId: routeOrganizationId } = await params;
  const parsedOrganizationId = parseOrganizationRouteId(routeOrganizationId);
  if (!parsedOrganizationId.ok) {
    return unavailable();
  }

  const requestPartition = parseOfflineDataUrl(
    request.url,
    new URL(request.url).origin,
  );
  if (requestPartition?.organizationId !== parsedOrganizationId.organizationId) {
    return NextResponse.json(
      { error: "invalid_offline_partition" },
      { status: 400, headers: noStoreHeaders },
    );
  }

  try {
    const choirContext = await resolveOrganizationAccess(
      parsedOrganizationId.organizationId,
    );
    if (
      choirContext.organizationId !== parsedOrganizationId.organizationId ||
      choirContext.membershipId !== requestPartition.membershipId ||
      choirContext.userId !== requestPartition.userId
    ) {
      return NextResponse.json(
        { error: "offline_partition_changed" },
        { status: 409, headers: noStoreHeaders },
      );
    }

    const supabase = await createClient();
    const payload = await loadOfflineSnapshot({ supabase, choirContext });
    if (!isOfflineSnapshotEnvelope(payload, requestPartition)) {
      throw new Error("The offline snapshot envelope was invalid.");
    }

    const headers = new Headers(noStoreHeaders);
    headers.set("X-Choirspace-PWA-Cache", "offline-data-v4");
    return NextResponse.json(payload, { headers });
  } catch (error) {
    if (error instanceof ChoirContextError) {
      return unavailable();
    }

    return NextResponse.json(
      { error: "offline_snapshot_failed" },
      { status: 500, headers: noStoreHeaders },
    );
  }
}

function unavailable() {
  return NextResponse.json(
    { error: "offline_snapshot_unavailable" },
    { status: 404, headers: noStoreHeaders },
  );
}
