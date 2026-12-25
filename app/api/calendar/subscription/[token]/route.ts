import { getTranslations } from "next-intl/server";
import { compactCalendarDescription } from "@/lib/calendar";
import {
  createCalendarSubscriptionIcs,
  type CalendarSubscriptionEvent,
} from "@/lib/calendar-subscriptions/ics";
import { isCalendarSubscriptionToken } from "@/lib/calendar-subscriptions/crypto";
import { readCalendarSubscriptionFeed } from "@/lib/calendar-subscriptions/repository";
import { getValidLocale } from "@/i18n/config";
import { isRehearsalType } from "@/lib/rehearsals";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
} as const;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const routeToken = (await params).token;
  if (!routeToken.endsWith(".ics")) return unavailableResponse();

  const token = routeToken.slice(0, -4);
  if (!isCalendarSubscriptionToken(token)) return unavailableResponse();

  let rows: Awaited<ReturnType<typeof readCalendarSubscriptionFeed>>;
  try {
    rows = await readCalendarSubscriptionFeed(token);
  } catch {
    return new Response(null, { status: 503, headers: privateHeaders });
  }
  if (!rows) return unavailableResponse();

  const metadata = rows[0];
  const locale = getValidLocale(metadata.organization_locale);
  const [memberHome, profile] = await Promise.all([
    getTranslations({ locale, namespace: "memberHome" }),
    getTranslations({ locale, namespace: "profile.calendarSubscription" }),
  ]);
  const events = rows.flatMap((row): CalendarSubscriptionEvent[] => {
    if (
      !row.event_kind ||
      !row.event_id ||
      !row.starts_at ||
      !row.updated_at
    ) {
      return [];
    }

    if (row.event_kind === "rehearsal") {
      const rehearsalType = isRehearsalType(row.rehearsal_type ?? "")
        ? row.rehearsal_type
        : "regular";
      const typeLabel = memberHome(`rehearsalTypes.${rehearsalType}`);
      return [
        {
          sourceId: row.event_id,
          sourceKind: "rehearsal",
          summary: row.ensemble_name
            ? profile("rehearsalSummary", {
                ensembleName: row.ensemble_name,
                rehearsalType: typeLabel,
              })
            : typeLabel,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          location: row.location,
          description: null,
          isCancelled: row.is_cancelled === true,
          updatedAt: row.updated_at,
        },
      ];
    }

    if (
      (row.event_kind !== "concert" &&
        row.event_kind !== "calendar_event") ||
      !row.title
    ) {
      return [];
    }

    return [
      {
        sourceId: row.event_id,
        sourceKind: row.event_kind,
        summary: row.title,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        location: row.location,
        description: compactCalendarDescription(row.description),
        isCancelled: row.is_cancelled === true,
        updatedAt: row.updated_at,
      },
    ];
  });

  try {
    const body = createCalendarSubscriptionIcs({
      calendarName: profile("feedName", {
        organizationName: metadata.organization_name,
      }),
      timezone: metadata.organization_timezone,
      events,
    });
    return new Response(body, {
      headers: {
        ...privateHeaders,
        "Content-Disposition": 'inline; filename="choirspace.ics"',
        "Content-Type": "text/calendar; charset=utf-8",
      },
    });
  } catch {
    return new Response(null, { status: 500, headers: privateHeaders });
  }
}

function unavailableResponse() {
  return new Response(null, { status: 404, headers: privateHeaders });
}
