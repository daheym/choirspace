"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { getSupabaseConfig } from "./config";

let browserClient: SupabaseClient<Database> | undefined;

export function createClient() {
  const { url, key } = getSupabaseConfig();
  browserClient ??= createBrowserClient<Database>(url, key);

  return browserClient;
}
