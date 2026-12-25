import { parentPort, workerData } from "node:worker_threads";
import * as alphaTab from "../../public/alphatab/alphaTab.core.mjs";
import { compileMusicXmlWithAlphaTab } from "./compiler";

try {
  parentPort!.postMessage({ result: compileMusicXmlWithAlphaTab(workerData.sourceXml,
    alphaTab as unknown as Parameters<typeof compileMusicXmlWithAlphaTab>[1], workerData.options) });
} catch {
  parentPort!.postMessage({ error: "musicxml_resource_limit" });
}
