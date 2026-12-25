import { getTranslations } from "next-intl/server";

type Option = { id: string; title: string };

export async function PracticeFilters({ pieces, pieceId = "", voiceGroups, voiceGroupId = "" }: {
  pieces: Option[];
  pieceId?: string;
  voiceGroups?: Option[];
  voiceGroupId?: string;
}) {
  const t = await getTranslations("practice.filters");
  return (
    <form className="flex flex-wrap items-end gap-3" method="get">
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
        {t("piece")}
        <select className="rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-2" name="piece" defaultValue={pieceId}>
          <option value="">{t("allPieces")}</option>
          {pieces.map((piece) => <option key={piece.id} value={piece.id}>{piece.title}</option>)}
        </select>
      </label>
      {voiceGroups ? (
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
          {t("voiceGroup")}
          <select className="rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-2" name="voiceGroup" defaultValue={voiceGroupId}>
            <option value="">{t("allVoiceGroups")}</option>
            {voiceGroups.map((group) => <option key={group.id} value={group.id}>{group.title}</option>)}
          </select>
        </label>
      ) : null}
      <button className="rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-white" type="submit">{t("apply")}</button>
    </form>
  );
}
