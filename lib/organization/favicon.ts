import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { boundedLogoImage, withLogoDecodeBudget } from "./logo-image";
import {
  ORGANIZATION_FAVICON_FETCH_TIMEOUT_MS,
  ORGANIZATION_FAVICON_MAX_BYTES,
  ORGANIZATION_BRANDING_BUCKET,
  PRODUCT_FALLBACK_LOGO_PATH,
  ORGANIZATION_BRANDING_PREFIX,
  ORGANIZATION_SETTINGS_ID,
} from "@/lib/organization/constants";
import { getSupabaseConfig } from "@/lib/supabase/config";

const FAVICON_SIZE = 64;
const MAX_FAVICON_ASPECT_RATIO = 3;
const iconCache = new Map<string, { expires: number; icon: Buffer | null }>();

export async function renderBrandingFavicon(
  organizationId: string | null,
  logoPath: string | null,
  logoUrl: string | null,
) {
  const organizationSource = organizationId && logoPath
    ? await readOrganizationLogo(
        logoPath,
        organizationId,
        logoUrl,
      )
    : null;
  const organizationIcon = organizationSource
    ? await renderSquareIcon(organizationSource, true)
    : null;

  if (organizationIcon) {
    return organizationIcon;
  }

  const productSource = await readPublicAsset(PRODUCT_FALLBACK_LOGO_PATH);
  const productIcon = await renderSquareIcon(productSource, false);

  if (!productIcon) {
    throw new Error("The static Choirspace favicon source is unusable.");
  }

  return productIcon;
}

export async function renderSquareIcon(
  source: Buffer,
  rejectWideArtwork: boolean,
) {
  if (source.byteLength > ORGANIZATION_FAVICON_MAX_BYTES) return null;
  const key = `${rejectWideArtwork}:${createHash("sha256").update(source).digest("hex")}`;
  const cached = iconCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.icon;
  const icon = await withLogoDecodeBudget(async () => {
    const { image, metadata } = await boundedLogoImage(source);

    if (!metadata.width || !metadata.height) {
      return null;
    }

    const aspectRatio = Math.max(
      metadata.width / metadata.height,
      metadata.height / metadata.width,
    );

    if (rejectWideArtwork && aspectRatio > MAX_FAVICON_ASPECT_RATIO) {
      return null;
    }

    return image
      .resize(FAVICON_SIZE, FAVICON_SIZE, {
        background: { alpha: 0, b: 0, g: 0, r: 0 },
        fit: "contain",
        withoutEnlargement: false,
      })
      .png()
      .toBuffer();
  });
  if (iconCache.size >= 64) iconCache.delete(iconCache.keys().next().value!);
  iconCache.set(key, { expires: Date.now() + 300_000, icon });
  return icon;
}

export function isCanonicalOrganizationLogoPath(
  logoPath: string,
  organizationId: string,
) {
  if (
    organizationId !== ORGANIZATION_SETTINGS_ID ||
    logoPath !== logoPath.trim() ||
    logoPath.includes("\\") ||
    logoPath.includes("%") ||
    /[\u0000-\u001f\u007f?#]/.test(logoPath)
  ) {
    return false;
  }

  const segments = logoPath.split("/");
  const expectedPrefix = ORGANIZATION_BRANDING_PREFIX.split("/");
  expectedPrefix.pop();

  return (
    segments.length > expectedPrefix.length &&
    expectedPrefix.every((segment, index) => segments[index] === segment) &&
    segments.every(
      (segment) =>
        segment.length > 0 &&
        segment !== "." &&
        segment !== ".." &&
        !segment.includes(":"),
    )
  );
}

export function resolveTrustedOrganizationLogoUrl(
  logoPath: string,
  organizationId: string,
  publicUrl: string,
  supabaseUrl: string,
) {
  if (!isCanonicalOrganizationLogoPath(logoPath, organizationId)) {
    return null;
  }

  try {
    const configuredOrigin = new URL(supabaseUrl).origin;
    const candidate = new URL(publicUrl);
    const expectedPath = [
      "storage",
      "v1",
      "object",
      "public",
      ORGANIZATION_BRANDING_BUCKET,
      ...logoPath.split("/"),
    ]
      .map((segment) => encodeURIComponent(segment))
      .join("/");

    if (
      candidate.origin !== configuredOrigin ||
      candidate.pathname !== `/${expectedPath}` ||
      candidate.username ||
      candidate.password ||
      candidate.search ||
      candidate.hash
    ) {
      return null;
    }

    return candidate.href;
  } catch {
    return null;
  }
}

export async function readOrganizationLogo(
  logoPath: string,
  organizationId: string,
  publicUrl: string | null,
  {
    fetchImpl = fetch,
    timeoutMs = ORGANIZATION_FAVICON_FETCH_TIMEOUT_MS,
  }: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  } = {},
) {
  if (!publicUrl) {
    return null;
  }

  try {
    const trustedUrl = resolveTrustedOrganizationLogoUrl(
      logoPath,
      organizationId,
      publicUrl,
      getSupabaseConfig().url,
    );
    if (!trustedUrl) {
      return null;
    }

    const response = await fetchImpl(trustedUrl, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const declaredSize = Number(response.headers.get("content-length") ?? 0);
    if (
      !response.ok ||
      declaredSize > ORGANIZATION_FAVICON_MAX_BYTES ||
      response.body === null
    ) {
      return null;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > ORGANIZATION_FAVICON_MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }

    return Buffer.concat(chunks);
  } catch {
    return null;
  }
}

function readPublicAsset(assetPath: string) {
  return readFile(path.join(process.cwd(), "public", assetPath.slice(1)));
}
