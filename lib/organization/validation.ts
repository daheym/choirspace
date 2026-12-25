import {
  ORGANIZATION_LOGO_MAX_BYTES,
  ORGANIZATION_LOGO_MIME_TYPES,
} from "@/lib/organization/constants";

const logoExtensionByMimeType = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type OrganizationValidationError =
  | "name_required"
  | "name_invalid"
  | "name_too_long"
  | "short_name_invalid"
  | "short_name_too_long"
  | "logo_too_large"
  | "logo_type_unsupported";

const controlCharacterPattern = /[\u0000-\u001f\u007f]/u;

export function validateOrganizationNames(name: string, shortName: string) {
  const normalizedName = name.trim();
  const normalizedShortName = shortName.trim();

  if (!normalizedName) {
    return { error: "name_required" as const };
  }

  if (normalizedName.length > 120) {
    return { error: "name_too_long" as const };
  }

  if (controlCharacterPattern.test(normalizedName)) {
    return { error: "name_invalid" as const };
  }

  if (normalizedShortName.length > 60) {
    return { error: "short_name_too_long" as const };
  }

  if (controlCharacterPattern.test(normalizedShortName)) {
    return { error: "short_name_invalid" as const };
  }

  return {
    data: {
      name: normalizedName,
      shortName: normalizedShortName || null,
    },
  };
}

export function validateOrganizationLogo(file: {
  size: number;
  type: string;
}) {
  if (file.size > ORGANIZATION_LOGO_MAX_BYTES) {
    return { error: "logo_too_large" as const };
  }

  if (
    !ORGANIZATION_LOGO_MIME_TYPES.includes(
      file.type as (typeof ORGANIZATION_LOGO_MIME_TYPES)[number],
    )
  ) {
    return { error: "logo_type_unsupported" as const };
  }

  return {
    data: {
      extension:
        logoExtensionByMimeType[file.type as keyof typeof logoExtensionByMimeType],
    },
  };
}

export function hasValidOrganizationLogoSignature(
  bytes: Uint8Array,
  mimeType: string,
) {
  if (mimeType === "image/png") {
    return matches(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  }

  if (mimeType === "image/jpeg") {
    return matches(bytes, [0xff, 0xd8, 0xff]);
  }

  if (mimeType === "image/webp") {
    return (
      matches(bytes, [0x52, 0x49, 0x46, 0x46]) &&
      matches(bytes, [0x57, 0x45, 0x42, 0x50], 8)
    );
  }

  return false;
}

function matches(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}
