import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { createPrivilegedDatabaseClient } from "@/lib/supabase/service-config";
import { hashCalendarSubscriptionToken } from "./crypto";

type AuthenticatedClient = Awaited<ReturnType<typeof createClient>>;

export async function readCalendarSubscriptionRecord(
  supabase: AuthenticatedClient,
  membershipId: string,
) {
  const { data, error } = await supabase
    .rpc("get_calendar_subscription_token", {
      target_membership_id: membershipId,
    })
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveCalendarSubscriptionRecord(
  input: Readonly<{
    membershipId: string;
    userId: string;
    tokenHash: string;
    tokenCiphertext: string;
  }>,
) {
  const { data, error } = await createPrivilegedDatabaseClient()
    .rpc("save_calendar_subscription_token", {
      new_token_ciphertext: input.tokenCiphertext,
      new_token_hash: input.tokenHash,
      target_membership_id: input.membershipId,
      target_user_id: input.userId,
    })
    .single();
  if (error) throw error;
  return data;
}

export async function revokeCalendarSubscriptionRecord(
  supabase: AuthenticatedClient,
  membershipId: string,
) {
  const { data, error } = await supabase.rpc(
    "revoke_calendar_subscription_token",
    {
      target_membership_id: membershipId,
    },
  );
  if (error) throw error;
  return data === true;
}

export async function readCalendarSubscriptionFeed(token: string) {
  const tokenHash = hashCalendarSubscriptionToken(token);
  const { data, error } = await createPrivilegedDatabaseClient().rpc(
    "read_calendar_subscription_feed",
    { target_token_hash: tokenHash },
  );
  if (error) {
    console.error("Calendar subscription feed lookup failed.", {
      code: error.code,
      message: error.message,
    });
    throw new Error("Calendar subscription feed lookup failed.");
  }
  if (!data || data.length === 0) {
    return null;
  }
  return data;
}
