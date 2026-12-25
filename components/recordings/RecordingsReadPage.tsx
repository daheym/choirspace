import { getTranslations } from "next-intl/server";
import {
  RecordingCard,
  type RecordingCardNavigation,
} from "@/components/RecordingCard";
import { PageHeader } from "@/components/PageHeader";
import { WorkspaceEmptyState } from "@/components/workspace/Workspace";
import {
  loadPublishedRecordings,
  type RecordingsReadContext,
} from "@/lib/recordings";

export async function RecordingsReadPage({
  context,
  navigation,
}: {
  context: RecordingsReadContext;
  navigation: RecordingCardNavigation;
}) {
  const [t, recordings] = await Promise.all([
    getTranslations("recordingsPage"),
    loadPublishedRecordings(context),
  ]);

  return (
    <div className="space-y-5">
      <PageHeader title={t("title")}>
        <p className="text-slate-600">{t("description")}</p>
      </PageHeader>
      {recordings.length > 0 ? (
        <div className="space-y-4">
          {recordings.map((recording) => (
            <RecordingCard
              key={recording.id}
              navigation={navigation}
              recording={recording}
            />
          ))}
        </div>
      ) : (
        <WorkspaceEmptyState icon="headphones">
          {t("empty")}
        </WorkspaceEmptyState>
      )}
    </div>
  );
}
