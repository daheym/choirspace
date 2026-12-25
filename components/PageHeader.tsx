export function PageHeader({
  children,
  title,
}: {
  children?: React.ReactNode;
  title: string;
}) {
  return (
    <header className="border-b border-[var(--workspace-border)] pb-5">
      <h1 className="text-2xl font-bold tracking-[-0.025em] text-[var(--workspace-text)] sm:text-3xl">
        {title}
      </h1>
      {children ? (
        <div className="mt-2 max-w-2xl text-sm leading-6 text-[var(--workspace-text-muted)] sm:text-base">
          {children}
        </div>
      ) : null}
    </header>
  );
}
