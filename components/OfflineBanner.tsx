"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { offlineRuntimeStateEvent } from "@/lib/offline/runtime-events";

export function OfflineBanner() {
  const t = useTranslations("offline.banner");
  const pathname = usePathname();
  const organizationPath = pathname?.match(/^\/o\/[0-9a-f-]+(?=\/|$)/u)?.[0];
  const [networkOffline, setNetworkOffline] = useState(false);
  const [offlineRuntime, setOfflineRuntime] = useState(false);

  useEffect(() => {
    const updateOnlineStatus = () => setNetworkOffline(!navigator.onLine);
    const updateRuntimeStatus = (event: Event) => {
      setOfflineRuntime(
        (event as CustomEvent<{ active?: boolean }>).detail?.active === true,
      );
    };

    updateOnlineStatus();
    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);
    window.addEventListener(offlineRuntimeStateEvent, updateRuntimeStatus);

    return () => {
      window.removeEventListener("online", updateOnlineStatus);
      window.removeEventListener("offline", updateOnlineStatus);
      window.removeEventListener(offlineRuntimeStateEvent, updateRuntimeStatus);
    };
  }, []);

  if (!networkOffline && !offlineRuntime) {
    return null;
  }

  return (
    <aside className="sticky top-0 z-50 border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-sm">
      <div className="mx-auto grid max-w-3xl gap-2 sm:grid-cols-[auto_1fr_1fr] sm:items-start">
        <div>
          <p className="font-bold">{t("title")}</p>
          <a className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2" href={organizationPath ? `${organizationPath}/offline` : "/offline"}>{t("overview")}</a>
        </div>
        <p>
          <span className="font-semibold">{t("availableLabel")}</span>{" "}
          {t("available")}
        </p>
        <p>
          <span className="font-semibold">{t("unavailableLabel")}</span>{" "}
          {t("unavailable")}
        </p>
      </div>
    </aside>
  );
}
