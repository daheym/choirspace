import type { CookieOptions } from "@supabase/ssr";
import type { NextResponse } from "next/server";

type AuthCookie = {
  name: string;
  value: string;
  options: CookieOptions;
};

/**
 * Collects every response mutation produced by `@supabase/ssr` so a caller can
 * apply it to the response it actually returns. This matters for redirects and
 * error responses: returning a newly-created response without the refreshed
 * cookies leaves the browser on the stale session, while dropping the supplied
 * cache headers can let an intermediary cache a response containing auth
 * cookies.
 */
export function createSupabaseAuthResponseState() {
  const cookiesByName = new Map<string, AuthCookie>();
  const responseHeaders = new Headers();

  const capture = (
    cookiesToSet: AuthCookie[],
    headers: Record<string, string>,
  ) => {
    for (const cookie of cookiesToSet) {
      cookiesByName.set(cookie.name, cookie);
    }
    for (const [name, value] of Object.entries(headers)) {
      responseHeaders.set(name, value);
    }
  };

  const apply = <ResponseType extends NextResponse>(response: ResponseType) => {
    for (const { name, value, options } of cookiesByName.values()) {
      response.cookies.set(name, value, options);
    }
    responseHeaders.forEach((value, name) => {
      response.headers.set(name, value);
    });
    return response;
  };

  return { apply, capture };
}
