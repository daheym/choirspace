import "server-only";

import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { createSupabaseAuthResponseState } from "./auth-response-state";
import { getSupabaseConfig } from "./config";

export async function createClient() {
  const cookieStore = await cookies();
  const { url, key } = getSupabaseConfig();

  return createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot write cookies. Middleware refreshes them.
        }
        // `cookies()` has no API for writing the response headers supplied by
        // @supabase/ssr. Server Components and Actions are already dynamic;
        // Route Handlers that mutate or refresh Auth must instead use
        // createRouteHandlerClient() and finalize every response. A read-only
        // handler may use this client only when every response is explicitly
        // private/no-store and Proxy remains its session-refresh boundary.
      },
    },
  });
}

export async function createRouteHandlerClient() {
  const cookieStore = await cookies();
  const { url, key } = getSupabaseConfig();
  const responseState = createSupabaseAuthResponseState();
  const requestCookies = new Map(
    cookieStore.getAll().map(({ name, value }) => [name, value]),
  );
  responseState.capture([], {
    "Cache-Control": "private, no-store",
    Expires: "0",
    Pragma: "no-cache",
  });

  const supabase = createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return [...requestCookies].map(([name, value]) => ({ name, value }));
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value, options }) => {
          requestCookies.set(name, value);
          // Keep Next's request-scoped cookie view in sync as well. A callback
          // can exchange a code and then invoke destination resolvers that
          // create their own server client during this same request.
          cookieStore.set(name, value, options);
        });
        responseState.capture(cookiesToSet, headers);
      },
    },
  });

  return {
    supabase,
    finalizeResponse: responseState.apply,
  };
}
