#!/usr/bin/env node

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const rootDir = process.cwd();
const skippedDirectories = new Set([
  ".git",
  ".next",
  "build",
  "test-results",
  "playwright-report",
  ".vercel",
  "node_modules",
  "public/alphatab",
  "supabase/.branches",
  "supabase/.temp",
]);
const skippedFiles = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "scripts/audit-supabase-connections.mjs",
  "public/sw.js",
  "public/sw.js.map",
]);
const scannedExtensions = new Set([
  ".cjs",
  ".js",
  ".json",
  ".jsx",
  ".mjs",
  ".ts",
  ".tsx",
]);
const directDbPackages = [
  "@neondatabase/serverless",
  "@prisma/client",
  "better-sqlite3",
  "drizzle-orm",
  "mysql",
  "mysql2",
  "pg",
  "postgres",
  "prisma",
];
const directDbEnvVars = [
  "DATABASE_URL",
  "DIRECT_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL",
  "POSTGRES_URL_NON_POOLING",
  "SUPABASE_DB_URL",
];

const findings = {
  high: [],
  medium: [],
  low: [],
  info: [],
};

function relativePath(filePath) {
  return path.relative(rootDir, filePath).replaceAll(path.sep, "/");
}

function addFinding(severity, title, filePath, lineNumber, detail) {
  findings[severity].push({
    title,
    location: filePath ? `${relativePath(filePath)}:${lineNumber}` : null,
    detail,
  });
}

function isSkippedDirectory(dirPath) {
  const relative = relativePath(dirPath);
  return skippedDirectories.has(relative) || skippedDirectories.has(path.basename(dirPath));
}

async function collectFiles(dirPath) {
  const entries = await readdir(dirPath, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relative = relativePath(fullPath);

    if (entry.isDirectory()) {
      if (!isSkippedDirectory(fullPath)) {
        files.push(...await collectFiles(fullPath));
      }

      continue;
    }

    if (skippedFiles.has(relative) || !scannedExtensions.has(path.extname(entry.name))) {
      continue;
    }

    files.push(fullPath);
  }

  return files;
}

async function scanPackageJson() {
  const packagePath = path.join(rootDir, "package.json");
  const packageJson = JSON.parse(await readFile(packagePath, "utf8"));
  const dependencies = {
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
    ...packageJson.optionalDependencies,
  };

  for (const packageName of directDbPackages) {
    if (packageName === "postgres" && packageJson.devDependencies?.postgres
        && !packageJson.dependencies?.postgres && !packageJson.optionalDependencies?.postgres) {
      addFinding("info", "CLI-only Postgres driver", packagePath, 1,
        "Used for the operator transfer and isolated concurrency regression. App imports remain forbidden.");
      continue;
    }
    if (dependencies[packageName]) {
      addFinding(
        "high",
        "Direct database driver dependency",
        packagePath,
        1,
        `${packageName} is installed and can open direct Postgres/database connections from serverless code.`,
      );
    }
  }
}

