import "server-only";

import sharp from "sharp";
import { ORGANIZATION_LOGO_MAX_BYTES } from "./constants";

export const LOGO_MAX_DIMENSION = 2048;
export const LOGO_MAX_PIXELS = 4 * 1024 * 1024;
let activeDecodes = 0;

// No waiting queue: hostile concurrent requests must not retain input buffers.
export async function withLogoDecodeBudget<T>(work: () => Promise<T>): Promise<T | null> {
  if (activeDecodes >= 2) return null;
  activeDecodes += 1;
  try { return await work(); } catch { return null; }
  finally { activeDecodes -= 1; }
}

export async function boundedLogoImage(source: Buffer) {
  if (source.byteLength > ORGANIZATION_LOGO_MAX_BYTES) throw new Error("logo_too_large");
  const image = sharp(source, { failOn: "error", limitInputPixels: LOGO_MAX_PIXELS });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height ||
      metadata.width > LOGO_MAX_DIMENSION || metadata.height > LOGO_MAX_DIMENSION ||
      metadata.width * metadata.height > LOGO_MAX_PIXELS || (metadata.pages ?? 1) > 1) {
    throw new Error("logo_malformed");
  }
  return { image: image.rotate(), metadata };
}

export function normalizeOrganizationLogo(source: Buffer) {
  return withLogoDecodeBudget(async () => {
    const { image, metadata } = await boundedLogoImage(source);
    if (!["png", "jpeg", "webp"].includes(metadata.format ?? "")) return null;
    return image.resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 }).toBuffer();
  });
}
