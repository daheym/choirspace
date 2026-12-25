module.exports = (async () => {
  const { readFileSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const { sourceSha256 } = JSON.parse(readFileSync("lib/practice/upright-kw/manifest.json", "utf8"));
  const { serwist } = await import("@serwist/next/config");
  const revision = process.env.VERCEL_GIT_COMMIT_SHA ??
    readFileSync(".next/BUILD_ID", "utf8").trim();

  return serwist({
    additionalPrecacheEntries: [
      { url: "/offline", revision },
      { url: "/manifest.webmanifest", revision },
      // Public compiler code only; protected MusicXML remains in encrypted storage.
      { url: "/alphatab/alphaTab.mjs", revision },
      { url: "/alphatab/alphaTab.core.mjs", revision },
      { url: "/alphatab/musicxml-compiler-worker.js", revision },
    ],
    // Let Serwist verify the bank on install and repair an evicted entry
    // on a later same-origin fetch. Keep the content-hashed Next URL.
    manifestTransforms: [(manifest) => {
      for (const entry of manifest) {
        if (!entry.url.startsWith(".next/static/chunks/") || !entry.url.endsWith(".js")) continue;
        const bytes = readFileSync(entry.url);
        if (bytes.includes(sourceSha256)) {
          entry.integrity = "sha256-" + createHash("sha256").update(bytes).digest("base64");
        }
      }
      return { manifest, warnings: [] };
    }],
    globIgnores: [
      "**/*.map",
      "**/*.{mp3,m4a,aac,ogg,wav,mp4,webm,pdf,musicxml,mxl,xml,sf2,sf3}",
      "public/alphatab/**/*",
      ".next/server/**/*",
      ".next/cache/**/*",
      ".next/trace",
      ".next/**/app-build-manifest.json",
      ".next/**/build-manifest.json",
      ".next/**/middleware-manifest.json",
      ".next/**/react-loadable-manifest.json",
    ],
    globPatterns: [
      ".next/static/**/*.{js,css,html,ico,png,svg,json,woff,woff2,ttf,otf}",
      // PDF.js emits its public worker as .mjs; PDFs must also open cold offline.
      ".next/static/media/pdf.worker*.mjs",
      "public/icons/**/*.{png}",
      "public/*.{ico,svg,png,webmanifest,json}",
    ],
    maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
    precachePrerendered: false,
    swDest: "public/sw.js",
    swSrc: "app/sw.ts",
  });
})();
