import "server-only";
import path from "node:path";
import { Worker } from "node:worker_threads";
import type { MusicXmlCompileOptions, MusicXmlPlaybackCompilation } from "./types";
import { assertMusicXmlResourceBounds, MUSICXML_COMPILE_TIMEOUT_MS } from "./resource-limits";

let activeAnalyses = 0;

// Bound workers per process across signing, download and compilation.
export async function withMusicXmlAnalysisBudget<T>(work: () => Promise<T>): Promise<T> {
  if (activeAnalyses >= 2) throw new Error("musicxml_analysis_busy");
  activeAnalyses += 1;
  try {
    return await work();
  } finally {
    activeAnalyses -= 1;
  }
}

export async function compileMusicXmlIsolated(sourceXml: string, options: MusicXmlCompileOptions): Promise<MusicXmlPlaybackCompilation> {
  assertMusicXmlResourceBounds(sourceXml);
  const worker = new Worker(path.join(process.cwd(), ".generated/musicxml-server-worker.cjs"), {
    workerData: { sourceXml, options },
    resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
  });
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("musicxml_analysis_timeout")), MUSICXML_COMPILE_TIMEOUT_MS);
      const finish = (callback: () => void) => { clearTimeout(timer); callback(); };
      worker.once("message", (message) => finish(() => message.error ? reject(new Error(message.error)) : resolve(message.result)));
      worker.once("error", (error) => finish(() => reject(error)));
      worker.once("exit", () => finish(() => reject(new Error("musicxml_analysis_worker_exit"))));
    });
  } finally {
    await worker.terminate();
  }
}
