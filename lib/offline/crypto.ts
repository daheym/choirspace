export type OfflineCryptoRuntime = Pick<Crypto, "getRandomValues" | "subtle">;

const aesAlgorithm = "AES-GCM";
const keyBytes = 32;
const ivBytes = 12;

export async function importOfflineAssetKey(
  rawKey: Uint8Array,
  runtime: OfflineCryptoRuntime = crypto,
) {
  if (rawKey.byteLength !== keyBytes) {
    throw new TypeError("offline_key_invalid");
  }

  return runtime.subtle.importKey(
    "raw",
    ownedBytes(rawKey),
    { name: aesAlgorithm },
    false,
    ["decrypt", "encrypt"],
  );
}

export function generateOfflineRawKey(
  runtime: OfflineCryptoRuntime = crypto,
) {
  return runtime.getRandomValues(new Uint8Array(new ArrayBuffer(keyBytes)));
}

export async function encryptOfflineAsset(
  plaintext: ArrayBuffer,
  key: CryptoKey,
  additionalData: Uint8Array,
  runtime: OfflineCryptoRuntime = crypto,
) {
  assertOfflineAssetKey(key);
  const iv = runtime.getRandomValues(new Uint8Array(new ArrayBuffer(ivBytes)));
  const ciphertext = await runtime.subtle.encrypt(
    {
      additionalData: ownedBytes(additionalData),
      iv,
      name: aesAlgorithm,
    },
    key,
    plaintext,
  );
  return { ciphertext, iv };
}

export async function decryptOfflineAsset(
  ciphertext: ArrayBuffer,
  key: CryptoKey,
  iv: Uint8Array,
  additionalData: Uint8Array,
  runtime: OfflineCryptoRuntime = crypto,
) {
  assertOfflineAssetKey(key);
  if (iv.byteLength !== ivBytes) {
    throw new TypeError("offline_asset_iv_invalid");
  }
  return runtime.subtle.decrypt(
    {
      additionalData: ownedBytes(additionalData),
      iv: ownedBytes(iv),
      name: aesAlgorithm,
    },
    key,
    ciphertext,
  );
}

export function offlineAssetAdditionalData(input: Readonly<{
  assetId: string;
  ensembleId: string;
  membershipId: string;
  organizationId: string;
  pieceId: string;
  remoteFingerprint: string;
  userId: string;
}>) {
  return new TextEncoder().encode(JSON.stringify({
    assetId: input.assetId,
    ensembleId: input.ensembleId,
    membershipId: input.membershipId,
    organizationId: input.organizationId,
    pieceId: input.pieceId,
    remoteFingerprint: input.remoteFingerprint,
    userId: input.userId,
  }));
}

export function randomOfflineStorageKey(
  runtime: OfflineCryptoRuntime = crypto,
) {
  const bytes = runtime.getRandomValues(new Uint8Array(new ArrayBuffer(24)));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function ownedBytes(value: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(value.byteLength));
  copy.set(value);
  return copy;
}

export function assertOfflineAssetKey(key: CryptoKey) {
  if (
    key.type !== "secret" ||
    key.extractable ||
    key.algorithm.name !== aesAlgorithm ||
    !key.usages.includes("decrypt") ||
    !key.usages.includes("encrypt")
  ) {
    throw new TypeError("offline_key_invalid");
  }
}
