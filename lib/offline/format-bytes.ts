const byteUnits = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatOfflineBytes(bytes: number, locale: string) {
  const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  let value = safeBytes;
  let unitIndex = 0;

  while (value >= 1000 && unitIndex < byteUnits.length - 1) {
    value /= 1000;
    unitIndex += 1;
  }

  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: unitIndex === 0 ? 0 : 1,
  }).format(value);

  return `${formatted} ${byteUnits[unitIndex]}`;
}
