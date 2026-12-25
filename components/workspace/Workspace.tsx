import type { ComponentPropsWithoutRef, ReactNode } from "react";
import Link from "next/link";
import { WorkspaceIcon, type WorkspaceIconName } from "@/components/workspace/WorkspaceIcon";

function classes(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export function WorkspacePage({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={classes("space-y-6 sm:space-y-8", className)}>{children}</div>;
}

export function WorkspacePageHeader({
  actions,
  children,
  description,
  eyebrow,
  title,
}: {
  actions?: ReactNode;
  children?: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  title: ReactNode;
}) {
  return (
    <header className="border-b border-[var(--workspace-border)] pb-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 max-w-3xl">
          {eyebrow ? (
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--workspace-accent-text)]">
              {eyebrow}
            </p>
          ) : null}
          <h1 className={classes("text-2xl font-bold tracking-[-0.025em] text-[var(--workspace-text)] sm:text-3xl", Boolean(eyebrow) && "mt-1.5")}>
            {title}
          </h1>
          {description ? (
            <div className="mt-2 max-w-2xl text-sm leading-6 text-[var(--workspace-text-muted)] sm:text-base">
              {description}
            </div>
          ) : null}
          {children}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

export function WorkspaceSection({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"section">) {
  return (
    <section className={classes("space-y-3", className)} {...props}>
      {children}
    </section>
  );
}

export function WorkspaceSectionHeader({
  action,
  description,
  label,
  title,
}: {
  action?: ReactNode;
  description?: ReactNode;
  label?: ReactNode;
  title: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        {label ? (
          <p className="text-[0.7rem] font-bold uppercase tracking-[0.13em] text-[var(--workspace-text-muted)]">
            {label}
          </p>
        ) : null}
        <h2 className={classes("text-lg font-bold tracking-[-0.015em] text-[var(--workspace-text)] sm:text-xl", Boolean(label) && "mt-1")}>
          {title}
        </h2>
        {description ? <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function WorkspaceModule({
  children,
  className,
  tone = "default",
  ...props
}: ComponentPropsWithoutRef<"section"> & {
  tone?: "default" | "muted" | "raised";
}) {
  return (
    <section
      className={classes(
        "rounded-xl border border-[var(--workspace-border)] p-4 sm:p-5",
        tone === "default" && "bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]",
        tone === "muted" && "bg-[var(--workspace-surface-muted)]",
        tone === "raised" && "bg-[var(--workspace-surface-raised)] shadow-[var(--workspace-shadow-raised)]",
        className,
      )}
      {...props}
    >
      {children}
    </section>
  );
}

export function WorkspaceModuleHeader({
  action,
  icon,
  label,
  title,
}: {
  action?: ReactNode;
  icon?: WorkspaceIconName;
  label?: ReactNode;
  title: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4 border-b border-[var(--workspace-border)] pb-3">
      <div className="flex min-w-0 items-start gap-2.5">
        {icon ? <WorkspaceIcon className="mt-0.5 size-4 shrink-0 text-[var(--workspace-accent)]" name={icon} /> : null}
        <div className="min-w-0">
          {label ? <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">{label}</p> : null}
          <h2 className="font-bold text-[var(--workspace-text)]">{title}</h2>
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function WorkspaceToolbar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={classes("flex flex-col gap-3 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-3 sm:flex-row sm:flex-wrap sm:items-center", className)}>
      {children}
    </div>
  );
}

export function WorkspaceList({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    // No `overflow-hidden` here: it would clip the row-level "More" action
    // menus (which render as absolutely-positioned popovers) whenever they
    // needed to extend past the list's own box, hiding their options on the
    // last row(s). The rounded-corner look is preserved by rounding the
    // first/last row instead of clipping the whole list.
    <ul
      className={classes(
        "divide-y divide-[var(--workspace-border)] rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] [&>li:first-child]:rounded-t-xl [&>li:last-child]:rounded-b-xl",
        className,
      )}
    >
      {children}
    </ul>
  );
}

export function WorkspaceEmptyState({
  actionHref,
  actionLabel,
  children,
  icon = "fileText",
}: {
  actionHref?: string;
  actionLabel?: ReactNode;
  children: ReactNode;
  icon?: WorkspaceIconName;
}) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--workspace-border-strong)] bg-[var(--workspace-surface-muted)] px-5 py-7 text-center">
      <WorkspaceIcon className="mx-auto size-5 text-[var(--workspace-text-muted)]" name={icon} />
      <div className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--workspace-text-muted)]">{children}</div>
      {actionHref && actionLabel ? (
        <Link className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[var(--workspace-accent-text)]" href={actionHref}>
          {actionLabel}
          <WorkspaceIcon className="size-4" name="arrowRight" />
        </Link>
      ) : null}
    </div>
  );
}

const statusToneClasses = {
  accent: "border-[var(--workspace-border-strong)] bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]",
  danger: "border-[var(--danger-border)] bg-[var(--workspace-danger-soft)] text-[var(--workspace-danger)]",
  info: "border-[var(--info-border)] bg-[var(--workspace-info-soft)] text-[var(--workspace-info)]",
  neutral: "border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] text-[var(--workspace-text-muted)]",
  success: "border-[var(--workspace-success-border)] bg-[var(--workspace-success-soft)] text-[var(--workspace-success)]",
  warning: "border-[var(--warning-border)] bg-[var(--workspace-warning-soft)] text-[var(--workspace-warning)]",
} as const;

export function WorkspaceStatusChip({
  children,
  multiline = false,
  tone = "neutral",
}: {
  children: ReactNode;
  multiline?: boolean;
  tone?: keyof typeof statusToneClasses;
}) {
  return (
    <span className={classes(
      "inline-flex min-h-7 items-center border px-2.5 py-1 text-[0.7rem] font-bold",
      multiline
        ? "max-w-full shrink-0 justify-center rounded-[0.875rem] text-center text-balance leading-[1.35]"
        : "rounded-full leading-none",
      statusToneClasses[tone],
    )}>
      {children}
    </span>
  );
}

export function WorkspaceStat({
  compactOnMobile = false,
  label,
  value,
}: {
  compactOnMobile?: boolean;
  label: ReactNode;
  value: ReactNode;
}) {
  return (
    <div className={classes(
      "min-w-0 border-l-2 border-[var(--workspace-border-strong)] pl-3 [overflow-wrap:anywhere]",
      compactOnMobile && "max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-1 max-sm:pl-2",
    )}>
      <p className="text-[0.68rem] font-bold uppercase tracking-[0.11em] text-[var(--workspace-text-muted)]">{label}</p>
      <p className={classes("mt-1 text-xl font-bold tabular-nums text-[var(--workspace-text)]", compactOnMobile && "max-sm:mt-0 max-sm:text-base")}>{value}</p>
    </div>
  );
}

export function WorkspaceActionLink({
  children,
  className,
  href,
  variant = "secondary",
}: {
  children: ReactNode;
  className?: string;
  href: string;
  variant?: "primary" | "secondary" | "quiet";
}) {
  return (
    <Link
      className={classes(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold",
        variant === "primary" && "bg-[var(--workspace-accent)] text-[var(--workspace-on-accent)] hover:bg-[var(--workspace-accent-hover)]",
        variant === "secondary" && "border border-[var(--workspace-border)] bg-[var(--workspace-surface)] text-[var(--workspace-text)] hover:border-[var(--workspace-border-strong)]",
        variant === "quiet" && "text-[var(--workspace-accent-text)] hover:bg-[var(--workspace-accent-soft)]",
        className,
      )}
      href={href}
    >
      {children}
    </Link>
  );
}
