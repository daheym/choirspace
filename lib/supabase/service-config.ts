import "server-only";
import { applicationProjectUrl } from "./project-target.mjs";

import { createClient } from "@supabase/supabase-js";
import { serviceRoleCredentialIssue } from "@/lib/supabase/service-role-credential.mjs";
import type { Database } from "@/types/database";

const serverAuthOptions = {
  autoRefreshToken: false,
  detectSessionInUrl: false,
  persistSession: false,
} as const;

// Privileged callers can run outside Next. Always check that both clients target the same project.
export function getSupabaseServiceUrl() {
  const raw = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!raw) {
    throw new Error(
      "SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) is required for privileged "
        + "server operations.",
    );
  }

  const expected = process.env.EXPECTED_SUPABASE_PROJECT_REF;
  const url = applicationProjectUrl(raw, expected);
  const browserUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (browserUrl && applicationProjectUrl(browserUrl, expected) !== url) {
    throw new Error("The privileged and public Supabase clients must use the same project.");
  }
  return url;
}

export function getSupabaseServiceConfig() {
  const url = getSupabaseServiceUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const keyIssue = serviceRoleCredentialIssue(key);

  if (keyIssue === "missing_service_role_key") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is required for privileged server operations.",
    );
  }
  if (keyIssue === "service_role_key_contains_line_break") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY must not contain carriage-return or line-feed bytes.",
    );
  }
  if (keyIssue === "service_role_key_contains_bom") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY must not contain a Unicode byte-order mark.",
    );
  }

  return { key: key as string, url };
}

export function createPrivilegedDatabaseClient() {
  const { key, url } = getSupabaseServiceConfig();
  return createClient<Database>(url, key, { auth: serverAuthOptions });
}
