import {
  memberHomeDateParts,
  memberHomeFullDate,
} from "@/lib/member-home-format";

export function HomeDateBlock({
  className = "",
  locale,
  startsAt,
}: {
  className?: string;
  locale: string;
  startsAt: string;
}) {
  const date = memberHomeDateParts(startsAt, locale);

  return (
    <time
      aria-label={memberHomeFullDate(startsAt, locale)}
      className={`inline-flex min-h-20 min-w-20 shrink-0 flex-col items-center justify-center rounded-xl border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface-muted)] px-3 py-2 text-center text-[var(--workspace-accent-text)] ${className}`}
      dateTime={startsAt}
    >
      <span className="text-[0.68rem] font-bold uppercase tracking-[0.16em]">
        {date.weekday}
      </span>
      <span className="text-2xl font-bold leading-tight">{date.day}</span>
      <span className="text-[0.68rem] font-bold uppercase tracking-[0.14em]">
        {date.month}
      </span>
    </time>
  );
}
