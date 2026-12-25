"use client";

import { useEffect } from "react";
import { assertClientMutationAllowedAction } from "@/lib/actions/write-freeze";
import { PASSWORD_RECOVERY_INTENT_PARAMETER } from "@/lib/auth-recovery";
import { createClient } from "@/lib/supabase/client";
import { readEmailActionCredential } from "@/lib/supabase/email-action-link";

const RECOVERY_REDIRECT_PATH = "/auth/recovery-redirect";
let recoveryHashStarted = false;

export function RecoveryHashHandler() {
  useEffect(() => {
    // The dedicated recovery page owns its one-time token. Letting both this
    // layout fallback and RecoverySessionHandler consume it creates a race,
    // especially when the browser already has another signed-in session.
    if (window.location.pathname === RECOVERY_REDIRECT_PATH) {
      return;
    }

    const hash = new URLSearchParams(window.location.hash.slice(1));
    const emailAction = readEmailActionCredential(window.location.hash, ["recovery"]);
    if (emailAction.status === "ready") {
      // Older dashboard templates target the site root. Forward the untouched
      // credential to the confirmation page; navigation must not consume it.
      const destination = `${RECOVERY_REDIRECT_PATH}${window.location.search}${window.location.hash}`;
      window.history.replaceState(null, "", window.location.pathname);
      window.location.replace(destination);
      return;
    }
    const isRecovery = hash.get("type") === "recovery";
    const hasAuthError = hash.has("error") || hash.has("error_code");

    if (!isRecovery && !hasAuthError) {
      return;
    }

    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");
    const query = new URLSearchParams(window.location.search);
    const next = query.get("next");
    const recoveryIntent = query.get(PASSWORD_RECOVERY_INTENT_PARAMETER);
    query.delete(PASSWORD_RECOVERY_INTENT_PARAMETER);
    const sanitizedQuery = query.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${sanitizedQuery ? `?${sanitizedQuery}` : ""}`,
    );

    if (hasAuthError || !isRecovery || !accessToken || !refreshToken) {
      leaveForLogin();
      return;
    }
    const recoveryAccessToken = accessToken;
    const recoveryRefreshToken = refreshToken;

    if (recoveryHashStarted) {
      return;
    }
    recoveryHashStarted = true;

    async function establishRecoverySession() {
      let authMutationStarted = false;
      try {
        await assertClientMutationAllowedAction();
        const supabase = createClient();
        authMutationStarted = true;
        const { error } = await supabase.auth.setSession({
          access_token: recoveryAccessToken,
          refresh_token: recoveryRefreshToken,
        });

        if (error) {
          leaveForRecoveryCleanup();
          return;
        }

        const response = await fetch("/auth/recovery-session", {
          body: JSON.stringify({ next, recoveryIntent }),
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });

        if (!response.ok) {
          leaveForRecoveryCleanup();
          return;
        }

        // End this document so the reset page's server layout observes the
        // session and proof cookies established by the handoff.
        window.location.replace("/reset-password");
      } catch {
        if (authMutationStarted) {
          leaveForRecoveryCleanup();
          return;
        }
        leaveForLogin();
      }
    }

    void establishRecoverySession();
  }, []);

  return null;
}

function leaveForLogin() {
  window.location.replace("/login?authError=invalidRecoveryLink");
}

function leaveForRecoveryCleanup() {
  window.location.replace("/logout?recoveryInvalid=true");
}
