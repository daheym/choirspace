import { NextResponse } from "next/server";
import {
  deleteMeasureMapMutation,
  updateMeasureMapMutation,
} from "@/lib/actions/measure-map-mutations";
import { getAdminRouteContext, AdminRouteContextError } from "@/lib/access/admin-route-context";
import { isWriteFreezeActive, writeFreezeResponse } from "@/lib/write-freeze";

type Params = { organizationId: string; pieceId: string; mapId: string };

export async function PATCH(request: Request, { params }: { params: Promise<Params> }) {
  if (isWriteFreezeActive()) return writeFreezeResponse(request);
  const { organizationId, pieceId, mapId } = await params;
  const context = await exactContext(organizationId);
  return context instanceof Response
    ? context
    : updateMeasureMapMutation(request, context, pieceId, mapId);
}

export async function DELETE(request: Request, { params }: { params: Promise<Params> }) {
  if (isWriteFreezeActive()) return writeFreezeResponse(request);
  const { organizationId, pieceId, mapId } = await params;
  const context = await exactContext(organizationId);
  return context instanceof Response
    ? context
    : deleteMeasureMapMutation(context, pieceId, mapId);
}

async function exactContext(organizationId: string) {
  try {
    return await getAdminRouteContext(organizationId);
  } catch (error) {
    if (error instanceof AdminRouteContextError) {
      return NextResponse.json({ success: false, errors: ["The requested resource is inaccessible."] }, { status: 404 });
    }
    throw error;
  }
}
