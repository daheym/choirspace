import "server-only";

import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * Resolves the authenticated identity and its cookie-bound Supabase client once
 * for the current server request. React owns the cache lifetime, so no value is
 * shared across requests, users or sessions.
 */
export const getRequestAuth = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();

  return Object.freeze({
    error,
    supabase,
    userId: error ? null : data?.claims.sub ?? null,
  });
});
