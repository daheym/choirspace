import assert from "node:assert/strict";
import { collectLearningPieces } from "../lib/offline/automatic-selection.ts";

const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
console.log("Pieces | EN | DE | DE × 3 ensembles | DE long × 3");
for (const count of [50, 100, 250, 500, 1000, 2000, 5000, 10000]) {
  const values = [count];
  for (const [title, width] of [["Morning by the river", 1], ["Frühling am Fluss", 1],
    ["Frühling am Fluss", 3], ["Über den Fluss – Fassung für gemischten Chor und Orchester ".repeat(3), 3]]) {
    let bytes = 0;
    const pages = [];
    for (let i = 0; i < count * width; i += 100) {
      const data = Array.from({ length: Math.min(100, count * width - i) }, (_, j) => {
        const index = i + j;
        const id = Math.floor(index / width);
        return { id: uuid(index), ensemble_id: uuid(index % width), pieces: {
          category: "SATB", composer: "Alex Beispiel", id: uuid(id), status: "in_progress", title: title + " " + id,
        } };
      });
      bytes += Buffer.byteLength(JSON.stringify(data));
      pages.push({ data, count: count * width - i, error: null });
    }
    const result = collectLearningPieces(async () => pages.shift());
    if (bytes > 2 ** 21) await assert.rejects(result, /metadata too large/u);
    else assert.equal((await result).length, count);
    values.push(bytes);
  }
  console.log(values.join(" | "));
}
