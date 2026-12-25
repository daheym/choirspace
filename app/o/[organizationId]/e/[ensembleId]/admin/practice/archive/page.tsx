import { PracticeAdminActions } from "@/components/admin/PracticeAdminActions";
import { AdminPracticeReadPage } from "@/components/admin/AdminContentReads";
import { loadAdminPractice } from "@/lib/admin/content";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";

export default async function EnsembleAdminPracticeDuePage({ params, searchParams }: {
  searchParams: Promise<{ piece?: string; voiceGroup?: string }>;
  params: Promise<{ ensembleId: string; organizationId: string }>;
}) {
  const { ensembleId, organizationId } = await params;
  const filters = await searchParams;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );

  return (
    <AdminPracticeReadPage
      pieceId={typeof filters.piece === "string" ? filters.piece : ""}
      voiceGroupId={typeof filters.voiceGroup === "string" ? filters.voiceGroup : ""}
      view="due"
      actions={<PracticeAdminActions organizationId={context.organizationId} ensembleId={context.ensembleId} />}
      model={await loadAdminPractice(context)}
    />
  );
}
