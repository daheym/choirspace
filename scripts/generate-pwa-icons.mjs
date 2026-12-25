import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(scriptDirectory, "..");
const sourcePath = path.join(
  projectDirectory,
  "public",
  "brand",
  "choirspace-logo.svg",
);
const outputDirectory = path.join(projectDirectory, "public", "icons");
const background = "#000000";

const icons = [
  ["choirspace-icon-192.png", 192, 0.9],
  ["choirspace-icon-512.png", 512, 0.9],
  ["choirspace-maskable-192.png", 192, 0.82],
  ["choirspace-maskable-512.png", 512, 0.82],
  ["apple-touch-icon.png", 180, 0.9],
];

await Promise.all(
  icons.map(async ([filename, size, artworkScale]) => {
    const outputPath = path.join(outputDirectory, filename);
    const artworkSize = Math.round(size * artworkScale);
    const artwork = await sharp(sourcePath)
      .resize(artworkSize, artworkSize, { fit: "contain" })
      .png()
      .toBuffer();

    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background,
      },
    })
      // Preserve the complete square source artwork and give maskable icons
      // extra safe-area padding. The black canvas also makes every generated
      // icon opaque without changing the logo's intended background.
      .composite([{ input: artwork, gravity: "center" }])
      .flatten({ background })
      .removeAlpha()
      .png()
      .toFile(outputPath);
  }),
);

console.log(`Generated ${icons.length} opaque PWA icons in public/icons.`);
