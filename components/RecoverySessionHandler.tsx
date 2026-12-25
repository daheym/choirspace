"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { RecoveryCodeForm } from "@/components/RecoveryCodeForm";
import { assertClientMutationAllowedAction } from "@/lib/actions/write-freeze";
import { PASSWORD_RECOVERY_INTENT_PARAMETER } from "@/lib/auth-recovery";
import { createClient } from "@/lib/supabase/client";
import {
  readEmailActionCredential,
} from "@/lib/supabase/email-action-link";

const allowedRecoveryEmailActions = ["recovery"] as const;
let recoveryStarted = false;

type RecoverySessionMessages = Readonly<{
  backToSignIn: string;
  checking: string;
  confirm: string;
  codeFallback: string;
  requestFresh: string;
  requestLink: string;
  confirming: string;
  continue: string;
  invalid: string;
  singleUseHint: string;
}>;

// New recovery templates deliver a token hash to this page without consuming
// it. The explicit button asks the server to verify it. Legacy PKCE codes and implicit session
// fragments remain supported for links issued before the template rollout.
export function RecoverySessionHandler({
  messages,
  recoveryIntent = null,
}: Readonly<{ messages: RecoverySessionMessages; recoveryIntent?: string | null }>) {
  const hash = useSyncExternalStore(
    subscribeToLocationHash,
    readLocationHash,
    readServerLocationHash,
  );
  const emailAction = hash === null
    ? null
    : readEmailActionCredential(hash, allowedRecoveryEmailActions);
  const [operationPhase, setOperationPhase] = useState<"idle" | "invalid" | "working">("idle");
  const confirmationStarted = useRef(false);

  useEffect(() => {
    if (hash === null) return;
    if (!recoveryIntent) {
      scrubRecoveryLocation();
      return;
    }
    const initialEmailAction = readEmailActionCredential(
      hash,
      allowedRecoveryEmailActions,
    );

    if (initialEmailAction.status === "ready") return;

    if (initialEmailAction.status === "invalid") {
      scrubRecoveryLocation();
      return;
    }

    const parameters = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(hash.slice(1));
    // A missing fragment is not proof of expiration. Mail-to-browser handoffs
    // can lose it; keep the code form available instead of redirecting to login.
    if (parameters.has("code") || fragment.has("access_token") || fragment.has("error") || parameters.has("error")) {
      void establishRecoverySession();
    } else {
      scrubRecoveryLocation();
    }
  }, [hash, recoveryIntent]);

  async function confirmEmailAction() {
    if (confirmationStarted.current) return;
    if (emailAction?.status !== "ready" || operationPhase !== "idle") {
      setOperationPhase("invalid");
      return;
    }

    confirmationStarted.current = true;
    setOperationPhase("working");
    const next = new URLSearchParams(window.location.search).get("next");
    const tokenHash = emailAction.credential.tokenHash;
    scrubRecoveryLocation();
    try {
      const response = await fetch("/auth/recovery-session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ next, tokenHash, recoveryIntent }),
      });
      if (!response.ok) throw new Error("recovery_verification_failed");
      window.location.replace("/reset-password");
    } catch {
      setOperationPhase("invalid");
    }
  }

  const phase = hash !== null && !recoveryIntent
    ? "needs-email"
    : operationPhase === "working"
    ? "working"
    : operationPhase === "invalid" || emailAction?.status === "invalid"
      ? "invalid"
      : emailAction?.status === "ready"
        ? "ready"
        : hash === null ? "checking" : "missing";
  const description = phase === "needs-email" ? messages.requestFresh : phase === "ready"
    ? messages.confirm
    : phase === "invalid"
      ? messages.invalid
      : phase === "missing" ? messages.codeFallback : messages.checking;

  return (
    <div className="space-y-4">
      <p
        aria-live="polite"
        className="text-sm leading-6 text-[var(--workspace-text-muted)]"
        role="status"
      >
        {description}
      </p>
      {phase === "ready" || phase === "working" ? (
        <button
          className="min-h-12 w-full rounded-lg bg-[var(--workspace-accent)] px-4 py-3 font-semibold text-[var(--workspace-on-accent)] disabled:cursor-wait disabled:opacity-60"
          disabled={phase === "working"}
          onClick={confirmEmailAction}
          type="button"
        >
          {phase === "working" ? messages.confirming : messages.continue}
        </button>
      ) : null}
      {phase === "ready" ? (
        <p className="text-xs leading-5 text-[var(--workspace-text-muted)]">
          {messages.singleUseHint}
        </p>
      ) : null}
      {phase === "invalid" ? (
        <a
          className="inline-flex min-h-11 items-center font-semibold text-[var(--workspace-accent)] underline-offset-4 hover:underline"
          href="/login?authError=invalidRecoveryLink"
        >
          {messages.backToSignIn}
        </a>
      ) : null}
      {phase === "needs-email" ? (
        <a className="inline-flex min-h-11 items-center text-sm underline" href="/forgot-password">{messages.requestLink}</a>
      ) : phase === "missing" || phase === "invalid" ? <RecoveryCodeForm recoveryIntent={recoveryIntent!} /> : phase === "ready" ? (
        <a className="inline-flex min-h-11 items-center text-sm underline" href={`/auth/recovery-redirect?${new URLSearchParams({ recovery_intent: recoveryIntent! })}`}>{messages.codeFallback}</a>
      ) : null}
    </div>
  );
}

async function establishRecoverySession() {
  // Capture every one-time value before the first await. History changes are
  // observed by the App Router and may remount this segment.
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  const code = query.get("code");
  const next = query.get("next");
  const recoveryIntent = query.get(PASSWORD_RECOVERY_INTENT_PARAMETER);
  const hasError =
    query.has("error")
    || query.has("error_code")
    || hash.has("error")
    || hash.has("error_code");

  if (recoveryStarted) return;
  recoveryStarted = true;

  scrubRecoveryLocation();

  if (hasError) {
    leaveForLogin();
    return;
  }

  let authMutationStarted = false;
  try {
    await assertClientMutationAllowedAction();
    const supabase = createClient();

    if (code) {
      // A rejected exchange can still consume the code or change local cookie
      // state. Never retry it in this document after this point.
      authMutationStarted = true;
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        leaveForRecoveryCleanup();
        return;
      }
    } else {
      if (hash.get("type") !== "recovery") {
        leaveForLogin();
        return;
      }
      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");

      if (!accessToken || !refreshToken) {
        leaveForLogin();
        return;
      }

      authMutationStarted = true;
      const { error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error) {
        leaveForRecoveryCleanup();
        return;
      }
    }

    const response = await fetch("/auth/recovery-session", {
      body: JSON.stringify({ next, recoveryIntent }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    if (!response.ok) {
      leaveForRecoveryCleanup();
      return;
    }

    // A document navigation guarantees the reset page's server layout sees
    // the newly established recovery session and proof cookies.
    window.location.replace("/reset-password");
  } catch {
    if (authMutationStarted) {
      leaveForRecoveryCleanup();
      return;
    }
    leaveForLogin();
  }
}

function subscribeToLocationHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

function readLocationHash() {
  return window.location.hash;
}

function readServerLocationHash() {
  return null;
}

function scrubRecoveryLocation() {
  window.history.replaceState(null, "", window.location.pathname);
}

function leaveForLogin() {
  window.location.replace("/login?authError=invalidRecoveryLink");
}

function leaveForRecoveryCleanup() {
  window.location.replace("/logout?recoveryInvalid=true");
}
