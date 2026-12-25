import "server-only";
import { roleHasCapability, type ChoirRole } from "@/lib/access/organization-access";

// Exact organization/file access is checked by the route and again by RLS.
// Keep this capability aligned with private.can_edit_shared_annotations.
export function canEditSharedAnnotations(role: ChoirRole) {
  return roleHasCapability(role, "content_management");
}
