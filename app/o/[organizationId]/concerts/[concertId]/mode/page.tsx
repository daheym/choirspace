import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ConcertModeShell } from "@/components/concerts/ConcertModeShell";
import { loadConcertMode } from "@/lib/concerts/concert-mode-server";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getOrganizationRouteContextOrNotFound } from "../../../_route-context";

export default async function ConcertModePage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ concertId: string; organizationId: string }>;
  searchParams: Promise<{ ensemble?: string; prepare?: string }>;
}>) {
  const [{ concertId, organizationId }, query, t] = await Promise.all([
    params,
    searchParams,
    getTranslations("concertMode"),
  ]);
  const context = await getOrganizationRouteContextOrNotFound(organizationId);
  const result = await loadConcertMode(context, concertId, query.ensemble);
  if (!result) notFound();
  const exitHref = buildOrganizationScopedPath(context.organizationId, [
    "concerts",
    concertId,
  ]);

  if (result.kind === "choose_ensemble") {
    return (
      <main className="mx-auto max-w-xl space-y-6 px-4 py-8 sm:px-6">
        <Link className="text-sm font-semibold text-teal-800 underline" href={exitHref}>
          {t("backToConcert")}
        </Link>
        <header className="space-y-2">
          <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
            {t("title")}
          </p>
          <h1 className="text-3xl font-bold text-slate-950">
            {result.concert.title}
          </h1>
          <p className="text-slate-600">{t("chooseEnsembleDescription")}</p>
        </header>
        <div className="space-y-2">
          {result.ensembles.map((ensemble) => (
            <Link
              className="flex min-h-14 items-center justify-between rounded-xl border border-slate-200 bg-white px-4 font-semibold text-slate-950 shadow-sm hover:border-teal-600"
              href={`${buildOrganizationScopedPath(context.organizationId, [
                "concerts",
                concertId,
                "mode",
              ])}?ensemble=${encodeURIComponent(ensemble.id)}${
                query.prepare === "1" ? "&prepare=1" : ""
              }`}
              key={ensemble.id}
            >
              {ensemble.name}
              <span aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      </main>
    );
  }

  return (
    <ConcertModeShell
      exitHref={exitHref}
      model={result.model}
      showOfflinePanelInitially={query.prepare === "1"}
    />
  );
}
