import { NextResponse } from "next/server";
import {
  PASSWORD_RECOVERY_COOKIE,
  PASSWORD_RECOVERY_DESTINATION_COOKIE,
  PASSWORD_RECOVERY_COOKIE_MAX_AGE,
  PASSWORD_RECOVERY_PROOF_COOKIE,
} from "@/lib/auth-recovery";
import {
  authorizePasswordRecoveryEntry,
  createPasswordRecoverySessionProof,
} from "@/lib/auth-recovery-intent";
import { getSafeAuthenticationDestination } from "@/lib/internal-destination";
import { normalizeEmail } from "@/lib/member-onboarding";
import { readEmailActionCredential } from "@/lib/supabase/email-action-link";
import { createRouteHandlerClient } from "@/lib/supabase/server";
import { isWriteFreezeActive, writeFreezeResponse } from "@/lib/write-freeze";

export async function POST(request: Request) {
  const url = new URL(request.url);
  const origin = `${url.protocol}//${request.headers.get("host") ?? url.host}`;
  if (
    request.headers.get("origin") !== origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return NextResponse.json({ error: "Invalid origin." }, {
      status: 403, headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (isWriteFreezeActive()) {
    return writeFreezeResponse(request);
  }

  let rawNext: string | null = null;
  let recoveryIntent: string | null = null;
  let verification: { token_hash: string; type: "recovery" }
    | { email: string; token: string; type: "recovery" } | null = null;
  try {
    const text = await request.text();
    if (text.length > 4096) throw new Error("invalid_body");
    const body = JSON.parse(text) as {
      next?: unknown;
      recoveryIntent?: unknown;
      tokenHash?: unknown;
      email?: unknown;
      token?: unknown;
    };
    rawNext = typeof body.next === "string" ? body.next : null;
    recoveryIntent = typeof body.recoveryIntent === "string"
      ? body.recoveryIntent
      : null;
    if (body.tokenHash !== undefined) {
      if (typeof body.tokenHash !== "string" || body.email !== undefined || body.token !== undefined) {
        throw new Error("invalid_credential");
      }
      const credential = readEmailActionCredential(
        new URLSearchParams({ token_hash: body.tokenHash, type: "recovery" }).toString(),
        ["recovery"],
      );
      if (credential.status !== "ready") throw new Error("invalid_credential");
      verification = { token_hash: credential.credential.tokenHash, type: "recovery" };
    } else if (body.email !== undefined || body.token !== undefined) {
      if (typeof body.email !== "string" || typeof body.token !== "string") {
        throw new Error("invalid_credential");
      }
      const email = normalizeEmail(body.email);
      const token = body.token.trim();
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || !/^\d{6,10}$/u.test(token)) {
        throw new Error("invalid_credential");
      }
      verification = { email, token, type: "recovery" };
    }
  } catch {
    return NextResponse.json({ error: "Invalid recovery request." }, {
      status: 400, headers: { "Cache-Control": "private, no-store" },
    });
  }

  const { finalizeResponse, supabase } = await createRouteHandlerClient();
  let verifiedAccessToken: string | undefined;
  if (verification) {
    // GoTrue shares magic-link and recovery token storage. Even a successful
    // recovery verification needs the app's emailed intent; never infer purpose
    // from the caller's type or the endpoint used to exchange the token.
    if (!recoveryIntent) {
      return finalizeResponse(NextResponse.json(
        { error: "Recovery email required." }, { status: 401 },
      ));
    }
    const { data, error } = await supabase.auth.verifyOtp(verification);
    if (error || !data.session || !data.user) {
      return finalizeResponse(NextResponse.json(
        { error: "Invalid recovery credential." }, { status: 401 },
      ));
    }
    verifiedAccessToken = data.session.access_token;
  }
  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims(verifiedAccessToken);
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser(verifiedAccessToken);
  const recoveryIdentity = claimsError || userError
    ? null
    : authorizePasswordRecoveryEntry({
        claims: claimsData?.claims,
        intent: recoveryIntent,
        user,
      });

  if (!user || !recoveryIdentity) {
    if (verifiedAccessToken) await supabase.auth.signOut({ scope: "local" });
    return finalizeResponse(
      NextResponse.json(
        { error: "Invalid recovery session." },
        { status: 401 },
      ),
    );
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(PASSWORD_RECOVERY_COOKIE, user.id, {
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
  const destination = getSafeAuthenticationDestination(rawNext, "");
  if (destination.accepted) {
    response.cookies.set(
      PASSWORD_RECOVERY_DESTINATION_COOKIE,
      destination.path,
      {
        httpOnly: true,
        maxAge: PASSWORD_RECOVERY_COOKIE_MAX_AGE,
        path: "/",
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      },
    );
  } else {
    response.cookies.delete(PASSWORD_RECOVERY_DESTINATION_COOKIE);
  }
  return finalizeResponse(response);
}
