import { type NextRequest, NextResponse } from "next/server";
import {
  PASSWORD_RECOVERY_COOKIE,
  PASSWORD_RECOVERY_COOKIE_MAX_AGE,
  PASSWORD_RECOVERY_DESTINATION_COOKIE,
  PASSWORD_RECOVERY_INTENT_PARAMETER,
  PASSWORD_RECOVERY_PROOF_COOKIE,
  RESET_PASSWORD_PATH,
  getSafeInternalPath,
} from "@/lib/auth-recovery";
import {
  authorizePasswordRecoveryEntry,
  createPasswordRecoverySessionProof,
} from "@/lib/auth-recovery-intent";
import { markPrivatePwaCleanupRequested } from "@/lib/pwa-cleanup-request";
import { createRouteHandlerClient } from "@/lib/supabase/server";
import { resolveAuthenticatedDestination } from "@/lib/access/authentication-destination";
import { isWriteFreezeActive, writeFreezeResponse } from "@/lib/write-freeze";

function loginErrorUrl(request: NextRequest, error: string) {
  const url = new URL("/login", request.url);
  url.searchParams.set("authError", error);
  return url;
}

function signedOutErrorResponse(request: NextRequest, error: string) {
  const response = NextResponse.redirect(loginErrorUrl(request, error));
  response.cookies.delete(PASSWORD_RECOVERY_COOKIE);
  response.cookies.delete(PASSWORD_RECOVERY_PROOF_COOKIE);
  response.cookies.delete(PASSWORD_RECOVERY_DESTINATION_COOKIE);
  markPrivatePwaCleanupRequested(response.cookies);
  return response;
}

export async function GET(request: NextRequest) {
  if (isWriteFreezeActive()) {
    return writeFreezeResponse(request);
  }

  const code = request.nextUrl.searchParams.get("code");
  const rawNext = request.nextUrl.searchParams.get("next");
  const recoveryIntent = request.nextUrl.searchParams.get(
    PASSWORD_RECOVERY_INTENT_PARAMETER,
  );
  const next = getSafeInternalPath(rawNext);

  if (!code) {
    if (
      request.nextUrl.searchParams.has("error") ||
      request.nextUrl.searchParams.has("error_code")
    ) {
      return NextResponse.redirect(
        loginErrorUrl(
          request,
          next === RESET_PASSWORD_PATH
            ? "invalidRecoveryLink"
            : "invalidAuthLink",
        ),
      );
    }

    const recoveryRedirect = new URL("/auth/recovery-redirect", request.url);
    if (rawNext !== null) recoveryRedirect.searchParams.set("next", rawNext);
    if (recoveryIntent !== null) {
      recoveryRedirect.searchParams.set(
        PASSWORD_RECOVERY_INTENT_PARAMETER,
        recoveryIntent,
      );
    }
    return NextResponse.redirect(recoveryRedirect);
  }

  const { finalizeResponse, supabase } = await createRouteHandlerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user || !data.session) {
    return finalizeResponse(
      NextResponse.redirect(
        loginErrorUrl(
          request,
          next === RESET_PASSWORD_PATH
            ? "invalidRecoveryLink"
            : "invalidAuthLink",
        ),
      ),
    );
  }

  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims(data.session.access_token);
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser(data.session.access_token);
  if (claimsError || userError || !user) {
    await supabase.auth.signOut({ scope: "local" });
    return finalizeResponse(
      signedOutErrorResponse(
        request,
        next === RESET_PASSWORD_PATH
          ? "invalidRecoveryLink"
          : "invalidAuthLink",
      ),
    );
  }

  const recoveryRequested =
    next === RESET_PASSWORD_PATH || rawNext === null;
  const recoveryIdentity = recoveryRequested
    ? authorizePasswordRecoveryEntry({
      claims: claimsData?.claims,
      intent: recoveryIntent,
      user,
    })
    : null;

  if (next === RESET_PASSWORD_PATH && !recoveryIdentity) {
    await supabase.auth.signOut({ scope: "local" });
    return finalizeResponse(
      signedOutErrorResponse(request, "invalidRecoveryLink"),
    );
  }

  if (recoveryIdentity) {
    const response = NextResponse.redirect(
      new URL(RESET_PASSWORD_PATH, request.nextUrl.origin),
    );
    response.cookies.set(PASSWORD_RECOVERY_COOKIE, recoveryIdentity.userId, {
      httpOnly: true,
      maxAge: PASSWORD_RECOVERY_COOKIE_MAX_AGE,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
    response.cookies.set(
      PASSWORD_RECOVERY_PROOF_COOKIE,
      createPasswordRecoverySessionProof(recoveryIdentity),
      {
        httpOnly: true,
        maxAge: PASSWORD_RECOVERY_COOKIE_MAX_AGE,
        path: "/",
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      },
    );
    return finalizeResponse(response);
  }

  const destination = await resolveAuthenticatedDestination(rawNext);
  const response = NextResponse.redirect(
    new URL(destination, request.nextUrl.origin),
  );

  return finalizeResponse(response);
}
