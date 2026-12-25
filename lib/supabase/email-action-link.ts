export const EMAIL_ACTION_TOKEN_PARAMETER = "token_hash";
export const EMAIL_ACTION_TYPE_PARAMETER = "type";

export type EmailActionType = "invite" | "magiclink" | "recovery";

export type EmailActionCredential = Readonly<{
  tokenHash: string;
  type: EmailActionType;
}>;

export type EmailActionCredentialResult =
  | Readonly<{ status: "absent" }>
  | Readonly<{ status: "invalid" }>
  | Readonly<{ credential: EmailActionCredential; status: "ready" }>;

const TOKEN_HASH_PATTERN = /^[a-z0-9_-]{32,512}$/iu;

/**
 * Reads a Choirspace-controlled Supabase email credential from a URL fragment.
 *
 * The fragment is intentionally invisible to Next.js, proxies and request logs.
 * Merely opening the email therefore performs no Auth request. A client handler
 * calls `verifyOtp` only after the recipient presses the confirmation button.
 */
export function readEmailActionCredential(
  hash: string,
  allowedTypes: readonly EmailActionType[],
): EmailActionCredentialResult {
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  const parameters = new URLSearchParams(fragment);
  const tokenHashes = parameters.getAll(EMAIL_ACTION_TOKEN_PARAMETER);

  if (tokenHashes.length === 0) return Object.freeze({ status: "absent" });

  const types = parameters.getAll(EMAIL_ACTION_TYPE_PARAMETER);
  const tokenHash = tokenHashes[0] ?? "";
  const type = types[0] ?? "";
  const knownParameters = new Set([
    EMAIL_ACTION_TOKEN_PARAMETER,
    EMAIL_ACTION_TYPE_PARAMETER,
  ]);
  const hasUnexpectedParameter = [...parameters.keys()].some(
    (parameter) => !knownParameters.has(parameter),
  );

  if (
    tokenHashes.length !== 1
    || types.length !== 1
    || hasUnexpectedParameter
    || !TOKEN_HASH_PATTERN.test(tokenHash)
    || !allowedTypes.includes(type as EmailActionType)
  ) {
    return Object.freeze({ status: "invalid" });
  }

  return Object.freeze({
    credential: Object.freeze({
      tokenHash,
      type: type as EmailActionType,
    }),
    status: "ready",
  });
}
