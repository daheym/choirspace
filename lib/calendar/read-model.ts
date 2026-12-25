import "server-only";

import { getTranslations } from "next-intl/server";
import {
  calendarEventToCalendarItem,
  concertToCalendarItem,
  pastCalendarItems,
  rehearsalToCalendarItem,
  upcomingCalendarItems,
  type CalendarItem,
} from "@/lib/calendar";
import {
  activeCalendarPeriodOrFilter,
  pastCalendarPeriodOrFilter,
} from "@/lib/calendar-period";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import type { CalendarEvent, Project, Rehearsal } from "@/types/database";
import type { VoiceGroupAudienceLink } from "@/lib/voice-groups";
import {
  REHEARSAL_VOICE_GROUP_RELATION,
  REHEARSAL_VOICE_GROUPS_RELATION,
} from "@/lib/rehearsal-relations";

type MemberCalendarRehearsal = Rehearsal & {
  rehearsal_voice_groups?: VoiceGroupAudienceLink[];
};

export type CalendarReadContext = Pick<
  OrganizationRouteContext,
  "supabase" | "choirContext"
>;

export async function loadMemberCalendarItems(
  context: CalendarReadContext,
  period: "upcoming" | "past",
  now = new Date(),
): Promise<CalendarItem[]> {
  const memberHome = await getTranslations("memberHome");
  const { supabase } = context;
  const nowIso = now.toISOString();
  const ascending = period === "upcoming";

  let rehearsalsQuery = supabase
    .from("rehearsals")
    .select(
      `*, ${REHEARSAL_VOICE_GROUPS_RELATION}(voice_group_id, ${REHEARSAL_VOICE_GROUP_RELATION}(id, name, short_name, sort_order, is_active))`,
    )
    .is("member_hidden_at", null);
  let concertsQuery = supabase
    .from("projects")
    .select("*")
    .eq("is_published", true);
  let calendarEventsQuery = supabase
    .from("calendar_events")
    .select("*")
    .eq("visibility", "members")
    .is("member_hidden_at", null);

  rehearsalsQuery =
    period === "upcoming"
      ? rehearsalsQuery.or(activeCalendarPeriodOrFilter(nowIso))
      : rehearsalsQuery.or(pastCalendarPeriodOrFilter(nowIso));
  concertsQuery =
    period === "upcoming"
      ? concertsQuery.gte("starts_at", nowIso)
      : concertsQuery.lt("starts_at", nowIso);
  calendarEventsQuery =
    period === "upcoming"
      ? calendarEventsQuery.or(activeCalendarPeriodOrFilter(nowIso))
      : calendarEventsQuery.or(pastCalendarPeriodOrFilter(nowIso));

  const [{ data: rehearsals }, { data: concerts }, { data: calendarEvents }] =
    await Promise.all([
      rehearsalsQuery.order("starts_at", { ascending }),
      concertsQuery.order("starts_at", { ascending, nullsFirst: false }),
      calendarEventsQuery.order("starts_at", { ascending }),
    ]);
  const choirRehearsals = ((rehearsals ?? []) as MemberCalendarRehearsal[]);
  const choirConcerts = ((concerts ?? []) as Project[]).filter(
    (concert) =>
      concert.is_published,
  );
  const choirEvents = ((calendarEvents ?? []) as CalendarEvent[]).filter(
    (event) =>
      event.visibility === "members" &&
      !event.member_hidden_at,
  );
  const items = [
    ...choirRehearsals.map((rehearsal) =>
      rehearsalToCalendarItem(rehearsal, memberHome),
    ),
    ...choirConcerts.flatMap((concert) => {
      const item = concertToCalendarItem(concert);
      return item ? [item] : [];
    }),
    ...choirEvents.map(calendarEventToCalendarItem),
  ];

  return period === "upcoming"
    ? upcomingCalendarItems(items, now)
    : pastCalendarItems(items, now);
}
