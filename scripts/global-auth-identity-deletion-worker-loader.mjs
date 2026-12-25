// Loads the one authoritative global Auth identity deletion worker.
//
// The worker is TypeScript with a `server-only` import and `@/` path aliases,
// so a plain `import()` cannot reach it from a Node script. It is bundled in
// memory with esbuild and imported from a data URL -- the mechanism Batch B
// already used in scripts/run-global-auth-identity-deletion.mjs and in its
// check suite, extracted here so the local runner, the production runner and
// every test suite load the *same* module the same way.
//
// This is the whole point of the Phase 4.5 split: local transport and remote
// transport differ in how they are configured and guarded, never in what they
// execute. The deletion algorithm exists once, in
// lib/privileged/global-identity-deletion.ts, and nothing outside it decides
// whether an identity may be deleted.
import { build } from "esbuild";

export const WORKER_MODULE = "lib/privileged/global-identity-deletion.ts";

export async function loadGlobalIdentityDeletionWorker() {
  const bundle = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    conditions: ["react-server"],
    entryPoints: [WORKER_MODULE],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
  });

  const source = Buffer.from(bundle.outputFiles[0].text).toString("base64");
  return import(`data:text/javascript;base64,${source}`);
}
