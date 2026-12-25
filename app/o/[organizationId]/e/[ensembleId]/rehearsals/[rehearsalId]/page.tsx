import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { ScopedRehearsalActivityTracker } from "@/components/planning/ScopedPlanningActivity";
import { RehearsalDetail } from "@/components/RehearsalDetails";
import { PrivateRehearsalNotes } from "@/components/rehearsals/PrivateRehearsalNotes";
import { isRehearsalInArchive } from "@/lib/rehearsals";
import { loadVisibleRehearsal } from "@/lib/rehearsals/read-model";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import {
  buildEnsembleAdminRehearsalsPath,
  buildEnsembleRehearsalsPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../_route-context";

export default async function EnsembleRehearsalDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{
    ensembleId: string;
    organizationId: string;
    rehearsalId: string;
  }>;
  searchParams: Promise<{ from?: string; view?: string }>;
}) {
  const [{ ensembleId, organizationId, rehearsalId }, query, t, adminT] =
    await Promise.all([
      params,
      searchParams,
      getTranslations("rehearsals"),
      getTranslations("admin"),
    ]);
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
  );
  if (context.role === "guest") notFound();

  const rehearsal = await loadVisibleRehearsal(context, rehearsalId);
  if (!rehearsal) notFound();

  const isArchived = isRehearsalInArchive(rehearsal, new Date().toISOString());
  const isAdmin = context.role === "admin" || context.role === "owner";
  const privateNotesResult =
    isArchived && isAdmin && context.capabilities.includes("ensemble_rehearsals_management")
      ? await context.organizationContext.supabase
          .from("rehearsal_private_notes")
          .select("notes")
          .eq("ensemble_id", context.ensembleId)
          .eq("rehearsal_id", rehearsal.id)
          .maybeSingle()
      : null;
  if (privateNotesResult?.error) throw new Error(privateNotesResult.error.message);
  const privateNotes = privateNotesResult?.data?.notes;
  const adminBackHref =
    isAdmin && query.from === "admin-rehearsal"
      ? buildEnsembleAdminRehearsalsPath(
          context.organizationId,
          context.ensembleId,
          [rehearsal.id],
        )
      : isAdmin && query.from === "admin-rehearsals"
        ? buildEnsembleAdminRehearsalsPath(
            context.organizationId,
            context.ensembleId,
            query.view === "archived" ? ["archive"] : [],
          )
        : null;
  const backHref =
    adminBackHref ??
    buildEnsembleRehearsalsPath(
      context.organizationId,
      context.ensembleId,
      isArchived ? ["archive"] : [],
    );
  const navigation = {
    detailHref: (id: string) =>
      buildEnsembleRehearsalsPath(context.organizationId, context.ensembleId, [id]),
    assignmentHref: (assignmentId: string) =>
      buildEnsembleScopedPath(context.organizationId, context.ensembleId, [
        "practice",
        "assignments",
        assignmentId,
      ]),
    pieceHref: (pieceSlug: string, suffix = "") =>
      `${buildOrganizationScopedPath(context.organizationId, [
        "pieces",
        pieceSlug,
      ])}${suffix}`,
  };

  return (
    <div className="space-y-5">
      <ScopedRehearsalActivityTracker
        organizationId={context.organizationId}
        rehearsalId={rehearsal.id}
      />
      <BackLink href={backHref}>
        {adminBackHref
          ? query.from === "admin-rehearsal"
            ? adminT("backToRehearsalAdmin")
            : adminT("backToAdminRehearsals")
          : isArchived
            ? t("backToArchive")
            : t("backToRehearsals")}
      </BackLink>
      {query.from === "wrap-up" ? (
        <p
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
          role="status"
        >
          {t("wrapUpPublished")}
        </p>
      ) : null}
      <RehearsalDetail
        navigation={navigation}
        rehearsal={rehearsal}
      />
      {privateNotes ? (
        <PrivateRehearsalNotes>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">
            {privateNotes}
          </p>
        </PrivateRehearsalNotes>
      ) : null}
    </div>
  );
}
