import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PRODUCT_NAME } from "@/config/product";

type LegalFooterProps = {
  className?: string;
};

export async function LegalFooter({ className = "" }: LegalFooterProps) {
  const t = await getTranslations("navigation");

  return (
    <footer
      className={`mx-auto w-full max-w-3xl px-4 py-6 text-center text-xs leading-5 text-[var(--workspace-text-muted)] ${className}`}
    >
      <nav
        aria-label={t("legalInfo")}
        className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1"
      >
        <span>{PRODUCT_NAME}</span>
        <span aria-hidden="true">&middot;</span>
        <Link
          className="min-h-11 rounded-sm py-3 underline-offset-4 hover:text-[var(--workspace-text)] hover:underline"
          href="/impressum"
        >
          {t("legalNotice")}
        </Link>
        <span aria-hidden="true">&middot;</span>
        <Link
          className="min-h-11 rounded-sm py-3 underline-offset-4 hover:text-[var(--workspace-text)] hover:underline"
          href="/datenschutz"
        >
          {t("privacy")}
        </Link>
      </nav>
    </footer>
  );
}
