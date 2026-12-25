"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { assertClientMutationAllowedAction } from "@/lib/actions/write-freeze";
import { createClient } from "@/lib/supabase/client";
import {
  readEmailActionCredential,
  type EmailActionCredential,
} from "@/lib/supabase/email-action-link";

const allowedInvitationEmailActions = ["invite", "magiclink"] as const;

/**
 * Invitation ids this browser document has already begun consuming.
 *
 * Module scope on purpose: a component-level ref does not survive a remount,
 * and this component *is* remounted while it works. Anything that re-renders
 * the `/auth/invitation` segment -- including a history scrub -- must join the
 * first run rather than submit the same one-time credential again.
 */
const startedInvitations = new Set<string>();

type InvitationSessionMessages = Readonly<{
  backToSignIn: string;
  checking: string;
  confirm: string;
  confirming: string;
  continue: string;
  invalid: string;
  singleUseHint: string;
}>;

type InvitationSessionHandlerProps = Readonly<{
  messages: InvitationSessionMessages;
  setupOnly?: boolean;
}>;

/**
 * Confirms an invitation/setup email explicitly, then completes its handoff.
 *
 * New Choirspace email templates put `token_hash` in the URL fragment. Merely
 * opening the page is inert: `verifyOtp` runs only from the Continue button.
 * The legacy code/access-token branches stay in place for links issued before
 * the template rollout.
 */
export function InvitationSessionHandler({
  messages,
  setupOnly = false,
}: InvitationSessionHandlerProps) {
  const hash = useSyncExternalStore(
    subscribeToLocationHash,
    readLocationHash,
    readServerLocationHash,
  );
  const emailAction = hash === null
    ? null
    : readEmailActionCredential(hash, allowedInvitationEmailActions);
  const [operationPhase, setOperationPhase] = useState<"idle" | "invalid" | "working">("idle");

  useEffect(() => {
    if (hash === null) return;
    const initialEmailAction = readEmailActionCredential(
      hash,
      allowedInvitationEmailActions,
    );

    if (initialEmailAction.status === "ready") return;

    if (initialEmailAction.status === "invalid") {
      scrubLocationHash();
      return;
    }

    void establishSessionAndAccept(setupOnly, null).catch(() => {
      leaveForLogin(
        setupOnly ? "setupLinkInvalid" : "invitationInvalid",
        "session-handoff-failed",
      );
    });
  }, [hash, setupOnly]);

  function confirmEmailAction() {
    if (emailAction?.status !== "ready" || operationPhase !== "idle") {
      setOperationPhase("invalid");
      return;
    }

    setOperationPhase("working");
    void establishSessionAndAccept(setupOnly, emailAction.credential).catch(() => {
      leaveForLogin(
        setupOnly ? "setupLinkInvalid" : "invitationInvalid",
        "session-handoff-failed",
      );
    });
  }

  const phase = operationPhase === "working"
    ? "working"
    : operationPhase === "invalid" || emailAction?.status === "invalid"
      ? "invalid"
      : emailAction?.status === "ready"
        ? "ready"
        : "checking";
  const invalidLinkError = setupOnly ? "setupLinkInvalid" : "invitationInvalid";
  const description = phase === "ready"
    ? messages.confirm
    : phase === "invalid"
      ? messages.invalid
      : messages.checking;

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
          href={`/login?authError=${invalidLinkError}`}
        >
          {messages.backToSignIn}
        </a>
      ) : null}
    </div>
  );
}

async function establishSessionAndAccept(
  setupOnly: boolean,
  credential: EmailActionCredential | null,
) {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const code = query.get("code");
  const invitationId = setupOnly ? "account-setup" : query.get("invitation");
  const runKey = invitationId ?? `${window.location.pathname}${window.location.search}`;
  const invalidLinkError = setupOnly ? "setupLinkInvalid" : "invitationInvalid";
  const hasError =
    query.has("error")
    || query.has("error_code")
    || hash.has("error")
    || hash.has("error_code");

  if (startedInvitations.has(runKey)) {
    traceInvitationOutcome("re-entered; the first run owns this invitation");
    return;
  }
  startedInvitations.add(runKey);

  // Capture first, mark the run as owned, then remove all credentials. Next
  // observes replaceState and may remount this segment synchronously.
  scrubLocationHash();

  if (hasError) {
    leaveForLogin(setupOnly ? "setupLinkInvalid" : "invitationExpired", "auth-link-error");
    return;
  }

  if (!invitationId) {
    leaveForLogin(invalidLinkError, "no-invitation-id");
    return;
  }

  await assertClientMutationAllowedAction();
  const supabase = createClient();

  if (credential) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: credential.tokenHash,
      type: credential.type,
    });
    if (error) {
      traceInvitationOutcome("token verification failed", error.message);
      leaveForLogin(invalidLinkError, "token-verification-failed");
      return;
    }
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      traceInvitationOutcome("code exchange failed", error.message);
      leaveForLogin(invalidLinkError, "code-exchange-failed");
      return;
    }
  } else {
    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");

    if (accessToken && refreshToken) {
      const { error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error) {
        traceInvitationOutcome("setSession failed", error.message);
        leaveForLogin(invalidLinkError, "set-session-failed");
        return;
      }
    } else {
      // No credentials in the URL. This is the resumed case: an already
      // signed-in recipient, or the authenticated server continuation.
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        leaveForLogin(invalidLinkError, "no-session");
        return;
      }
    }
  }

  if (setupOnly) {
    leaveFor("/account-setup");
    return;
  }

  const response = await fetch("/auth/invitation/accept", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invitationId }),
  });
  const result = (await response.json().catch(() => null)) as
    | { destination?: string; error?: string }
    | null;

  if (!response.ok || !result?.destination) {
    // The signed-in identity is not the one this link belongs to. Clearing
    // the local session makes the invited-address instruction actionable and
    // prevents a link from ever attaching to the wrong account.
    traceInvitationOutcome(
      "acceptance refused",
      `${response.status} ${result?.error ?? "unknown"}`,
    );
    await supabase.auth.signOut({ scope: "local" });
    const authError =
      result?.error === "invitation_expired"
        ? "invitationExpired"
        : result?.error === "invitation_wrong_account"
          ? "invitationWrongAccount"
          : "invitationInvalid";
    leaveForLogin(authError, "accept-refused");
    return;
  }

  traceInvitationOutcome("accepted; leaving for", result.destination);
  leaveFor(result.destination);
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

function scrubLocationHash() {
  window.history.replaceState(
    null,
    "",
    `${window.location.pathname}${window.location.search}`,
  );
}

/** Ends this document so the next server render sees the new Auth cookies. */
function leaveFor(destination: string) {
  window.location.replace(destination);
}

/** Records only a fixed stage vocabulary: never tokens, addresses or ids. */
function traceInvitationOutcome(stage: string, detail?: string) {
  console.info(`[invitation] ${stage}${detail ? `: ${detail}` : ""}`);
}

function leaveForLogin(authError: string, stage: InvitationFailureStage) {
  traceInvitationOutcome(stage);
  leaveFor(`/login?authError=${authError}`);
}

type InvitationFailureStage =
  | "auth-link-error"
  | "no-invitation-id"
  | "token-verification-failed"
  | "code-exchange-failed"
  | "set-session-failed"
  | "no-session"
  | "session-handoff-failed"
  | "accept-refused";
