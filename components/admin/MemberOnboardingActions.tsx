import { WorkspaceActionLink } from "@/components/workspace/Workspace";

export function MemberOnboardingActions({ membersHref, labels }: {
  membersHref: string;
  labels: { invite: string; bulk: string; create: string; guest: string };
}) {
  return <div className="grid w-full min-w-0 grid-cols-2 gap-1.5 sm:w-[28rem] sm:max-w-full sm:gap-2">
    <WorkspaceActionLink className="min-w-0 whitespace-normal text-center max-sm:gap-1 max-sm:px-1 max-sm:text-[0.8125rem]" href={`${membersHref}/invite`} variant="primary">
      <span aria-hidden="true" className="shrink-0 text-lg leading-none">+</span>
      {labels.invite}
    </WorkspaceActionLink>
    <WorkspaceActionLink className="min-w-0 whitespace-normal text-center max-sm:gap-1 max-sm:px-1 max-sm:text-[0.8125rem]" href={`${membersHref}/bulk`}>
      {labels.bulk}
    </WorkspaceActionLink>
    <WorkspaceActionLink className="min-w-0 whitespace-normal text-center max-sm:gap-1 max-sm:px-1 max-sm:text-[0.8125rem]" href={`${membersHref}/create`}>
      {labels.create}
    </WorkspaceActionLink>
    <WorkspaceActionLink className="min-w-0 whitespace-normal text-center max-sm:gap-1 max-sm:px-1 max-sm:text-[0.8125rem]" href={`${membersHref}/create-guest`}>
      {labels.guest}
    </WorkspaceActionLink>
  </div>;
}
