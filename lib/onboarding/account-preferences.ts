import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

// Read fresh server data, not potentially stale JWT presentation metadata.
export const readAccountPreferences = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return { user: data.user, error };
});
