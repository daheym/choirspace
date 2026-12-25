import "server-only";

import { requireActiveMember } from "@/lib/auth";
import { loadMemberCalendarItems } from "@/lib/calendar/read-model";

export async function getMemberCalendarItems(
  period: "upcoming" | "past",
) {
  const context = await requireActiveMember();
  return loadMemberCalendarItems(context, period);
}
