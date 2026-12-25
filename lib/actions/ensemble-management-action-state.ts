export type EnsembleManagementMessageKey =
  | "created"
  | "updated"
  | "archived"
  | "reactivated"
  | "reordered"
  | "invalid_name"
  | "invalid_short_name"
  | "last_active"
  | "conflict"
  | "not_authorized"
  | "save_failed";

export type EnsembleManagementActionState = Readonly<{
  messageKey: EnsembleManagementMessageKey | null;
  status: "idle" | "success" | "error";
}>;

export const initialEnsembleManagementActionState:
  EnsembleManagementActionState = Object.freeze({
    messageKey: null,
    status: "idle",
  });
