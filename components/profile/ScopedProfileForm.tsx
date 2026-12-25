"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  updateScopedProfilePresentationAction,
  type ScopedProfileMutationResult,
} from "@/lib/actions/scoped-profile";

type ScopedProfileFormProps = Readonly<{
  organizationId: string;
  organizationName: string;
  initialDisplayName: string;
}>;

export function ScopedProfileForm({
  organizationId,
  organizationName,
  initialDisplayName,
}: ScopedProfileFormProps) {
  const t = useTranslations("profile");
  const buttons = useTranslations("buttons");
  const submittingRef = useRef(false);
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [result, setResult] = useState<ScopedProfileMutationResult | null>(
    null,
  );
  const [pending, startTransition] = useTransition();

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setResult(null);

    startTransition(async () => {
      try {
        const nextResult = await updateScopedProfilePresentationAction(
          organizationId,
          { displayName },
        );

        if (nextResult.ok) {
          setDisplayName(nextResult.displayName);
        }
        setResult(nextResult);
      } catch {
        setResult({ ok: false, error: "profile_mutation_failed" });
      } finally {
        submittingRef.current = false;
      }
    });
  }

  const feedback = result
    ? result.ok
      ? t("success.saved")
      : t(`errors.${errorTranslationKey(result.error)}`)
    : null;

  return (
    <form className="space-y-4" onSubmit={saveProfile}>
      <section className="overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
        <div className="border-b border-[var(--workspace-border)] px-4 py-3 sm:px-5">
          <h2 className="font-semibold text-slate-950">
            {t("organizationProfile", { organizationName })}
          </h2>
          <p
            className="mt-1 text-sm text-slate-600"
            id="profile-organization-scope"
          >
            {t("organizationSpecificDescription", { organizationName })}
          </p>
        </div>

        <div className="divide-y divide-[var(--workspace-border)]">
          <div className="p-4 sm:p-5">
            <label className="block" htmlFor="profile-display-name">
              <span className="text-sm font-semibold text-slate-800">
                {t("displayName")}
              </span>
            </label>
            <input
              aria-describedby="profile-organization-scope profile-name-audience"
              autoComplete="name"
              className="mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base outline-none focus:border-slate-500"
              disabled={pending}
              id="profile-display-name"
              maxLength={120}
              name="display_name"
              onChange={(event) => setDisplayName(event.target.value)}
              required
              value={displayName}
            />
            <p id="profile-name-audience" className="mt-2 text-sm text-[var(--workspace-text-muted)]">
              {t("nameAudience")}
            </p>
          </div>

          <div className="p-4 sm:p-5">
            <button
              className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
              disabled={pending}
              type="submit"
            >
              {pending ? buttons("saving") : buttons("saveProfile")}
            </button>
          </div>
        </div>
      </section>

      {feedback ? (
        <p
          aria-live="polite"
          className={`rounded-lg px-4 py-3 text-sm ${
            result?.ok
              ? "bg-teal-50 text-teal-900"
              : "bg-amber-50 text-amber-900"
          }`}
          role={result?.ok ? "status" : "alert"}
        >
          {feedback}
        </p>
      ) : null}
    </form>
  );
}

function errorTranslationKey(error: Extract<ScopedProfileMutationResult, { ok: false }>["error"]) {
  if (error === "display_name_required") {
    return "nameRequired";
  }
  if (error === "display_name_too_long") {
    return "nameTooLong";
  }
  return "saveFailed";
}
