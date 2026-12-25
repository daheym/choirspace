import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default async function LearningPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; path?: string; q?: string }>;
}) {
  const { category, path, q } = await searchParams;
  const query = new URLSearchParams();

  if (category) query.set("category", category);
  if (path) query.set("path", path);
  if (q) query.set("q", q);

  return redirectLegacyMemberRoute(
    ["learning"],
    query.size > 0 ? query : undefined,
  );
}
