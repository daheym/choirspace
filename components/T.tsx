"use client";

import { useTranslations } from "next-intl";

export function T({ id }: { id: string }) {
  const [namespace, ...keyParts] = id.split(".");
  const t = useTranslations(namespace);

  return <>{t(keyParts.join("."))}</>;
}
