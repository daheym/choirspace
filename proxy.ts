import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { PASSWORD_RECOVERY_INTENT_PARAMETER } from "@/lib/auth-recovery";
import { getSafeAuthenticationDestination } from "@/lib/internal-destination";
import { createSupabaseAuthResponseState } from "@/lib/supabase/auth-response-state";
import { getSupabaseConfig } from "@/lib/supabase/config";
import {
  isPublicOrganizationRegistrationPathname,
  REQUEST_PATHNAME_HEADER,
} from "@/lib/request-pathname";
import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { buildOrganizationRootPath, parseOrganizationRouteId } from "@/lib/access/organization-route";
import {
  isRetiredAdminApiPath,
  retiredAdminApiResponse,
} from "@/lib/access/retired-admin-api";
import {
  isRetiredMemberApiPath,
  retiredMemberApiResponse,
} from "@/lib/access/retired-member-api";
import {
  isWriteFreezeActive,
  writeFreezeResponse,
} from "@/lib/write-freeze";

const publicRoutes = [
  "/account-setup",
  "/auth/setup",
  "/account-deleted",
  "/login",
  "/register",
  "/logout",
  "/forgot-password",
  "/reset-password",
  "/auth/callback",
  "/auth/invitation",
  "/auth/recovery-redirect",
  "/auth/recovery-session",
  "/api/calendar/subscription",
  "/impressum",
  "/datenschutz",
  "/offline",
];

const writeFreezeReadOnlyRoutes = [
  "/logout/confirm",
  "/maintenance",
  "/impressum",
  "/datenschutz",
  "/offline",
  "/api/calendar/subscription",
];

function matchesRoute(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  if (isRetiredMemberApiPath(pathname)) {
    return retiredMemberApiResponse();
  }

  if (isRetiredAdminApiPath(pathname)) {
    return retiredAdminApiResponse();
  }

  const continueRequest = () => {
    const currentRequestHeaders = new Headers(request.headers);
    currentRequestHeaders.set(REQUEST_PATHNAME_HEADER, pathname);
    return NextResponse.next({
      request: { headers: currentRequestHeaders },
    });
  };
  let response = continueRequest();

  if (isWriteFreezeActive()) {
    const isRecoveryInvalidLogout =
      pathname === "/logout" &&
      (request.method === "GET" || request.method === "POST") &&
      request.nextUrl.searchParams.get("recoveryInvalid") === "true";
    if (isRecoveryInvalidLogout) {
      return NextResponse.next({ request });
    }

    const isReadOnlyRoute = writeFreezeReadOnlyRoutes.some((route) =>
      matchesRoute(pathname, route),
    );

    if (isReadOnlyRoute && (request.method === "GET" || request.method === "HEAD")) {
      return NextResponse.next({ request });
    }

    if (
      request.method === "GET" &&
      request.headers.get("accept")?.includes("text/html")
    ) {
      const maintenanceUrl = new URL("/maintenance", request.url);
      const maintenanceResponse = NextResponse.rewrite(maintenanceUrl, {
        status: 503,
      });
      maintenanceResponse.headers.set("Cache-Control", "no-store, max-age=0");
      maintenanceResponse.headers.set("Retry-After", "300");
      maintenanceResponse.headers.set("X-Choirspace-Write-Freeze", "active");
      return maintenanceResponse;
    }

    return writeFreezeResponse(request);
  }

  // The public shortcut enters the canonical choir and preserves deep links and queries.
  if (matchesRoute(pathname, "/app")) {
    const destination = request.nextUrl.clone();
    destination.pathname = buildOrganizationRootPath(ORGANIZATION_SETTINGS_ID) + pathname.slice("/app".length);
    return NextResponse.redirect(destination);
  }

  const organizationHomeMatch = pathname.match(/^\/(?:api\/)?o\/([^/]+)(?:\/|$)/u);
  if (
    organizationHomeMatch &&
    !parseOrganizationRouteId(organizationHomeMatch[1]).ok
  ) {
    return new NextResponse(null, { status: 404 });
  }

  if (pathname === "/dev/musicxml-playback-spike") {
    return process.env.NODE_ENV === "production"
      ? new NextResponse(null, { status: 404 })
      : response;
  }

  const { url, key } = getSupabaseConfig();
  const authResponseState = createSupabaseAuthResponseState();

  const siteUrlCode =
    pathname === "/" ? request.nextUrl.searchParams.get("code") : null;
  if (siteUrlCode) {
    const callbackUrl = new URL("/auth/callback", request.url);
    callbackUrl.searchParams.set("code", siteUrlCode);

    const next = request.nextUrl.searchParams.get("next");
    if (next) {
      const destination = getSafeAuthenticationDestination(next);
      if (destination.accepted) {
        callbackUrl.searchParams.set("next", destination.path);
      }
    }

    const recoveryIntent = request.nextUrl.searchParams.get(
      PASSWORD_RECOVERY_INTENT_PARAMETER,
    );
    if (recoveryIntent) {
      callbackUrl.searchParams.set(
        PASSWORD_RECOVERY_INTENT_PARAMETER,
        recoveryIntent,
      );
    }

    return NextResponse.redirect(callbackUrl);
  }

  const supabase = createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        authResponseState.capture(cookiesToSet, headers);
        response = continueRequest();
        authResponseState.apply(response);
      },
    },
  });

  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub ?? null;

  const isPublicRoute =
    publicRoutes.some((route) => matchesRoute(pathname, route)) ||
    isPublicOrganizationRegistrationPathname(pathname);
  if (!userId && !isPublicRoute) {
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return authResponseState.apply(
        NextResponse.json(
          { error: "Authentication required." },
          { status: 401 },
        ),
      );
    }

    // A Server Action POST cannot be answered with a redirect. The browser
    // follows it, receives the sign-in page as HTML, and the App Router -- which
    // requires `text/x-component` or an action-redirect header -- throws "An
    // unexpected response was received from the server", telling nobody that the
    // session simply expired.
    //
    // The content type has to be the bare `text/plain`. Next compares it with
    // `===`, so appending `; charset=utf-8` is enough to make it discard this
    // body and print the same unhelpful sentence.
    if (request.method === "POST" && request.headers.has("next-action")) {
      return authResponseState.apply(
        new NextResponse(
          "Your session has expired. Reload the page and sign in again to continue.",
          {
            status: 401,
            headers: { "Content-Type": "text/plain" },
          },
        ),
      );
    }

    const redirectUrl = new URL("/login", request.url);
    redirectUrl.searchParams.set(
      "next",
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    );
    return authResponseState.apply(NextResponse.redirect(redirectUrl));
  }

  if (userId) {
    if (pathname === "/login" || pathname === "/register") {
      return authResponseState.apply(
        NextResponse.redirect(new URL("/", request.url)),
      );
    }
  }

  return authResponseState.apply(response);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|alphatab/|licenses/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
