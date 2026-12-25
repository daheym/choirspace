import { readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import sharp from "sharp";

const require = createRequire(import.meta.url);
const sharpModuleUrl = pathToFileURL(require.resolve("sharp")).href;

async function importTypeScriptModule(relativePath) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [relativePath],
    format: "esm",
    platform: "node",
    target: "node20",
    conditions: ["react-server"],
    plugins: [
      {
        name: "external-native-sharp",
        setup(buildContext) {
          buildContext.onResolve({ filter: /^sharp$/ }, () => ({
            external: true,
            path: sharpModuleUrl,
          }));
        },
      },
    ],
    write: false,
  });
  const source = result.outputFiles[0].text;

  return import(
    `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
  );
}

const product = await importTypeScriptModule("config/product.ts");
const constants = await importTypeScriptModule(
  "lib/organization/constants.ts",
);
const logo = await importTypeScriptModule("lib/organization/logo.ts");
const validation = await importTypeScriptModule(
  "lib/organization/validation.ts",
);
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "branding-check-key";
const faviconModule = await importTypeScriptModule(
  "lib/organization/favicon.ts",
);
const logoImage = await importTypeScriptModule("lib/organization/logo-image.ts");
for (const [width, height] of [[2049, 1], [2050, 2050]]) {
  const oversized = await sharp({ create: { width, height, channels: 3, background: "white" } }).png().toBuffer();
  assert.ok(oversized.byteLength < constants.ORGANIZATION_LOGO_MAX_BYTES);
  assert.equal(await logoImage.normalizeOrganizationLogo(oversized), null);
  assert.equal(await faviconModule.renderSquareIcon(oversized, true), null);
}
const normalLogo = await sharp({ create: { width: 128, height: 128, channels: 3, background: "red" } }).png().toBuffer();
const normalizedLogo = await logoImage.normalizeOrganizationLogo(normalLogo);
assert.equal((await sharp(normalizedLogo).metadata()).format, "webp");
assert.equal((await sharp(await faviconModule.renderSquareIcon(normalLogo, true)).metadata()).width, 64);
let releaseDecode;
const decodeGate = new Promise(resolve => { releaseDecode = resolve; });
const firstDecode = logoImage.withLogoDecodeBudget(() => decodeGate);
const secondDecode = logoImage.withLogoDecodeBudget(() => decodeGate);
assert.equal(await logoImage.withLogoDecodeBudget(async () => { throw new Error("must not execute"); }), null);
releaseDecode(true);
await Promise.all([firstDecode, secondDecode]);

const organizationId = constants.ORGANIZATION_SETTINGS_ID;
assert.equal(product.PRODUCT_NAME, "Choirspace");
assert.equal(
  product.getProductPageTitle("Example Choir", "Practice"),
  "Practice | Example Choir | Choirspace",
);

assert.equal(constants.PRODUCT_FALLBACK_LOGO_PATH, "/brand/choirspace-logo.svg");
assert.doesNotMatch(read("lib/organization/constants.ts"), /INITIAL_.*_LOGO_PATH|\/demo\//u);
assert.deepEqual(
  logo.getOrganizationLogoSources("https://example.test/logo.webp"),
  [
    "https://example.test/logo.webp",
    constants.PRODUCT_FALLBACK_LOGO_PATH,
  ],
);
assert.deepEqual(logo.getOrganizationLogoSources(null), [
  constants.PRODUCT_FALLBACK_LOGO_PATH,
]);
assert.equal(logo.organizationMonogram("Example Choir"), "EC");
assert.equal(logo.organizationMonogram(""), "C");

assert.equal(
  validation.validateOrganizationNames(" ", "").error,
  "name_required",
);
assert.equal(
  validation.validateOrganizationLogo({ size: 100, type: "image/svg+xml" })
    .error,
  "logo_type_unsupported",
);
assert.equal(
  validation.validateOrganizationLogo({
    size: constants.ORGANIZATION_LOGO_MAX_BYTES + 1,
    type: "image/png",
  }).error,
  "logo_too_large",
);
assert.equal(
  validation.validateOrganizationLogo({ size: 100, type: "image/webp" }).data
    .extension,
  "webp",
);
assert.equal(
  validation.hasValidOrganizationLogoSignature(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    "image/png",
  ),
  true,
);
assert.equal(
  validation.hasValidOrganizationLogoSignature(
    new Uint8Array([0x3c, 0x73, 0x76, 0x67]),
    "image/png",
  ),
  false,
);

const loader = read("lib/organization/get-current-organization.ts");
assert.match(loader, /getPublicChoirBranding[\s\S]+\.eq\("id", ORGANIZATION_SETTINGS_ID\)/u);
assert.match(loader, /\.select\("id, organization_name, logo_path, updated_at, is_active"\)/u);
assert.doesNotMatch(loader, /remembered-organization/u);

const action = read("lib/actions/organization-settings.ts");
assert.match(action, /crypto\.randomUUID\(\)/);
assert.match(action, /upsert: false/);
assert.match(action, /revalidatePath\("\/", "layout"\)/);
assert.match(action, /await requireAdmin\([\s\S]*organization_settings_management/);

const layout = read("app/layout.tsx");
assert.match(
  layout,
  /template: `%s \| \$\{PRODUCT_NAME\}`/,
);
assert.doesNotMatch(layout, /getOrganizationBrandingContext|getBrandingFaviconUrl/u);
assert.match(layout, /icon: PRODUCT_FALLBACK_LOGO_PATH/);
assert.match(layout, /shortcut: PRODUCT_FALLBACK_LOGO_PATH/);
assert.match(layout, /apple: "\/icons\/apple-touch-icon\.png"/);

assert.match(read("app/login/page.tsx"), /getPublicChoirBranding|getOrganizationBrandingContext/u);
assert.doesNotMatch(read("lib/actions/auth.ts"), /remembered-organization/u);

const favicon = read("lib/organization/favicon.ts");
assert.match(favicon, /fit: "contain"/);
assert.match(favicon, /MAX_FAVICON_ASPECT_RATIO/);
assert.match(favicon, /PRODUCT_FALLBACK_LOGO_PATH/);
assert.match(favicon, /resolveTrustedOrganizationLogoUrl/);
assert.match(favicon, /redirect: "error"/);
assert.match(favicon, /ORGANIZATION_FAVICON_MAX_BYTES/);
assert.doesNotMatch(favicon, /createPrivileged|\.storage\s*\./);

const brandingObjectPath =
  `organization/${organizationId}/logo.png`;
const brandingPublicUrl =
  `http://127.0.0.1:54321/storage/v1/object/public/` +
  `organization-branding/${brandingObjectPath}`;
assert.equal(
  faviconModule.isCanonicalOrganizationLogoPath(
    brandingObjectPath,
    organizationId,
  ),
  true,
);
const foreignChoirId = "00000000-0000-0000-0000-000000000002";
assert.equal(faviconModule.isCanonicalOrganizationLogoPath(
  `organization/${foreignChoirId}/logo.png`, foreignChoirId,
), false, "A foreign path and its matching foreign ID cannot authorize a logo");
for (const unsafePath of [
  `organization/${organizationId}/../other/logo.png`,
  `organization/${organizationId}/%2e%2e/other/logo.png`,
  `organization/${organizationId}/%252e%252e/other/logo.png`,
  `organization/${organizationId}\\logo.png`,
  `/organization/${organizationId}/logo.png`,
  `https://example.test/organization/${organizationId}/logo.png`,
  `//example.test/organization/${organizationId}/logo.png`,
  `organization/${organizationId}/logo.png?download=1`,
  `organization/${organizationId}/logo.png#fragment`,
  `organization/${organizationId}/%not-encoding`,
]) {
  assert.equal(
    faviconModule.isCanonicalOrganizationLogoPath(unsafePath, organizationId),
    false,
    `unsafe branding object path was accepted: ${unsafePath}`,
  );
}
assert.equal(
  faviconModule.resolveTrustedOrganizationLogoUrl(
    brandingObjectPath,
    organizationId,
    brandingPublicUrl,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  ),
  brandingPublicUrl,
);
for (const unsafeUrl of [
  `https://example.test/storage/v1/object/public/organization-branding/${brandingObjectPath}`,
  `http://127.0.0.1:54321/storage/v1/object/public/other/${brandingObjectPath}`,
  `${brandingPublicUrl}?download=1`,
  `${brandingPublicUrl}#fragment`,
  `http://user:password@127.0.0.1:54321/storage/v1/object/public/organization-branding/${brandingObjectPath}`,
  `http://127.0.0.1:54321/storage/v1/object/public/organization-branding/organization/${organizationId}/nested/../escaped.png`,
]) {
  assert.equal(
    faviconModule.resolveTrustedOrganizationLogoUrl(
      brandingObjectPath,
      organizationId,
      unsafeUrl,
      process.env.NEXT_PUBLIC_SUPABASE_URL,
    ),
    null,
    `unsafe branding public URL was accepted: ${unsafeUrl}`,
  );
}

const fetchedPng = await sharp({
  create: {
    background: "#7c3aed",
    channels: 4,
    height: 32,
    width: 32,
  },
}).png().toBuffer();
let observedFetchOptions;
assert.deepEqual(
  await faviconModule.readOrganizationLogo(
    brandingObjectPath,
    organizationId,
    brandingPublicUrl,
    {
      fetchImpl: async (_url, options) => {
        observedFetchOptions = options;
        return new Response(fetchedPng, {
          headers: { "content-length": String(fetchedPng.byteLength) },
        });
      },
    },
  ),
  fetchedPng,
);
assert.equal(observedFetchOptions.cache, "no-store");
assert.equal(observedFetchOptions.redirect, "error");

assert.equal(
  await faviconModule.readOrganizationLogo(
    brandingObjectPath,
    organizationId,
    brandingPublicUrl,
    { fetchImpl: async () => new Response(null, { status: 302 }) },
  ),
  null,
);
assert.equal(
  await faviconModule.readOrganizationLogo(
    brandingObjectPath,
    organizationId,
    brandingPublicUrl,
    {
      fetchImpl: async () =>
        new Response(fetchedPng, {
          headers: {
            "content-length": String(
              constants.ORGANIZATION_FAVICON_MAX_BYTES + 1,
            ),
          },
        }),
    },
  ),
  null,
);
const oversizedStream = new ReadableStream({
  start(controller) {
    controller.enqueue(
      new Uint8Array(constants.ORGANIZATION_FAVICON_MAX_BYTES + 1),
    );
    controller.close();
  },
});
assert.equal(
  await faviconModule.readOrganizationLogo(
    brandingObjectPath,
    organizationId,
    brandingPublicUrl,
    { fetchImpl: async () => new Response(oversizedStream) },
  ),
  null,
);
assert.equal(
  await faviconModule.readOrganizationLogo(
    brandingObjectPath,
    organizationId,
    brandingPublicUrl,
    {
      fetchImpl: async (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          const keepAlive = setTimeout(
            () => reject(new Error("favicon timeout signal did not fire")),
            100,
          );
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(keepAlive);
              reject(signal.reason);
            },
            { once: true },
          );
        }),
      timeoutMs: 5,
    },
  ),
  null,
);
assert.equal(
  await faviconModule.renderSquareIcon(Buffer.from("not an image"), true),
  null,
);
assert.equal(
  await faviconModule.readOrganizationLogo(
    brandingObjectPath,
    organizationId,
    brandingPublicUrl,
    { fetchImpl: async () => new Response(null) },
  ),
  null,
);
const productFallback = await faviconModule.renderBrandingFavicon(
  organizationId,
  `organization/${organizationId}/../other/logo.png`,
  brandingPublicUrl,
);
assert.equal((await sharp(productFallback).metadata()).format, "png");
const originalFetch = globalThis.fetch;
let unusableResponseFallback;
try {
  globalThis.fetch = async () => new Response(Buffer.from("not an image"));
  unusableResponseFallback = await faviconModule.renderBrandingFavicon(
    organizationId,
    brandingObjectPath,
    brandingPublicUrl,
  );
} finally {
  globalThis.fetch = originalFetch;
}
assert.deepEqual(unusableResponseFallback, productFallback);
const faviconUrl = read("lib/organization/favicon-url.ts");
assert.match(faviconUrl, /createHash\("sha256"\)/);
assert.match(faviconUrl, /\/api\/o\/\$\{serializeOrganizationRouteId\(organizationId\)\}\/branding\/favicon/u);
assert.doesNotMatch(faviconUrl, /from "sharp"/);
assert.doesNotMatch(layout, /from "@\/lib\/organization\/favicon-url"/);
assert.doesNotMatch(layout, /from "@\/lib\/organization\/favicon"/);
const packageJson = JSON.parse(read("package.json"));
assert.equal(packageJson.dependencies.sharp, "0.35.6");
assert.equal(packageJson.devDependencies.sharp, undefined);
const faviconRoute = read("app/api/branding/favicon/route.ts");
assert.match(faviconRoute, /retiredMemberApiResponse/u);
assert.doesNotMatch(faviconRoute, /getOrganizationBrandingContext|renderBrandingFavicon/u);
const proxy = read("proxy.ts");
assert.match(proxy, /isRetiredMemberApiPath\(pathname\)/u);

