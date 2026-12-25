export const MUSICXML_MAX_BYTES = 2 * 1024 * 1024;
export const MUSICXML_MAX_PARTS = 32;
export const MUSICXML_MAX_EVENTS = 50_000;
export const MUSICXML_MAX_ARTIFACT_BYTES = 8 * 1024 * 1024;
export const MUSICXML_COMPILE_TIMEOUT_MS = 10_000;

/** Cheap lexical gate before either notation parser. No entity expansion. */
export function assertMusicXmlResourceBounds(source: string, rendering = false) {
  if (source.length > MUSICXML_MAX_BYTES || new TextEncoder().encode(source).byteLength > MUSICXML_MAX_BYTES) {
    throw new Error("musicxml_resource_limit");
  }
  // Standard external MusicXML DOCTYPE declarations are harmless to our parsers;
  // internal subsets/entities are never accepted, including obfuscated payloads.
  if (/<!ENTITY\b|<!DOCTYPE[^>]*\[/iu.test(source)) throw new Error("musicxml_resource_limit");
  let tags = 0;
  let depth = 0;
  let parts = 0;
  let measures = 0;
  let partMeasures = 0;
  let notes = 0;
  let repeats = 0;
  const tokens = /<!--[\s\S]*?-->|<\?[^]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<([^>]+)>/gu;
  for (const match of source.matchAll(tokens)) {
    if (!match[1] || match[1].startsWith("!")) continue;
    if (++tags > 100_000 || match[1].length > 4096) throw new Error("musicxml_resource_limit");
    const tag = match[1];
    if (tag.startsWith("/")) { depth -= 1; continue; }
    if (!tag.endsWith("/") && ++depth > 64) throw new Error("musicxml_resource_limit");
    const name = tag.match(/^([^\s/]+)/u)?.[1];
    if (name === "part") { parts += 1; partMeasures = 0; }
    if (name === "measure") { measures += 1; partMeasures += 1; }
    if (name === "note") notes += 1;
    if (name === "repeat") {
      repeats += 1;
      const times = tag.match(/\btimes\s*=\s*["']([^"']*)["']/u)?.[1];
      if (times !== undefined && (!/^[1-8]$/u.test(times))) throw new Error("musicxml_resource_limit");
    }
    if (parts > MUSICXML_MAX_PARTS || measures > 8192 || partMeasures > 512 || notes > 20_000 || repeats > 64) {
      throw new Error("musicxml_resource_limit");
    }
    // DOM/SVG layout cannot be interrupted like compilation. Admit a smaller
    // score before OSMD allocates its model or creates any graphical systems.
    if (rendering && (parts > 16 || measures > 2048 || partMeasures > 256 || notes > 10_000 || tags > 60_000)) {
      throw new Error("musicxml_resource_limit");
    }
  }
}
