import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import type { SupabaseSessionResult } from "@/lib/offline/session-classification";

export type PwaSessionBoundaryAction =
  | Readonly<{ kind: "cleanup_private_storage" }>
  | Readonly<{ kind: "reconcile_authenticated_user"; userId: string }>
  | Readonly<{ kind: "require_reauthentication" }>;

export type PwaSessionBoundaryState = Readonly<{
  deferredSignedOut: boolean;
  inspectionsInFlight: number;
  staleRefreshToken: boolean;
}>;

export type PwaSessionBoundaryTransition = Readonly<{
  actions: readonly PwaSessionBoundaryAction[];
  state: PwaSessionBoundaryState;
}>;

export function createPwaSessionBoundaryState(): PwaSessionBoundaryState {
  return {
    deferredSignedOut: false,
    inspectionsInFlight: 0,
    staleRefreshToken: false,
  };
}

export function requiresPrivateOfflineCleanup(
  storedUserId: string | null,
  authenticatedUserId: string,
) {
  return storedUserId !== null && storedUserId !== authenticatedUserId;
}

export function sessionExpiredLoginPath(pathname: string, search: string) {
  if (pathname === "/login") return null;
  const parameters = new URLSearchParams({
    authError: "sessionExpired",
    next: `${pathname}${search}`,
  });
  return `/login?${parameters}`;
}

export function beginPwaSessionInspection(
  state: PwaSessionBoundaryState,
): PwaSessionBoundaryState {
  return {
    ...state,
    inspectionsInFlight: state.inspectionsInFlight + 1,
  };
}

export function completePwaSessionInspection(
  state: PwaSessionBoundaryState,
  result: SupabaseSessionResult,
): PwaSessionBoundaryTransition {
  const inspectionsInFlight = Math.max(0, state.inspectionsInFlight - 1);

  if (result.kind === "authenticated") {
    return {
      actions: [{
        kind: "reconcile_authenticated_user",
        userId: result.session.user.id,
      }],
      state: {
        deferredSignedOut: false,
        inspectionsInFlight,
        staleRefreshToken: false,
      },
    };
  }

  if (result.kind === "stale_refresh_token") {
    return {
      actions: [{ kind: "require_reauthentication" }],
      state: {
        deferredSignedOut: false,
        inspectionsInFlight,
        staleRefreshToken: true,
      },
    };
  }

  if (result.kind === "explicit_rejection") {
    return {
      actions: [{ kind: "cleanup_private_storage" }],
      state: {
        deferredSignedOut: false,
        inspectionsInFlight,
        staleRefreshToken: false,
      },
    };
  }

  if (
    // auth-js may emit SIGNED_OUT before a retryable refresh reports that the
    // network is unavailable. Only a confirmed session absence turns that
    // deferred event into destructive cleanup.
    result.kind === "no_session" &&
    inspectionsInFlight === 0 &&
    state.deferredSignedOut &&
    !state.staleRefreshToken
  ) {
    return {
      actions: [{ kind: "cleanup_private_storage" }],
      state: {
        deferredSignedOut: false,
        inspectionsInFlight,
        staleRefreshToken: false,
      },
    };
  }

  return {
    actions: [],
    state: { ...state, inspectionsInFlight },
  };
}

export function failPwaSessionInspection(
  state: PwaSessionBoundaryState,
): PwaSessionBoundaryTransition {
  return {
    actions: [],
    state: {
      ...state,
      inspectionsInFlight: Math.max(0, state.inspectionsInFlight - 1),
    },
  };
}

export function handlePwaAuthStateChange(
  state: PwaSessionBoundaryState,
  event: AuthChangeEvent,
  session: Session | null,
): PwaSessionBoundaryTransition {
  if (event === "SIGNED_OUT") {
    if (state.staleRefreshToken) {
      return { actions: [], state: { ...state, deferredSignedOut: false } };
    }
    if (state.inspectionsInFlight > 0) {
      return { actions: [], state: { ...state, deferredSignedOut: true } };
    }
    return {
      actions: [{ kind: "cleanup_private_storage" }],
      state: { ...state, deferredSignedOut: false },
    };
  }

  if (
    session &&
    (event === "INITIAL_SESSION" ||
      event === "SIGNED_IN" ||
      event === "TOKEN_REFRESHED")
  ) {
    return {
      actions: [{
        kind: "reconcile_authenticated_user",
        userId: session.user.id,
      }],
      state: {
        deferredSignedOut: false,
        inspectionsInFlight: state.inspectionsInFlight,
        staleRefreshToken: false,
      },
    };
  }

  return { actions: [], state };
}
