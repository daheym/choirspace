import "server-only";

import { loadAdminMemberDirectory } from "@/lib/admin/members";
import type {
  AdminMemberDirectoryInvitation,
  AdminMemberDirectoryMember,
  AdminMemberDirectoryModel,
} from "@/lib/admin/members";
import type { OwnerRouteContext } from "@/lib/access/owner-route-context";

export type OwnerAdministrationPerson = Readonly<{
  displayName: string | null;
  id: string;
  isActor: boolean;
  role: AdminMemberDirectoryMember["role"];
  state: AdminMemberDirectoryMember["state"];
  status: AdminMemberDirectoryMember["status"];
  userId: string;
}>;

export type OwnerAdministrationModel = Readonly<{
  actor: AdminMemberDirectoryModel["actor"];
  adminsCanManageAdmins: boolean;
  admins: readonly OwnerAdministrationPerson[];
  breakdown: {
    activeAdmins: number;
    activeMembers: number;
    activeGuests: number;
    pendingInvitations: number;
  };
  appointableMembers: readonly OwnerAdministrationPerson[];
  invitations: readonly AdminMemberDirectoryInvitation[];
  organizationId: string;
  owner: OwnerAdministrationPerson | null;
  pendingApprovals: readonly OwnerAdministrationPerson[];
  /** Active admins the ownership can be transferred to. */
  transferCandidates: readonly OwnerAdministrationPerson[];
  ensembles: AdminMemberDirectoryModel["ensembles"];
}>;

export async function loadOwnerAdministration(
  context: OwnerRouteContext,
): Promise<OwnerAdministrationModel> {
  const directory = await loadAdminMemberDirectory(context);
  return buildOwnerAdministrationModel(directory);
}

export function buildOwnerAdministrationModel(
  directory: AdminMemberDirectoryModel,
): OwnerAdministrationModel {
  const toPerson = (member: AdminMemberDirectoryMember) =>
    Object.freeze({
      displayName: member.displayName,
      id: member.id,
      isActor: member.id === directory.actor.membershipId,
      role: member.role,
      state: member.state,
      status: member.status,
      userId: member.userId,
    });

  const activeMembers = directory.members.filter(
    (member) => member.status === "active",
  );
  const admins = activeMembers
    .filter((member) => member.role === "admin")
    .map(toPerson);

  return Object.freeze({
    actor: directory.actor,
    adminsCanManageAdmins: directory.adminsCanManageAdmins,
    admins: Object.freeze(admins),
    appointableMembers: Object.freeze(
      activeMembers
        .filter(
          (member) =>
            member.role === "member" &&
            member.id !== directory.actor.membershipId,
        )
        .map(toPerson),
    ),
    breakdown: {
      activeAdmins: admins.length,
      activeMembers: activeMembers.filter((member) => member.role === "member").length,
      activeGuests: activeMembers.filter((member) => member.role === "guest" &&
        (!member.guestAccessExpiresAt || Date.parse(member.guestAccessExpiresAt) > Date.now())).length,
      pendingInvitations: directory.counts.invitations,
    },
    invitations: directory.invitations,
    organizationId: directory.organizationId,
    owner:
      activeMembers.filter((member) => member.role === "owner").map(toPerson)[0] ??
      null,
    pendingApprovals: Object.freeze(
      directory.members
        .filter((member) => member.status === "pending")
        .map(toPerson),
    ),
    transferCandidates: Object.freeze(
      admins.filter((admin) => !admin.isActor),
    ),
    ensembles: directory.ensembles,
  });
}