function scanCreateClientLoops(filePath, lines) {
  const loopStack = [];

  for (const [index, line] of lines.entries()) {
    while (loopStack.length > 0 && index + 1 > loopStack.at(-1).endLine) {
      loopStack.pop();
    }

    const startsBlockLoop =
      /\b(for|while)\s*\(|\.forEach\s*\(/.test(line) ||
      (/\.map\s*\(/.test(line) && /\basync\b|=>\s*{/.test(line));

    if (startsBlockLoop) {
      loopStack.push({ endLine: findBlockEnd(lines, index) });
    }

    if (loopStack.length > 0 && /\bcreate(Client|ServerClient|BrowserClient)?\s*\(/.test(line)) {
      addFinding(
        "medium",
        "Supabase client creation inside an obvious loop",
        filePath,
        index + 1,
        "Create the Supabase client once and pass it into the loop body.",
      );
    }

    const previousLine = lines[index - 1] ?? "";

    if (
      loopStack.length > 0 &&
      /await\s+.*\.from\(/.test(line) &&
      !previousLine.includes("audit-supabase-connections-ignore-next-line")
    ) {
      addFinding(
        "medium",
        "Sequential Supabase query inside a loop",
        filePath,
        index + 1,
        "Prefer a set-based query, .in(...) filter, upsert, or Promise.all where practical.",
      );
    }
  }
}

function findBlockEnd(lines, startIndex) {
  let depth = 0;
  let sawBrace = false;

  for (let index = startIndex; index < lines.length; index += 1) {
    for (const char of lines[index]) {
      if (char === "{") {
        depth += 1;
        sawBrace = true;
      } else if (char === "}") {
        depth -= 1;
      }
    }

    if (sawBrace && depth <= 0) {
      return index + 1;
    }
  }

  return Math.min(startIndex + 8, lines.length);
}

async function scanFile(filePath) {
  const source = await readFile(filePath, "utf8");
  const lines = source.split(/\r?\n/);
  scanCreateClientLoops(filePath, lines);
  const relative = relativePath(filePath);
  const operatorConnection = relative === "scripts/lib/operator-database.mjs"
    || relative === "scripts/member-invitation-lock-order-check.mjs";

  for (const [index, line] of lines.entries()) {
    const lineNumber = index + 1;

    if (operatorConnection && line === 'import postgres from "postgres";') continue;
    if (!relative.endsWith(".json") && !relative.startsWith("scripts/") && !relative.startsWith("tests/") &&
        /scripts\/(?:lib\/operator-database|setup-owner|backup-supabase|member-invitation-lock-order-check)\.mjs/.test(line)) {
      addFinding("high", "Operator database code in runtime", filePath, lineNumber,
        "Only maintenance scripts may import these direct Postgres tools.");
    }
    if (new RegExp(`from\\s+["'](${directDbPackages.join("|").replaceAll("/", "\\/")})["']|require\\(["'](${directDbPackages.join("|").replaceAll("/", "\\/")})["']\\)`).test(line)) {
      addFinding(
        "high",
        "Direct database driver import",
        filePath,
        lineNumber,
        "This can open direct database connections outside the Supabase API/pooler path.",
      );
    }

    if (new RegExp(`process\\.env\\.(${directDbEnvVars.join("|")})\\b`).test(line)) {
      addFinding(
        "high",
        "Direct database connection environment variable",
        filePath,
        lineNumber,
        "Serverless code should not use direct Postgres URLs. Use Supabase client APIs, or the Supabase Pooler only when direct SQL is required.",
      );
    }

    if (
      !(operatorConnection && /^\s*(?:return|const db =) postgres\(/.test(line)) &&
      /\b(new\s+(Pool|Client)\b|postgres\s*\((?!\?:)|drizzle\s*\()/.test(line)
    ) {
      addFinding(
        "high",
        "Direct database connection constructor",
        filePath,
        lineNumber,
        "This looks like code that can open database sockets directly.",
      );
    }

    if (/\bsetInterval\s*\(|refetchInterval\b/.test(line)) {
      addFinding(
        "medium",
        "Polling pattern",
        filePath,
        lineNumber,
        "Polling Supabase from the browser or route handlers can multiply request volume.",
      );
    }

    if (/router\.refresh\s*\(/.test(line)) {
      addFinding(
        "low",
        "Manual router refresh",
        filePath,
        lineNumber,
        "Manual refresh after a user action is acceptable. Check that it is not called from a timer.",
      );
    }

    if (/\.createSignedUrl\s*\(/.test(line)) {
      addFinding(
        "info",
        "Single signed URL creation",
        filePath,
        lineNumber,
        "Acceptable for preview/detail pages. For lists, prefer createSignedUrls(...) or lazy loading.",
      );
    }
  }
}

function printFindings() {
  for (const severity of ["high", "medium", "low", "info"]) {
    const group = findings[severity];
    const label = severity.toUpperCase();
    console.log(`\n${label} (${group.length})`);

    if (group.length === 0) {
      console.log("  none");
      continue;
    }

    for (const finding of group) {
      console.log(`  - ${finding.title}`);

      if (finding.location) {
        console.log(`    ${finding.location}`);
      }

      console.log(`    ${finding.detail}`);
    }
  }
}

await scanPackageJson();

for (const filePath of await collectFiles(rootDir)) {
  await scanFile(filePath);
}

printFindings();

if (findings.high.length > 0) {
  console.error("\nHigh-risk Supabase connection findings were found.");
  process.exit(1);
}

console.log("\nNo high-risk direct database connection patterns found.");
