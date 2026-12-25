import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

export function PrivateRehearsalNotes({ children }: { children: ReactNode }) {
  const t = useTranslations("rehearsalPrivateNotes");
  return (
    <section
      className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-slate-950 sm:p-5"
      data-private-rehearsal-notes
    >
      <div className="flex flex-wrap items-center gap-2">
        <svg
          aria-hidden="true"
          className="h-5 w-5 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.8}
        >
          <rect x="5" y="10" width="14" height="11" rx="2" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
        <h3 className="font-semibold">{t("title")}</h3>
        <span className="rounded-full bg-amber-200 px-2 py-1 text-xs font-bold">
          {t("badge")}
        </span>
      </div>
      <p className="mt-2 text-sm leading-6 text-slate-700">
        {t("visibility")}
      </p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function PrivateRehearsalNotesField({
  defaultValue,
  value,
  onChange,
}: {
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const t = useTranslations("rehearsalPrivateNotes");
  return (
    <PrivateRehearsalNotes>
      <label className="block">
        <span className="sr-only">{t("title")}</span>
        <textarea
          autoComplete="off"
          className="min-h-32 w-full rounded-lg border border-amber-400 bg-white px-4 py-3 text-base text-slate-950 outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
          defaultValue={defaultValue}
          maxLength={4000}
          name="private_notes"
          onChange={onChange ? (event) => onChange(event.target.value) : undefined}
          placeholder={t("placeholder")}
          rows={4}
          value={value}
        />
      </label>
    </PrivateRehearsalNotes>
  );
}
