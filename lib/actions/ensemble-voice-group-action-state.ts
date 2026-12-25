export type EnsembleVoiceGroupMessageKey =
  | "created"
  | "updated"
  | "participation_saved"
  | "participation_removed"
  | "participation_failed"
  | "activated"
  | "deactivated"
  | "reordered"
  | "deleted"
  | "invalid_name"
  | "invalid_short_name"
  | "referenced"
  | "conflict"
  | "not_authorized"
  | "save_failed";

export type EnsembleVoiceGroupActionState = Readonly<{
  messageKey: EnsembleVoiceGroupMessageKey | null;
  status: "idle" | "success" | "error";
}>;

export const initialEnsembleVoiceGroupActionState:
  EnsembleVoiceGroupActionState = Object.freeze({
    messageKey: null,
    status: "idle",
  });
