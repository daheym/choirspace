import { WorkspaceStatusChip } from "@/components/workspace/Workspace";
import { formatDueDateTime } from "@/lib/format";

export function AssignmentDueChip({
  dueAt,
  locale,
  t,
}: {
  dueAt: string;
  locale: string;
  t: (key: "due", values: { date: string }) => string;
}) {
  return (
    <WorkspaceStatusChip multiline tone="warning">
      <time dateTime={dueAt}>{t("due", { date: formatDueDateTime(dueAt, locale) })}</time>
    </WorkspaceStatusChip>
  );
}
