// Deliberately invalid installation examples. Refuse them even if repeated
// in the URL, expected-project setting and the separate job confirmation.
export const exampleProjectRef = "yourprojectreference";
export const placeholderProjectRef = "replacewithprojectid";

export function protectedProject(ref) {
  return ref === exampleProjectRef || ref === placeholderProjectRef;
}

export function loopback(hostname) {
  return ["127.0.0.1", "localhost", "[::1]"].includes(hostname);
}

function parseOrigin(raw) {
  try {
    return typeof raw === "string" ? new URL(raw) : null;
  } catch {
    return null;
  }
}

// Trust a configured origin only. Never derive links from request headers.
export function siteOrigin(raw) {
  const site = parseOrigin(raw);
  if (!site || !["https:", "http:"].includes(site.protocol) ||
      (site.protocol !== "https:" && !loopback(site.hostname)) ||
      (raw !== site.origin && raw !== site.origin + "/")) {
    throw new Error("NEXT_PUBLIC_SITE_URL must be an HTTPS origin without a path. HTTP is for loopback only.");
  }
  return site.origin;
}

export function applicationProjectUrl(raw, expected) {
  const url = parseOrigin(raw);
  if (!url || url.username || url.password || url.search || url.hash
      || !["/", "/rest/v1", "/rest/v1/"].includes(url.pathname)
      || ![url.origin, url.origin + url.pathname].includes(raw)) {
    throw new Error("Invalid Supabase API URL. Use the Project URL without credentials or a query.");
  }
  if (loopback(url.hostname) && ["http:", "https:"].includes(url.protocol)) {
    if (expected && expected !== "local") throw new Error("A local database requires EXPECTED_SUPABASE_PROJECT_REF=local.");
    return url.origin;
  }
  const ref = /^([a-z0-9]{20})\.supabase\.co$/u.exec(url.hostname)?.[1];
  if (!ref || url.protocol !== "https:" || url.port || protectedProject(ref)
      || (typeof window === "undefined" && ref !== expected)) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must match EXPECTED_SUPABASE_PROJECT_REF for this installation.");
  }
  return url.origin;
}
