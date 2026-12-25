import "server-only";
import { serializeOrganizationRouteId } from "@/lib/access/organization-route";
import { loadPracticeOverviewData, type PracticeReadContext } from "./read-model";
import { loadVisibleLearningResources } from "@/lib/learning/read-model";
import { aggregateSessionCandidates } from "./session-eligibility";
import { configureSessionCandidates, type GuidedPracticeSettings } from "./session-settings";
import { loadGuidedPracticeSettings } from "./session-settings-store";
import { PIECE_STATUSES } from "@/lib/pieces";
import { filterRetainedAssignments } from "./assignment-retention";

export async function loadSessionCandidates(context: PracticeReadContext, overview?: Awaited<ReturnType<typeof loadPracticeOverviewData>>, configuration?: GuidedPracticeSettings) {
  const settings = configuration ?? await loadGuidedPracticeSettings(context);
  const includeArchivedPieces = settings.version === 3 || settings.version === 2 || settings.pieceStatuses.includes("archived");
  const [data, resources] = await Promise.all([
    overview && !includeArchivedPieces ? overview : loadPracticeOverviewData(context, { includeCompletion: true, includeArchivedPieces, guided: true }),
    loadVisibleLearningResources({ ...context, organizationId: serializeOrganizationRouteId(context.choirContext.organizationId) }, { strict: true }),
  ]);
  const eligibleData = { ...data, assignments: filterRetainedAssignments(data.assignments ?? [], data.resourceActivity ?? [], data.retentionPolicy, { guided: true }) };
  return configureSessionCandidates(aggregateSessionCandidates(eligibleData, resources, context, settings.version === 3 || settings.version === 2 ? PIECE_STATUSES : settings.pieceStatuses), settings);
}

/** Call only after canonical ensemble admin authorization. Never use this catalog for member sessions. */
export async function loadPracticeFlowAdminCatalog(context: PracticeReadContext) {
  if (!["owner", "admin"].includes(context.choirContext.role)) throw new Error("Admin catalog requires an administrator");
  const [data, resources] = await Promise.all([
    loadPracticeOverviewData(context, { includeArchivedPieces: true, guided: true, includeExpiredAssignments: true }),
    loadVisibleLearningResources({ ...context, organizationId: serializeOrganizationRouteId(context.choirContext.organizationId) }, { strict: true }),
  ]);
  return aggregateSessionCandidates(data, resources, context, PIECE_STATUSES, false);
}
