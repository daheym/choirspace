import type { OrganizationRole } from "@/types/database";

export function canUseOfflineMode(role: OrganizationRole) {
  return role !== "guest";
}
