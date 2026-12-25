import "server-only";

import { isCalendarSubscriptionToken } from "./crypto";

import { getSiteUrl } from "@/lib/supabase/config";
import { siteOrigin } from "@/lib/supabase/project-target.mjs";

export function getCalendarSubscriptionOrigin(value = getSiteUrl()) {
  return siteOrigin(value);
}

export function buildCalendarSubscriptionUrls(
  token: string,
  origin = getCalendarSubscriptionOrigin(),
) {
  if (!isCalendarSubscriptionToken(token)) {
    throw new Error("Invalid calendar subscription token.");
  }

  const httpsUrl = new URL(
    `/api/calendar/subscription/${token}.ics`,
    siteOrigin(origin),
  ).toString();
  const webcalUrl = httpsUrl.replace(/^https?:/u, "webcal:");

  return Object.freeze({
    httpsUrl,
    webcalUrl,
  });
}
