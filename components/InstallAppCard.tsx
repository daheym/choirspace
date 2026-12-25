"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { PRODUCT_NAME } from "@/config/product";

type InstallOutcome = "accepted" | "dismissed";
type InstallContext = "checking" | "standalone" | "ios-safari" | "browser";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{
    outcome: InstallOutcome;
    platform: string;
  }>;
};

type NavigatorWithStandalone = Navigator & {
  standalone?: boolean;
};

const productNameValues = { productName: PRODUCT_NAME };

function isStandaloneMode() {
  if (typeof window === "undefined") {
    return false;
  }

  const navigatorWithStandalone = window.navigator as NavigatorWithStandalone;

  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    navigatorWithStandalone.standalone === true
  );
}

function isIosSafari() {
  if (typeof window === "undefined") {
    return false;
  }

  const userAgent = window.navigator.userAgent;
  const isAppleTouchDevice =
    /iPad|iPhone|iPod/.test(userAgent) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(userAgent) && !/CriOS|FxiOS|EdgiOS|Chrome|Android/.test(userAgent);

  return isAppleTouchDevice && isSafari;
}

function subscribeToInstallState(onStoreChange: () => void) {
  if (typeof window === "undefined") {
    return () => {};
  }

  const standaloneQuery = window.matchMedia("(display-mode: standalone)");
  const fullscreenQuery = window.matchMedia("(display-mode: fullscreen)");

  standaloneQuery.addEventListener("change", onStoreChange);
  fullscreenQuery.addEventListener("change", onStoreChange);
  window.addEventListener("appinstalled", onStoreChange);

  return () => {
    standaloneQuery.removeEventListener("change", onStoreChange);
    fullscreenQuery.removeEventListener("change", onStoreChange);
    window.removeEventListener("appinstalled", onStoreChange);
  };
}

function getInstallContextSnapshot(): InstallContext {
  if (typeof window === "undefined") {
    return "checking";
  }

  if (isStandaloneMode()) {
    return "standalone";
  }

  if (isIosSafari()) {
    return "ios-safari";
  }

  return "browser";
}

function getServerSnapshot(): InstallContext {
  return "checking";
}

export function InstallAppCard() {
  const t = useTranslations("profile.installApp");
  const installContext = useSyncExternalStore(
    subscribeToInstallState,
    getInstallContextSnapshot,
    getServerSnapshot,
  );
  const isReady = installContext !== "checking";
  const isInstalled = installContext === "standalone";
  const isIosSafariBrowser = installContext === "ios-safari";
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    function handleBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
      setMessage(null);
    }

    function handleAppInstalled() {
      setInstallPrompt(null);
      setMessage(t("accepted", productNameValues));
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [t]);

  async function requestInstall() {
    if (!installPrompt) {
      return;
    }

    const promptEvent = installPrompt;
    setInstallPrompt(null);
    setMessage(null);

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      setMessage(
        choice.outcome === "accepted"
          ? t("accepted", productNameValues)
          : t("dismissed"),
      );
    } catch {
      setMessage(t("fallbackInstruction"));
    }
  }

  return (
    <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4 sm:p-5">
      <div className="space-y-3">
        <div>
          <h2 className="font-semibold text-slate-950">
            {t("title", productNameValues)}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {t("description", productNameValues)}
          </p>
        </div>

        {isInstalled ? (
          <p className="rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-900">
            {t("installed", productNameValues)}
          </p>
        ) : null}

        {isReady && !isInstalled && installPrompt ? (
          <button
            className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
            type="button"
            onClick={requestInstall}
          >
            {t("button", productNameValues)}
          </button>
        ) : null}

        {isReady && !isInstalled && !installPrompt && isIosSafariBrowser ? (
          <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
            {t("iosInstruction")}
          </p>
        ) : null}

        {isReady && !isInstalled && !installPrompt && !isIosSafariBrowser ? (
          <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
            {t("fallbackInstruction")}
          </p>
        ) : null}

        {message && !isInstalled ? (
          <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
            {message}
          </p>
        ) : null}
      </div>
    </section>
  );
}
