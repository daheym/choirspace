import type { ReactNode } from "react";

export function OwnerDetail({
  label,
  value,
}: {
  label: ReactNode;
  value: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.68rem] font-bold uppercase tracking-[0.11em] text-[var(--workspace-text-muted)]">
        {label}
      </dt>
      <dd className="mt-1 truncate font-semibold text-[var(--workspace-text)]">
        {value}
      </dd>
    </div>
  );
}
