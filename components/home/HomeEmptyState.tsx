import Link from "next/link";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";

export function HomeEmptyState({
  actionLabel,
  className = "",
  href,
  text,
}: {
  actionLabel?: string;
  className?: string;
  href?: string;
  text: string;
}) {
  return (
    <div
      className={`rounded-xl border border-dashed border-[var(--workspace-border-strong)] px-4 py-5 text-sm text-[var(--workspace-text-muted)] ${className}`}
    >
      <p>{text}</p>
      {href && actionLabel ? (
        <Link
          className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg font-semibold text-[var(--workspace-accent-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--workspace-focus)] focus-visible:ring-offset-2"
          href={href}
        >
          {actionLabel}
          <WorkspaceIcon className="size-4" name="arrowRight" />
        </Link>
      ) : null}
    </div>
  );
}
