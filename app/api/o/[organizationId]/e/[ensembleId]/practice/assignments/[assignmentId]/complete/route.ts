import { NextResponse } from "next/server";
import { completeScopedPracticeAssignmentAction } from "@/lib/actions/scoped-practice";

const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

export async function POST(request: Request, { params }: {
  params: Promise<{ organizationId: string; ensembleId: string; assignmentId: string }>;
}) {
  // This cookie-authenticated mutation is only accepted from the app itself.
  // Next can construct request.url with its internal bind hostname. Compare
  // against the incoming Host and forwarded protocol used by the browser.
  const requestUrl = new URL(request.url);
  const host = request.headers.get("host") ?? requestUrl.host;
  const protocol = request.headers.get("x-forwarded-proto") ?? requestUrl.protocol.slice(0, -1);
  if (request.headers.get("origin") !== `${protocol}://${host}`) {
    return NextResponse.json({ ok: false }, { status: 403, headers });
  }

  const { organizationId, ensembleId, assignmentId } = await params;
  try {
    // Reuse the full membership/assignment checks and RPC. In a Route Handler,
    // revalidation marks future visits stale without rendering the playing page.
    const result = await completeScopedPracticeAssignmentAction(
      organizationId, ensembleId, assignmentId,
    );
    return NextResponse.json(result, { status: result.ok ? 200 : 403, headers });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500, headers });
  }
}
