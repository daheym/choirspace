import {
  CalendarRetentionPageContent,
  type SearchParams,
} from "@/components/admin/CalendarRetentionPage";
import {
  deleteScopedCalendarRetentionItemsAction,
  runScopedCalendarRetentionCleanupAction,
  saveScopedCalendarRetentionPolicyAction,
} from "@/lib/actions/scoped-admin-mutations";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function ScopedCalendarRetentionPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ organizationId }, query] = await Promise.all([params, searchParams]);
  const context = await getAdminRouteContextOrNotFound(organizationId);

  return (
    <CalendarRetentionPageContent
      backHref={buildOrganizationScopedPath(context.organizationId, ["admin", "calendar"])}
      deleteAction={deleteScopedCalendarRetentionItemsAction.bind(null, context.organizationId)}
      params={query}
      runCleanupAction={runScopedCalendarRetentionCleanupAction.bind(null, context.organizationId)}
      savePolicyAction={saveScopedCalendarRetentionPolicyAction.bind(null, context.organizationId)}
      supabase={context.supabase}
    />
  );
}
