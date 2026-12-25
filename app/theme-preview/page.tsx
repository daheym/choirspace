import { redirectLegacyAdminRoute } from "@/lib/access/legacy-admin-route";

const legacySchemeMap: Record<string, string> = {
  daylight: "light",
  midnight: "dark",
  "day-current": "light",
};

export default async function LegacyThemePreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ scheme?: string }>;
}) {
  const { scheme } = await searchParams;
  const mappedScheme = scheme ? legacySchemeMap[scheme] ?? scheme : null;

  return redirectLegacyAdminRoute(
    ["theme-preview"],
    mappedScheme ? { scheme: mappedScheme } : {},
  );
}
