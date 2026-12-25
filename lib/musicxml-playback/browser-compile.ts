"use client";

import { assertMusicXmlResourceBounds, MUSICXML_COMPILE_TIMEOUT_MS } from "./resource-limits";
import type { MusicXmlCompileOptions, MusicXmlPlaybackCompilation } from "./types";

let activeWorkers = 0;

export async function compileMusicXmlInBrowser(sourceXml: string, options: MusicXmlCompileOptions,
  signal: AbortSignal): Promise<MusicXmlPlaybackCompilation> {
  signal.throwIfAborted();
  assertMusicXmlResourceBounds(sourceXml);
  if (activeWorkers >= 2) throw new Error("musicxml_analysis_busy");
  activeWorkers += 1;
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    worker = new Worker("/alphatab/musicxml-compiler-worker.js", { type: "module" });
    return await new Promise((resolve, reject) => {
      abort = () => reject(new Error("musicxml_analysis_aborted"));
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => reject(new Error("musicxml_analysis_timeout")), MUSICXML_COMPILE_TIMEOUT_MS);
      worker!.onerror = () => reject(new Error("musicxml_analysis_failed"));
      worker!.onmessageerror = () => reject(new Error("musicxml_analysis_failed"));
      worker!.onmessage = (event) => event.data.error
        ? reject(new Error(event.data.error)) : resolve(event.data.result);
      worker!.postMessage({ sourceXml, options });
    });
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
    worker?.terminate();
    activeWorkers -= 1;
  }
}
