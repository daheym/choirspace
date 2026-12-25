import type { OrganizationValidationError } from "@/lib/organization/validation";

export type OrganizationMetadataActionState = {
  status: "idle" | "success" | "error";
  messageKey?: OrganizationValidationError | "not_authorized" | "save_failed" | "saved";
  organization?: Readonly<{
    name: string;
    shortName: string | null;
  }>;
};

export const initialOrganizationMetadataActionState: OrganizationMetadataActionState =
  {
    status: "idle",
  };

export type OrganizationLogoActionState = {
  status: "idle" | "success" | "error";
  messageKey?:
    | OrganizationValidationError
    | "logo_cleanup_failed"
    | "logo_malformed"
    | "logo_required"
    | "not_authorized"
    | "save_failed"
    | "saved";
};

export const initialOrganizationLogoActionState: OrganizationLogoActionState = {
  status: "idle",
};
