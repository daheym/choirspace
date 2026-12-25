import { isCanonicalPwaUuid } from "@/lib/pwa";

// Each target still needs its own private Storage binding check.
export const offlineAssetBatchLimit = 16;

type AssetBatch = {
  userId: string;
  membershipId: string;
  assets: { assetId: string; remoteFingerprint: string }[];
};

export function isOfflineAssetBatch(value: unknown): value is AssetBatch {
  if (!value || typeof value !== "object" ||
      !("userId" in value) || !isCanonicalPwaUuid(value.userId) ||
      !("membershipId" in value) || !isCanonicalPwaUuid(value.membershipId) ||
      !("assets" in value) || !Array.isArray(value.assets) ||
      value.assets.length === 0 || value.assets.length > offlineAssetBatchLimit) return false;
  const seen = new Set<string>();
  for (const asset of value.assets) {
    if (!isCanonicalPwaUuid(asset?.assetId) || seen.has(asset.assetId) ||
        typeof asset.remoteFingerprint !== "string" ||
        !/^sha256:[0-9a-f]{64}$/u.test(asset.remoteFingerprint)) return false;
    seen.add(asset.assetId);
  }
  return true;
}
