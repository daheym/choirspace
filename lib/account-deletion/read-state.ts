import "server-only";

import type { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

const FRESH_TOKEN_RETRY_DELAY_MS = 350;

/**
 * Retries only the observed fresh-token PostgREST validation race. Every other
 * response is returned unchanged for the deletion lock's existing fail-open /
 * fail-closed classification.
 */
export async function readCurrentAccountDeletionState(
  supabase: SupabaseServerClient,
) {
  let result = await readOnce(supabase);

  if (result.status === 401 && result.error?.code === "PGRST303") {
    await delay(FRESH_TOKEN_RETRY_DELAY_MS);
    result = await readOnce(supabase);
  }

  return result;
}

function readOnce(supabase: SupabaseServerClient) {
  return supabase.rpc("current_account_deletion_state").maybeSingle();
}

function delay(milliseconds: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
