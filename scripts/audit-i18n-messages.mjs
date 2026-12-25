import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const messagesDir = path.join(process.cwd(), "messages");
const sourceLocale = "en";
const sourcePath = path.join(messagesDir, `${sourceLocale}.json`);
let hasError = false;

function readMessages(filePath) {
  const source = readFileSync(filePath, "utf8");
  const duplicateKeys = findDuplicateObjectKeys(source);

  if (duplicateKeys.length > 0) {
    hasError = true;
    console.error(`${path.basename(filePath)}: duplicate JSON keys`);
    for (const duplicate of duplicateKeys) {
      console.error(`  - ${duplicate.path} (line ${duplicate.line})`);
    }
  }

  return JSON.parse(source);
}

function findDuplicateObjectKeys(source) {
  const stack = [];
  const duplicates = [];

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (character === "{") {
      const parent = stack.at(-1);
      const objectPath =
        parent?.type === "object" && parent.currentKey
          ? [...parent.path, parent.currentKey]
          : parent?.path ?? [];
      stack.push({
        currentKey: null,
        keys: new Set(),
        path: objectPath,
        type: "object",
      });
      continue;
    }

    if (character === "[") {
      const parent = stack.at(-1);
      stack.push({
        path:
          parent?.type === "object" && parent.currentKey
            ? [...parent.path, parent.currentKey]
            : parent?.path ?? [],
        type: "array",
      });
      continue;
    }

    if (character === "}" || character === "]") {
      stack.pop();
      continue;
    }

    if (character === ",") {
      const context = stack.at(-1);
      if (context?.type === "object") {
        context.currentKey = null;
      }
      continue;
    }

    if (character !== "\"") {
      continue;
    }

    const start = index;
    let escaped = false;

    for (index += 1; index < source.length; index += 1) {
      const stringCharacter = source[index];
      if (!escaped && stringCharacter === "\"") {
        break;
      }

      escaped = !escaped && stringCharacter === "\\";
      if (stringCharacter !== "\\") {
        escaped = false;
      }
    }

    let nextIndex = index + 1;
    while (/\s/.test(source[nextIndex] ?? "")) {
      nextIndex += 1;
    }

    const context = stack.at(-1);
    if (source[nextIndex] !== ":" || context?.type !== "object") {
      continue;
    }

    const key = JSON.parse(source.slice(start, index + 1));
    const keyPath = [...context.path, key].join(".");

    if (context.keys.has(key)) {
      duplicates.push({
        line: source.slice(0, start).split(/\r?\n/).length,
        path: keyPath,
      });
    } else {
      context.keys.add(key);
    }

    context.currentKey = key;
  }

  return duplicates;
}

function collectKeys(value, prefix = "") {
  return Object.entries(value).flatMap(([key, child]) => {
    const nextPrefix = prefix ? `${prefix}.${key}` : key;

    if (child && typeof child === "object" && !Array.isArray(child)) {
      return collectKeys(child, nextPrefix);
    }

    return nextPrefix;
  });
}

function collectStrings(value, prefix = "") {
  return Object.entries(value).flatMap(([key, child]) => {
    const nextPrefix = prefix ? `${prefix}.${key}` : key;

    if (typeof child === "string") {
      return [{ key: nextPrefix, value: child }];
    }

    if (child && typeof child === "object" && !Array.isArray(child)) {
      return collectStrings(child, nextPrefix);
    }

    return [];
  });
}

const sourceMessages = readMessages(sourcePath);
const sourceKeys = collectKeys(sourceMessages).sort();

// Locale parity alone cannot catch an entire namespace removed from every
// locale while an existing page still uses it.
for (const directory of ["app", "components", "lib"]) {
  for (const file of readdirSync(directory, { recursive: true })) {
    if (!/\.tsx?$/u.test(file)) continue;
    const filename = path.join(directory, file);
    const code = readFileSync(filename, "utf8");
    const calls = /\b(?:use|get)Translations\(\s*(?:\{[^}]*?\bnamespace:\s*)?["']([a-zA-Z0-9._-]+)["']/gu;
    for (const [, namespace] of code.matchAll(calls)) {
      const value = namespace.split(".").reduce((messages, key) => messages?.[key], sourceMessages);
      if (!value || typeof value !== "object") {
        hasError = true;
        console.error(`${filename}: unknown translation namespace ${namespace}`);
      }
    }
  }
}
const localeFiles = readdirSync(messagesDir)
  .filter((fileName) => fileName.endsWith(".json") && fileName !== `${sourceLocale}.json`)
  .sort();

for (const fileName of localeFiles) {
  const localePath = path.join(messagesDir, fileName);
  const localeMessages = readMessages(localePath);
  const localeKeys = collectKeys(localeMessages).sort();
  const localeKeySet = new Set(localeKeys);
  const sourceKeySet = new Set(sourceKeys);
  const missing = sourceKeys.filter((key) => !localeKeySet.has(key));
  const extra = localeKeys.filter((key) => !sourceKeySet.has(key));

  if (missing.length === 0 && extra.length === 0) {
    console.log(`${fileName}: ${localeKeys.length} keys match ${sourceLocale}.json`);
  } else {
    hasError = true;
    console.error(`${fileName}: key mismatch against ${sourceLocale}.json`);

    if (missing.length > 0) {
      console.error("Missing keys:");
      for (const key of missing) {
        console.error(`  - ${key}`);
      }
    }

    if (extra.length > 0) {
      console.error("Extra keys:");
      for (const key of extra) {
        console.error(`  - ${key}`);
      }
    }
  }

  if (fileName === "de.json") {
    const deprecatedLoopTerms = collectStrings(localeMessages).filter(({ value }) =>
      /schleif/i.test(value),
    );
    if (deprecatedLoopTerms.length > 0) {
      hasError = true;
      console.error(`${fileName}: use "Loop" consistently instead of "Schleife"`);
      for (const { key, value } of deprecatedLoopTerms) {
        console.error(`  - ${key}: ${value}`);
      }
    }
  }
}

if (hasError) {
  process.exit(1);
}
