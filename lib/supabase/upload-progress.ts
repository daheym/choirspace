// Bytes can reach the server before TUS acknowledges the transfer.
// Keep completion separate from both transfer and final application save.
export function transferPercent(bytes: number, total: number) {
  if (!Number.isFinite(bytes) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(99, Math.floor(100 * bytes / total)));
}
