const fallbackOsmdFontFamily = 'Georgia, "Times New Roman", Times, serif';

export const musicXmlBaseRenderScale = 0.75;
export const musicXmlZoomOptions = [100, 75, 50] as const;

export type MusicXmlZoomPercent = (typeof musicXmlZoomOptions)[number];

export function getMusicXmlRenderScale(zoomPercent: MusicXmlZoomPercent) {
  return musicXmlBaseRenderScale * (zoomPercent / 100);
}

export function getOsmdDefaultFontFamily() {
  if (typeof window === "undefined") {
    return fallbackOsmdFontFamily;
  }

  const appFontFamily = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue("--app-font-serif")
    .trim();

  return appFontFamily
    ? appFontFamily
    : fallbackOsmdFontFamily;
}
