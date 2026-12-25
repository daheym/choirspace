import { NextResponse, type NextRequest } from "next/server";
import {
  PASSWORD_RECOVERY_COOKIE,
  PASSWORD_RECOVERY_DESTINATION_COOKIE,
  PASSWORD_RECOVERY_PROOF_COOKIE,
} from "@/lib/auth-recovery";
import { createRouteHandlerClient } from "@/lib/supabase/server";
import { isWriteFreezeActive, writeFreezeResponse } from "@/lib/write-freeze";
import { markPrivatePwaCleanupRequested } from "@/lib/pwa-cleanup-request";

export async function GET(request: NextRequest) {
  // Navigation, prefetch and cross-site links never revoke a session.
  if (isRecoveryInvalidRequest(request)) {
    const response = NextResponse.redirect(new URL("/logout/confirm", requestOrigin(request)), { status: 303 });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== requestOrigin(request) || request.headers.get("sec-fetch-site") === "cross-site") {
    return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const recoveryInvalid = isRecoveryInvalidRequest(request);
  if (isWriteFreezeActive() && !recoveryInvalid) {
    return writeFreezeResponse(request);
  }

  return signOut(request, recoveryInvalid);
}

function isRecoveryInvalidRequest(request: NextRequest) {
  return request.nextUrl.pathname === "/logout"
    && request.nextUrl.searchParams.get("recoveryInvalid") === "true";
}

function requestOrigin(request: NextRequest) {
  // Next's standalone server may construct request.url using its bind hostname.
  // Host is the browser's destination; do not trust a forwarded-host override.
  return `${request.nextUrl.protocol}//${request.headers.get("host") ?? request.nextUrl.host}`;
}

async function signOut(request: NextRequest, recoveryInvalid: boolean) {
  const { supabase, finalizeResponse } = await createRouteHandlerClient();

  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch (error) {
    if (!recoveryInvalid) {
      throw error;
    }
    // Recovery cleanup must still terminate if Auth is temporarily
    // unreachable. The response below expires every Auth cookie visible on
    // the request or finalized response, in addition to the recovery cookies.
  }

  const loginUrl = new URL("/login", requestOrigin(request));
  if (recoveryInvalid) {
    loginUrl.searchParams.set("authError", "recoverySessionInvalid");
  }
  const response = NextResponse.redirect(loginUrl, {
    status: 303,
  });
  response.cookies.delete(PASSWORD_RECOVERY_COOKIE);
  response.cookies.delete(PASSWORD_RECOVERY_PROOF_COOKIE);
  response.cookies.delete(PASSWORD_RECOVERY_DESTINATION_COOKIE);
  markPrivatePwaCleanupRequested(response.cookies);
  const finalizedResponse = finalizeResponse(response);
  // The domain survives a project change. Expire retired project chunks and
  // PKCE verifiers too, including cookies refreshed while finalizing logout.
  expireSupabaseAuthCookies(request, finalizedResponse);
  return finalizedResponse;
}

function expireSupabaseAuthCookies(
  request: NextRequest,
  response: NextResponse,
) {
  const cookieNames = new Set([
    ...request.cookies.getAll().map(({ name }) => name),
    ...response.cookies.getAll().map(({ name }) => name),
  ]);

  for (const name of cookieNames) {
    if (
      /^sb-[a-z0-9-]+-auth-token(?:-code-verifier)?(?:\.(?:0|[1-9][0-9]*))?$/u
        .test(name)
    ) {
      response.cookies.delete(name);
    }
  }
}
