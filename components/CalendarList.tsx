import { CalendarItemCard } from "@/components/CalendarItemCard";
import { getLocale, getTranslations } from "next-intl/server";
import type { CalendarItem } from "@/lib/calendar";
import { WorkspaceEmptyState } from "@/components/workspace/Workspace";

const CHOIR_TIME_ZONE = "Europe/Berlin";

export async function CalendarList({
  emptyText,
  items,
}: {
  emptyText?: string;
  items: CalendarItem[];
}) {
  const locale = await getLocale();
  const t = await getTranslations("calendar");
  const groups = groupCalendarItemsByMonth(items, locale);

  if (groups.length === 0) {
    return (
      <WorkspaceEmptyState icon="calendar">{emptyText ?? t("noUpcoming")}</WorkspaceEmptyState>
    );
  }

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section className="space-y-3" key={group.key}>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            {group.label}
          </h2>
          <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
            {group.items.map((item) => (
              <CalendarItemCard
                embedded
                item={item}
                key={`${item.type}-${item.id}`}
                labelStyle="section"
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function groupCalendarItemsByMonth(items: CalendarItem[], locale: string) {
  const groups = new Map<string, { key: string; label: string; items: CalendarItem[] }>();

  for (const item of items) {
    const date = new Date(item.startsAt);
    const key = new Intl.DateTimeFormat("en-CA", {
      timeZone: CHOIR_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
    }).format(date);

    if (!groups.has(key)) {
      groups.set(key, {
        key,
        label: new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", {
          timeZone: CHOIR_TIME_ZONE,
          month: "long",
          year: "numeric",
        }).format(date),
        items: [],
      });
    }

    groups.get(key)?.items.push(item);
  }

  return Array.from(groups.values());
}
