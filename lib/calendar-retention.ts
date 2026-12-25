export const CALENDAR_RETENTION_POLICY_ID = true;

export function retentionDateToCutoffIso(value?: string | null) {
  const date = parseRetentionDate(value);

  return date ? new Date(`${date}T00:00:00.000Z`).toISOString() : null;
}

export function parseRetentionDate(value?: string | null) {
  const date = String(value ?? "").trim();

  if (!date) {
    return null;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Please enter a valid cutoff date.");
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Please enter a valid cutoff date.");
  }

  return date;
}

export function validateRetentionPolicyDates({
  adminDeleteBefore,
  archiveBefore,
  memberHideBefore,
}: {
  adminDeleteBefore?: string | null;
  archiveBefore: string | null;
  memberHideBefore: string | null;
}) {
  if (!archiveBefore || !memberHideBefore) {
    throw new Error("Both retention dates are required.");
  }

  if (new Date(memberHideBefore).getTime() > new Date(archiveBefore).getTime()) {
    throw new Error("The member cutoff must be the same as or earlier than the archive cutoff.");
  }

  if (
    adminDeleteBefore &&
    new Date(adminDeleteBefore).getTime() > new Date(memberHideBefore).getTime()
  ) {
    throw new Error("The delete cutoff must be the same as or earlier than the member cutoff.");
  }
}
