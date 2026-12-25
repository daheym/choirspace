import * as alphaTab from "../../public/alphatab/alphaTab.core.mjs";
import { compileMusicXmlWithAlphaTab } from "./compiler";
import type { MusicXmlCompileOptions } from "./types";

self.onmessage = (event: MessageEvent<{ sourceXml: string; options: MusicXmlCompileOptions }>) => {
  try {
    self.postMessage({ result: compileMusicXmlWithAlphaTab(event.data.sourceXml,
      alphaTab as unknown as Parameters<typeof compileMusicXmlWithAlphaTab>[1], event.data.options) });
  } catch {
    self.postMessage({ error: "musicxml_resource_limit" });
  }
};
