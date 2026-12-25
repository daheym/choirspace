import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default async function PiecesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const query = new URLSearchParams();

  if (view === "all" || view === "category" || view === "recent") {
    query.set("view", view);
  }

  return redirectLegacyMemberRoute(
    ["pieces"],
    query.size > 0 ? query : undefined,
  );
}
