import { execFileSync } from "node:child_process";

let container: string | undefined;

export function disposableDatabase() {
  container ??= execFileSync(process.execPath, ["scripts/lib/disposable-target.mjs"], {
    cwd: process.cwd(), encoding: "utf8", windowsHide: true,
  }).trim();
  return { container };
}
