/**
 * One byte-exact policy for the server-only Supabase credential.
 *
 * The credential is never normalized. In particular, a CR/LF introduced by a
 * shell pipeline or a Unicode byte-order mark introduced by a text encoder is a
 * configuration error rather than a character the target guard removes before
 * another caller consumes the original bytes.
 */
export function serviceRoleCredentialIssue(value) {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.trim().length === 0
  ) {
    return "missing_service_role_key";
  }
  if (/[\r\n]/u.test(value)) {
    return "service_role_key_contains_line_break";
  }
  if (/\uFEFF/u.test(value)) {
    return "service_role_key_contains_bom";
  }
  return null;
}
