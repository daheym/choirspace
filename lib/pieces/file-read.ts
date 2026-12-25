import "server-only";

type FileReadOperation = "member_piece_files" | "admin_piece_files" | "guest_piece_files";
type ReadResult = { error: unknown; status?: number };

// Error bodies can contain row values or credentials. Retain only recognized
// schema diagnostics, never arbitrary provider text (including fetch errors).
function safeDiagnostic(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || value.length > 600) return "[redacted]";
  const identifier = "(?:piece_files|musicxml_playback_analyses|musicxml_part_mappings|playback_tracks|public)";
  const patterns = [
    new RegExp(`^Could not find a relationship between '${identifier}' and '${identifier}' in the schema cache$`, "u"),
    new RegExp(`^Searched for a foreign key relationship between '${identifier}' and '${identifier}' in the schema '${identifier}', but no matches were found\\.$`, "u"),
    new RegExp(`^Perhaps you meant '${identifier}' instead of '${identifier}'\\.$`, "u"),
    new RegExp(`^permission denied for table ${identifier}$`, "u"),
  ];
  return patterns.some((pattern) => pattern.test(value)) ? value : "[redacted]";
}

export function requirePieceFileRead(result: ReadResult, operation: FileReadOperation): void {
  if (!result.error) return;
  const error = typeof result.error === "object" ? result.error as Record<string, unknown> : {};
  const revision = process.env.VERCEL_GIT_COMMIT_SHA;
  const environment = process.env.VERCEL_ENV ?? process.env.NODE_ENV;
  console.error("piece_file_read_failed", {
    operation,
    revision: revision && /^[a-f0-9]{40}$/u.test(revision) ? revision : null,
    environment: ["production", "preview", "development", "test"].includes(environment ?? "") ? environment : null,
    status: Number.isInteger(result.status) && result.status! >= 0 && result.status! <= 599 ? result.status : null,
    code: typeof error.code === "string" && /^(?:PGRST\d{3}|[0-9A-Z]{5})$/u.test(error.code) ? error.code : null,
    message: safeDiagnostic(error.message),
    details: safeDiagnostic(error.details),
    hint: safeDiagnostic(error.hint),
  });
  // No provider object/cause reaches RSC serialization, including in development.
  throw new Error("piece_file_read_failed");
}
