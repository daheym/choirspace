import "server-only";

export const WRITE_FREEZE_ENV_NAME = "CHOIRSPACE_WRITE_FREEZE";
export const WRITE_FREEZE_ERROR_MESSAGE =
  "Choirspace is temporarily read-only for a maintenance rehearsal. Please try again after maintenance.";

export function isWriteFreezeActive(
  value = process.env[WRITE_FREEZE_ENV_NAME],
) {
  if (value === undefined || value.trim() === "0") {
    return false;
  }

  // Any defined value other than the documented disabled value fails closed.
  return true;
}

export function assertWritesEnabled() {
  if (isWriteFreezeActive()) {
    throw new Error(WRITE_FREEZE_ERROR_MESSAGE);
  }
}

export function writeFreezeResponse(request: Request) {
  const headers = {
    "Cache-Control": "no-store, max-age=0",
    "Retry-After": "300",
    "X-Choirspace-Write-Freeze": "active",
  };

  if (request.method === "HEAD") {
    return new Response(null, { status: 503, headers });
  }

  return Response.json(
    {
      error: "maintenance_write_freeze",
      message: WRITE_FREEZE_ERROR_MESSAGE,
    },
    { status: 503, headers },
  );
}
