export function didPersistOrganizationSettingsUpdate(
  updatedSettings: { id: string } | null,
  updateError: unknown,
  organizationId: string,
) {
  return !updateError && updatedSettings?.id === organizationId;
}
