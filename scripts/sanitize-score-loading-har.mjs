import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [inputArgument, outputArgument] = process.argv.slice(2);
assert.ok(
  inputArgument && outputArgument,
  "Usage: node scripts/sanitize-score-loading-har.mjs <input.har|-> <output.har>",
);

const inputPath = inputArgument === "-" ? null : path.resolve(inputArgument);
const outputPath = path.resolve(outputArgument);
if (inputPath) {
  assert.notEqual(inputPath, outputPath, "Input and output HAR paths must differ.");
}

const har = JSON.parse(readFileSync(inputPath ?? 0, "utf8"));
assert.ok(Array.isArray(har?.log?.entries), "The input is not a valid HAR file.");

har.log.pages = (har.log.pages ?? []).map((page) =>
  sanitizeNestedUrls({ ...page, title: "[redacted]" })
);
if ("comment" in har.log) har.log.comment = "[redacted]";
har.log.entries = har.log.entries.map((entry) => sanitizeEntry(entry));

writeFileSync(outputPath, `${JSON.stringify(har, null, 2)}\n`, {
  encoding: "utf8",
  flag: "wx",
});
process.stdout.write(
  `${JSON.stringify({ entries: har.log.entries.length, output: outputPath })}\n`,
);

function sanitizeEntry(entry) {
  const originalUrl = entry.request?.url ?? "";
  const requestKind = classifyRequest(originalUrl);
  const requestUrl = redactUrl(originalUrl, requestKind);
  const sanitizedEntry = sanitizeNestedUrls({
    ...entry,
    request: {
      ...entry.request,
      cookies: [],
      headers: safeHeaders(entry.request?.headers, true),
      postData: undefined,
      queryString: [],
      url: requestUrl.redacted,
    },
    response: {
      ...entry.response,
      content: entry.response?.content
        ? { ...entry.response.content, text: undefined }
        : entry.response?.content,
      cookies: [],
      headers: safeHeaders(entry.response?.headers, false),
      redirectURL: entry.response?.redirectURL
        ? redactUrl(entry.response.redirectURL, "redirect").redacted
        : "",
    },
  });
  return {
    ...sanitizedEntry,
    _choirspaceSanitized: {
      requestKind,
      resourceHash: requestUrl.resourceHash,
      urlHash: requestUrl.urlHash,
    },
  };
}

function safeHeaders(headers, request) {
  const allowed = new Set(
    request
      ? ["accept", "content-type", "purpose", "range", "sec-fetch-dest"]
      : [
          "accept-ranges",
          "age",
          "cache-control",
          "cf-cache-status",
          "content-encoding",
          "content-length",
          "content-range",
          "content-type",
          "server-timing",
          "timing-allow-origin",
          "vary",
          "x-cache",
        ],
  );
  return (headers ?? []).filter((header) =>
    allowed.has(String(header.name).toLowerCase())
  );
}

function redactUrl(value, requestKind = classifyRequest(value)) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return {
      redacted: "https://redacted.invalid/__invalid_url__",
      resourceHash: hash(value),
      urlHash: hash(value),
    };
  }
  if (parsed.hostname === "redacted.invalid") {
    return {
      redacted: parsed.href,
      resourceHash: hash(parsed.pathname),
      urlHash: hash(parsed.href),
    };
  }
  const resource = `${parsed.origin}${parsed.pathname}`;
  const resourceHash = hash(resource);
  const urlHash = hash(parsed.href);
  return {
    redacted: `https://redacted.invalid/__redacted__/${requestKind}/${resourceHash}`,
    resourceHash,
    urlHash,
  };
}

function sanitizeNestedUrls(value) {
  if (Array.isArray(value)) return value.map(sanitizeNestedUrls);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      sanitizeNestedValue(key, child),
    ]),
  );
}

function sanitizeNestedValue(key, value) {
  const normalizedKey = key.toLowerCase();
  if (normalizedKey === "comment") return "[redacted]";
  if (
    typeof value === "string" &&
    (normalizedKey.includes("url") || normalizedKey.includes("path"))
  ) {
    return redactUrl(value).redacted;
  }
  if (
    typeof value === "string" &&
    (/https?:\/\//iu.test(value) || /(?:token|signature)=/iu.test(value))
  ) {
    return "[redacted]";
  }
  return sanitizeNestedUrls(value);
}

function classifyRequest(value) {
  let pathname;
  try {
    pathname = new URL(value).pathname;
  } catch {
    return "unknown";
  }
  if (pathname.includes("/storage/v1/object/")) return "storage";
  if (pathname.includes("/offline-assets/")) return "offline-asset-api";
  if (pathname.includes("/pdf-annotations/")) return "pdf-annotations-api";
  if (pathname.startsWith("/_next/static/")) return "next-static";
  if (pathname.startsWith("/api/")) return "other-api";
  return "document-or-rsc";
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}
