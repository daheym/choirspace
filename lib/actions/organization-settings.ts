"use server";

import { revalidatePath as nextRevalidatePath } from "next/cache";
import {
  requireAdminMutationContext as requireAdmin,
  resolveAdminMutationPath,
} from "@/lib/actions/admin-mutation-context";
import {
  ORGANIZATION_BRANDING_BUCKET,
  ORGANIZATION_BRANDING_PREFIX,
} from "@/lib/organization/constants";
import { buildScopedBrandingFaviconPath } from "@/lib/organization/favicon-url";
import { normalizeOrganizationLogo } from "@/lib/organization/logo-image";
import {
  hasValidOrganizationLogoSignature,
  validateOrganizationLogo,
  validateOrganizationNames,
} from "@/lib/organization/validation";
import { didPersistOrganizationSettingsUpdate } from "@/lib/organization/organization-settings-save";
import type {
  OrganizationLogoActionState,
  OrganizationMetadataActionState,
} from "@/lib/actions/organization-settings-action-state";

const revalidatePath: typeof nextRevalidatePath = (path, type) =>
  nextRevalidatePath(resolveAdminMutationPath(path), type);

export async function saveOrganizationMetadataAction(
  _previousState: OrganizationMetadataActionState,
  formData: FormData,
): Promise<OrganizationMetadataActionState> {
  const { supabase, choirContext } = await requireAdmin(
    "organization_settings_management",
  );
  const organizationId = choirContext!.organizationId;
  const names = validateOrganizationNames(
    String(formData.get("organization_name") ?? ""),
    String(formData.get("organization_short_name") ?? ""),
  );

  if ("error" in names) {
    return { status: "error", messageKey: names.error };
  }

  const { data: updatedMetadata, error: updateError } = await supabase
    .rpc("update_organization_metadata", {
      target_organization_name: names.data.name,
      target_organization_short_name: names.data.shortName,
    })
    .maybeSingle();

  if (
    updateError ||
    !updatedMetadata ||
    updatedMetadata.organization_name !== names.data.name ||
    updatedMetadata.organization_short_name !== names.data.shortName
  ) {
    return { status: "error", messageKey: "save_failed" };
  }

  revalidateOrganizationSettingsPaths(organizationId);

  return {
    status: "success",
    messageKey: "saved",
    organization: {
      name: updatedMetadata.organization_name,
      shortName: updatedMetadata.organization_short_name,
    },
  };
}

export async function saveOrganizationLogoAction(
  _previousState: OrganizationLogoActionState,
  formData: FormData,
): Promise<OrganizationLogoActionState> {
  const { supabase, choirContext } = await requireAdmin(
    "organization_settings_management",
  );
  const organizationId = choirContext.organizationId;
  const brandingPrefix = ORGANIZATION_BRANDING_PREFIX;

  const intent = String(formData.get("intent") ?? "upload_logo");
  if (intent !== "upload_logo" && intent !== "remove_logo") {
    return { status: "error", messageKey: "save_failed" };
  }
  const fileValue = formData.get("logo");
  const logoFile =
    fileValue instanceof File && fileValue.size > 0 ? fileValue : null;
  const { data: currentSettings, error: currentSettingsError } = await supabase
    .from("organization_settings")
    .select("logo_path")
    .eq("id", organizationId)
    .maybeSingle();

  if (currentSettingsError || !currentSettings) {
    return { status: "error", messageKey: "save_failed" };
  }

  if (intent === "upload_logo" && !logoFile) {
    return { status: "error", messageKey: "logo_required" };
  }

  let nextLogoPath = intent === "remove_logo" ? null : currentSettings.logo_path;
  let uploadedLogoPath: string | null = null;

  if (intent === "upload_logo" && logoFile) {
    const logoValidation = validateOrganizationLogo(logoFile);

    if ("error" in logoValidation) {
      return { status: "error", messageKey: logoValidation.error };
    }

    const logoBytes = new Uint8Array(await logoFile.arrayBuffer());

    if (!hasValidOrganizationLogoSignature(logoBytes, logoFile.type)) {
      return { status: "error", messageKey: "logo_malformed" };
    }

    const normalizedLogo = await normalizeOrganizationLogo(Buffer.from(logoBytes));
    if (!normalizedLogo) return { status: "error", messageKey: "logo_malformed" };

    uploadedLogoPath =
      `${brandingPrefix}logo-${Date.now()}-${crypto.randomUUID()}` +
      ".webp";

    const { error: uploadError } = await supabase.storage
      .from(ORGANIZATION_BRANDING_BUCKET)
      .upload(uploadedLogoPath, normalizedLogo, {
        cacheControl: "31536000",
        contentType: "image/webp",
        upsert: false,
      });

    if (uploadError) {
      return { status: "error", messageKey: "save_failed" };
    }

    nextLogoPath = uploadedLogoPath;
  }

  const { data: updatedSettings, error: updateError } = await supabase
    .from("organization_settings")
    .update({
      logo_path: nextLogoPath,
    })
    .eq("id", organizationId)
    .select("id")
    .maybeSingle();

  if (
    !didPersistOrganizationSettingsUpdate(
      updatedSettings,
      updateError,
      organizationId,
    )
  ) {
    if (uploadedLogoPath) {
      const cleaned = await removeOrganizationBrandingObject(
        supabase,
        uploadedLogoPath,
      );
      if (!cleaned) {
        return { status: "error", messageKey: "logo_cleanup_failed" };
      }
    }

    return { status: "error", messageKey: "save_failed" };
  }

  const staleLogoPath = currentSettings.logo_path;

  if (
    staleLogoPath &&
    staleLogoPath !== nextLogoPath &&
    staleLogoPath.startsWith(brandingPrefix)
  ) {
    const cleaned = await removeOrganizationBrandingObject(
      supabase,
      staleLogoPath,
    );

    if (!cleaned) {
      let restoreQuery = supabase
        .from("organization_settings")
        .update({ logo_path: staleLogoPath })
        .eq("id", organizationId);
      restoreQuery = nextLogoPath
        ? restoreQuery.eq("logo_path", nextLogoPath)
        : restoreQuery.is("logo_path", null);
      const { data: restoredSettings, error: restoreError } = await restoreQuery
        .select("id")
        .maybeSingle();

      if (
        didPersistOrganizationSettingsUpdate(
          restoredSettings,
          restoreError,
          organizationId,
        ) &&
        uploadedLogoPath
      ) {
        await removeOrganizationBrandingObject(supabase, uploadedLogoPath);
      }

      return { status: "error", messageKey: "logo_cleanup_failed" };
    }
  }

  revalidateOrganizationSettingsPaths(organizationId);

  return { status: "success", messageKey: "saved" };
}

async function removeOrganizationBrandingObject(
  supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"],
  path: string,
) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { error } = await supabase.storage
      .from(ORGANIZATION_BRANDING_BUCKET)
      .remove([path]);
    if (!error) {
      return true;
    }
  }

  return false;
}

function revalidateOrganizationSettingsPaths(organizationId: string) {
  revalidatePath("/", "layout");
  revalidatePath("admin:/settings");
  revalidatePath("owner:/settings");
  nextRevalidatePath(buildScopedBrandingFaviconPath(organizationId));
}