const manifest = read("app/manifest.ts");
assert.match(manifest, /\/icons\/choirspace-icon-192\.png/);
assert.match(manifest, /\/icons\/choirspace-maskable-512\.png/);
assert.doesNotMatch(manifest, /\/demo\//);
assert.doesNotMatch(manifest, /branding\/favicon/);

const authorization = read("lib/auth.ts");
assert.doesNotMatch(authorization, /remembered-organization/);
assert.doesNotMatch(authorization, /getOrganizationBrandingContext/);

const pwaIconGenerator = read("scripts/generate-pwa-icons.mjs");
assert.match(pwaIconGenerator, /"brand",\s+"choirspace-logo\.svg"/);
assert.match(pwaIconGenerator, /"choirspace-icon-192\.png"/);
assert.match(pwaIconGenerator, /\.removeAlpha\(\)/);
for (const locale of ["en", "de"]) {
  const messages = JSON.parse(read("messages/" + locale + ".json"));
  assert.match(JSON.stringify(messages.auth), /\{organizationName\}|Choirspace/);
}
assert.equal(existsSync(path.resolve("public/brand/choirspace-logo.svg")), true);
assert.equal(existsSync(path.resolve("public/demo")), false);
assert.equal(existsSync(path.resolve("app/icon.svg")), false);
assert.ok(readdirSync(path.resolve("public/icons")).every(
  (name) => name === "apple-touch-icon.png" || name.startsWith("choirspace-"),
));

for (const iconPath of [
  "public/icons/choirspace-icon-192.png",
  "public/icons/choirspace-icon-512.png",
  "public/icons/choirspace-maskable-192.png",
  "public/icons/choirspace-maskable-512.png",
  "public/icons/apple-touch-icon.png",
]) {
  assert.equal(existsSync(path.resolve(iconPath)), true);

  const icon = sharp(path.resolve(iconPath));
  const metadata = await icon.metadata();
  assert.equal(metadata.width, metadata.height);
  assert.equal(metadata.hasAlpha, false);

  const { data, info } = await icon.raw().toBuffer({ resolveWithObject: true });
  const backgroundColor = [data[0], data[1], data[2]];
  const contentBounds = {
    minX: info.width,
    minY: info.height,
    maxX: -1,
    maxY: -1,
  };
  const centerX = (info.width - 1) / 2;
  const centerY = (info.height - 1) / 2;
  let maxArtworkDistanceSquared = 0;

  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const pixelOffset = (y * info.width + x) * info.channels;
      const isArtwork = backgroundColor.some(
        (channel, channelIndex) =>
          Math.abs(data[pixelOffset + channelIndex] - channel) > 48,
      );

      if (isArtwork) {
        contentBounds.minX = Math.min(contentBounds.minX, x);
        contentBounds.minY = Math.min(contentBounds.minY, y);
        contentBounds.maxX = Math.max(contentBounds.maxX, x);
        contentBounds.maxY = Math.max(contentBounds.maxY, y);
        maxArtworkDistanceSquared = Math.max(
          maxArtworkDistanceSquared,
          (x - centerX) ** 2 + (y - centerY) ** 2,
        );
      }
    }
  }

  const safeInset = Math.floor(info.width * 0.1);
  const safeRadius = info.width * 0.4;
  assert.ok(contentBounds.maxX >= 0);
  assert.ok(contentBounds.maxY >= 0);
  assert.ok(contentBounds.minX >= safeInset);
  assert.ok(contentBounds.minY >= safeInset);
  assert.ok(contentBounds.maxX < info.width - safeInset);
  assert.ok(contentBounds.maxY < info.height - safeInset);
  if (iconPath.includes("maskable")) {
    assert.ok(maxArtworkDistanceSquared <= safeRadius ** 2);
  }
}

console.log("organization branding checks passed");

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}
