import Link from "next/link";
import { getTranslations } from "next-intl/server";

/**
 * Primary "Create" affordance for the admin content index pages.
 *
 * The teal treatment is deliberate and lives here rather than in
 * `WorkspaceActionLink`: the content pages (pieces, learning, practice,
 * concerts, recordings) shipped with it, while the planning pages (calendar,
 * rehearsals) and the member directory use `WorkspaceActionLink variant="primary"`.
 * Keeping it in one component means the eventual decision to retire the teal in
 * favour of the workspace accent is a single edit rather than a hunt.
 */
export async function AdminCreateLink({ href }: { href: string }) {
  const t = await getTranslations("buttons");

  return (
    <Link
      className="inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800"
      href={href}
    >
      <span aria-hidden="true" className="mr-2 text-lg leading-none">
        +
      </span>
      {t("create")}
    </Link>
  );
}
