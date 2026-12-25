import "server-only";

import { createClient as createIsolatedClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

/**
 * Proof of account control for an irreversible, global action.
 *
 * The identity always comes from the verified auth context -- `getUser()`, which
 * asks the Auth server rather than trusting a cookie's contents -- and never
 * from anything the form submitted. The address is read from there too, so a
 * typed address cannot redirect the challenge at somebody else's account.
 *
 * The challenge itself is a real credential check: the submitted password is
 * verified by signing in with it. That is what makes it re-authentication rather
 * than a confirmation phrase, which proves only that the person can read the
 * screen in front of them -- exactly what a hijacked session already can.
 *
 * ## Providers
 *
 * The audit of this deployment's Auth configuration found one sign-in
 * mechanism in use: email and password (`signInWithPassword`), plus email links
 * used for onboarding and recovery, which set a password on arrival
 * (`completeAccountSetupAction`, `updatePasswordAction`). There is no
 * `signInWithOAuth`, `signInWithIdToken`, or SSO call anywhere in the
 * repository, and no provider is configured beyond email.
 *
 * The check below therefore fails **closed** rather than degrading:
 *
 *   - an identity whose provider list contains anything but `email` is refused
 *     with `provider_reauthentication_unsupported`, because a password challenge
 *     is not proof of control over a federated identity, and the correct
 *     provider-specific reverification is not implemented in this batch;
 *   - an identity that has no usable password -- an invited account that never
 *     completed setup -- simply fails the credential check and is told to set a
 *     password first. It is not waved through.
 *
 * Neither branch weakens the requirement for anybody else, and neither can be
 * satisfied by a session alone.
 */

export type ReauthenticationOutcome =
  | Readonly<{ ok: true; userId: string }>
  | Readonly<{
      ok: false;
      error:
        | "not_authenticated"
        | "password_required"
        | "invalid_credentials"
        | "provider_reauthentication_unsupported"
        | "reauthentication_unavailable";
    }>;

const PASSWORD_PROVIDER = "email";

export async function verifyPasswordReauthentication(
  password: unknown,
): Promise<ReauthenticationOutcome> {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { ok: false, error: "not_authenticated" };
  }

  const providers = resolveProviders(user);
  if (providers.some((provider) => provider !== PASSWORD_PROVIDER)) {
    return { ok: false, error: "provider_reauthentication_unsupported" };
  }

  const email = typeof user.email === "string" ? user.email.trim() : "";
  if (!email) {
    // A password identity with no address cannot be challenged with one. Fail
    // closed rather than skipping the challenge.
    return { ok: false, error: "provider_reauthentication_unsupported" };
  }

  if (typeof password !== "string" || password.length === 0) {
    return { ok: false, error: "password_required" };
  }

  const { url, key } = getSupabaseConfig();
  // A deliberately isolated client: it persists nothing, refreshes nothing, and
  // writes no cookie, so verifying the credential cannot disturb, replace, or
  // extend the session the request is running in.
  const challengeClient = createIsolatedClient(url, key, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });

  let challenged;
  try {
    challenged = await challengeClient.auth.signInWithPassword({
      email,
      password,
    });
  } catch (error) {
    console.error("Re-authentication could not be completed.", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return { ok: false, error: "reauthentication_unavailable" };
  }

  // The session this created exists only inside the isolated client. Revoking it
  // immediately keeps a credential check from leaving a usable refresh token
  // behind, which matters most in exactly the flow that is about to sign every
  // other session out.
  try {
    await challengeClient.auth.signOut({ scope: "global" });
  } catch {
    // A failed cleanup is not a reason to refuse a verified challenge; the
    // account deletion path revokes every session for this identity anyway.
  }

  if (challenged.error || !challenged.data.user) {
    return { ok: false, error: "invalid_credentials" };
  }

  // The credential must belong to the session that is asking. Comparing the
  // identity the challenge returned with the one the auth context verified is
  // what makes a stolen-credential-plus-other-session combination unusable.
  if (challenged.data.user.id !== user.id) {
    return { ok: false, error: "invalid_credentials" };
  }

  return { ok: true, userId: user.id };
}

function resolveProviders(user: {
  app_metadata?: Record<string, unknown> | null;
  identities?: readonly { provider?: string | null }[] | null;
}): string[] {
  const declared = user.app_metadata?.providers;
  const fromMetadata = Array.isArray(declared)
    ? declared.filter((provider): provider is string => typeof provider === "string")
    : typeof user.app_metadata?.provider === "string"
      ? [user.app_metadata.provider]
      : [];

  const fromIdentities = (user.identities ?? [])
    .map((identity) => identity.provider)
    .filter((provider): provider is string => typeof provider === "string");

  const providers = [...new Set([...fromMetadata, ...fromIdentities])];

  // An identity that declares nothing is treated as unknown rather than as a
  // password account, so the unsupported-provider refusal is the default.
  return providers.length > 0 ? providers : ["unknown"];
}
