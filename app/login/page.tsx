import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LoginForm } from "@/components/LoginForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";
import { PRODUCT_NAME } from "@/config/product";
import { getSafeAuthenticationDestination } from "@/lib/internal-destination";
import {
  getOrganizationBrandingContext,
  getProductBranding,
} from "@/lib/organization/get-current-organization";

export async function generateMetadata(): Promise<Metadata> {
  const context = await getOrganizationBrandingContext();

  return {
    title: {
      absolute: context.organization && context.organization.name !== PRODUCT_NAME
        ? `${context.organization.name} | ${PRODUCT_NAME}`
        : PRODUCT_NAME,
    },
  };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string;
    confirmed?: string;
    passwordUpdated?: string;
    setupComplete?: string;
    authError?: string;
  }>;
}) {
  const {
    next = "/",
    confirmed,
    passwordUpdated,
    setupComplete,
    authError,
  } = await searchParams;
  const parsedDestination = getSafeAuthenticationDestination(next, "");
  const [t, brandingContext] = await Promise.all([
    getTranslations("auth"),
    getOrganizationBrandingContext(),
  ]);
  const organization = brandingContext.organization ?? getProductBranding();
  const authErrorMessageKeys = [
    "setupLinkInvalid",
    "invitationExpired",
    "invitationInvalid",
    "invitationWrongAccount",
    "invalidRecoveryLink",
    "recoverySessionInvalid",
    "sessionExpired",
  ] as const;
  const matchedAuthErrorKey = authErrorMessageKeys.find(
    (key) => key === authError,
  );
  const authErrorMessage = matchedAuthErrorKey
    ? t(matchedAuthErrorKey)
    : authError
      ? t("invalidAuthLink")
      : null;

  return (
    <WorkspaceAuthShell
      description={t("signInDescription")}
      organization={organization}
      title={t("welcome", { organizationName: organization.name })}
    >
      {confirmed ? (
        <p
          aria-live="polite"
          className="mb-4 rounded-lg border border-[var(--workspace-success-border)] bg-[var(--workspace-success-soft)] px-4 py-3 text-sm text-[var(--workspace-success)]"
          role="status"
        >
          {t("confirmedMessage")}
        </p>
      ) : null}
      {passwordUpdated === "true" ? (
        <p
          aria-live="polite"
          className="mb-4 rounded-lg border border-[var(--workspace-success-border)] bg-[var(--workspace-success-soft)] px-4 py-3 text-sm text-[var(--workspace-success)]"
          role="status"
        >
          {t("passwordUpdatedMessage")}
        </p>
      ) : null}
      {setupComplete === "true" ? (
        <p
          aria-live="polite"
          className="mb-4 rounded-lg border border-[var(--workspace-success-border)] bg-[var(--workspace-success-soft)] px-4 py-3 text-sm text-[var(--workspace-success)]"
          role="status"
        >
          {t("accountSetupCompleteMessage")}
        </p>
      ) : null}
      {authErrorMessage ? (
        <p
          aria-live="assertive"
          className="mb-4 rounded-lg bg-[var(--workspace-warning-soft)] px-4 py-3 text-sm text-[var(--workspace-warning)]"
          role="alert"
        >
          {authErrorMessage}
        </p>
      ) : null}
      <LoginForm
        next={parsedDestination.accepted ? parsedDestination.path : ""}
      />
      <p className="mt-4 text-xs leading-5 text-[var(--workspace-text-muted)]">
        {t("internalUseNotice")}
      </p>
    </WorkspaceAuthShell>
  );
}
