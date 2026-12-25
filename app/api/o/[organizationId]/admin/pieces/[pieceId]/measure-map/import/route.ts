import { NextResponse } from "next/server";
import { importMeasureMapsMutation } from "@/lib/actions/measure-map-mutations";
import { getAdminRouteContext, AdminRouteContextError } from "@/lib/access/admin-route-context";
import { isWriteFreezeActive, writeFreezeResponse } from "@/lib/write-freeze";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ organizationId: string; pieceId: string }> },
) {
  if (isWriteFreezeActive()) return writeFreezeResponse(request);
  const { organizationId, pieceId } = await params;
  try {
    const context = await getAdminRouteContext(organizationId);
    return importMeasureMapsMutation(request, context, pieceId);
  } catch (error) {
    if (error instanceof AdminRouteContextError) {
      return NextResponse.json({ success: false, errors: ["The requested resource is inaccessible."] }, { status: 404 });
    }
    throw error;
  }
}
