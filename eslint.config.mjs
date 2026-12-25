import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    ".vercel/**",
    // Generated bundles and local operator evidence are not application source.
    ".generated/**",
    ".phase7h/**",
    ".storage-backups/**",
    ".storage-inventory/**",
    ".score-loading-traces/**",
    "next-env.d.ts",
    "public/alphatab/**",
    "public/sw.js",
    "public/sw.js.map",
    "supabase/.temp/**",
    "supabase/.branches/**",
  ]),
]);

export default eslintConfig;
