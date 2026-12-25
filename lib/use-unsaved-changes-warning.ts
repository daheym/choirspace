"use client";

import { useEffect } from "react";

type NavigationEventLike = Event & {
  destination?: {
    url?: string;
  };
  downloadRequest?: string | null;
  hashChange?: boolean;
  navigationType?: string;
};

type WindowWithNavigation = Window & {
  navigation?: EventTarget;
};

const dirtyScopes = new Map<symbol, string>();
let listenersInstalled = false;
let navigationApproved = false;
let approvalResetTimer: number | null = null;

function currentWarningMessage() {
  return dirtyScopes.values().next().value as string | undefined;
}

function hasUnsavedChanges() {
  return dirtyScopes.size > 0;
}

function resetNavigationApproval() {
  navigationApproved = false;

  if (approvalResetTimer !== null) {
    window.clearTimeout(approvalResetTimer);
    approvalResetTimer = null;
  }
}

function approveNavigationBriefly() {
  navigationApproved = true;

  if (approvalResetTimer !== null) {
    window.clearTimeout(approvalResetTimer);
  }

  approvalResetTimer = window.setTimeout(resetNavigationApproval, 1_000);
}

function confirmNavigation() {
  if (!hasUnsavedChanges() || navigationApproved) {
    return true;
  }

  const message = currentWarningMessage();
  const approved = message ? window.confirm(message) : true;

  if (approved) {
    approveNavigationBriefly();
  }

  return approved;
}

function isSameDocumentLocation(url: string) {
  try {
    const current = new URL(window.location.href);
    const destination = new URL(url, current);

    return (
      destination.origin === current.origin &&
      destination.pathname === current.pathname &&
      destination.search === current.search
    );
  } catch {
    return false;
  }
}

function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (!hasUnsavedChanges() || navigationApproved) {
    return;
  }

  event.preventDefault();
  event.returnValue = "";
}

function handleDocumentClick(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }

  const target = event.target;
  const anchor =
    target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;

  if (
    !anchor ||
    anchor.download ||
    (anchor.target && anchor.target !== "_self") ||
    anchor.href.startsWith("javascript:") ||
    isSameDocumentLocation(anchor.href)
  ) {
    return;
  }

  if (!confirmNavigation()) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

function handleNavigate(event: Event) {
  const navigationEvent = event as NavigationEventLike;
  const destinationUrl = navigationEvent.destination?.url;

  if (
    event.defaultPrevented ||
    navigationEvent.downloadRequest ||
    navigationEvent.hashChange ||
    (navigationEvent.navigationType !== "reload" &&
      destinationUrl &&
      isSameDocumentLocation(destinationUrl))
  ) {
    return;
  }

  if (!confirmNavigation() && event.cancelable) {
    event.preventDefault();
  }
}

function installListeners() {
  if (listenersInstalled) {
    return;
  }

  window.addEventListener("beforeunload", handleBeforeUnload);
  document.addEventListener("click", handleDocumentClick, true);
  (window as WindowWithNavigation).navigation?.addEventListener(
    "navigate",
    handleNavigate,
  );
  listenersInstalled = true;
}

function uninstallListeners() {
  if (!listenersInstalled) {
    return;
  }

  window.removeEventListener("beforeunload", handleBeforeUnload);
  document.removeEventListener("click", handleDocumentClick, true);
  (window as WindowWithNavigation).navigation?.removeEventListener(
    "navigate",
    handleNavigate,
  );
  listenersInstalled = false;
  resetNavigationApproval();
}

export function useUnsavedChangesWarning(active: boolean, message: string) {
  useEffect(() => {
    if (!active) {
      return;
    }

    const scope = Symbol("unsaved-changes");
    dirtyScopes.set(scope, message);
    installListeners();

    return () => {
      dirtyScopes.delete(scope);

      if (!hasUnsavedChanges()) {
        uninstallListeners();
      }
    };
  }, [active, message]);
}
