import { setTimeout as delay } from "node:timers/promises";

const READ_OPERATIONS = new Map([
  ["POST /rest/v1/rpc/storage_janitor_current_references", "current_references"],
  ["POST /rest/v1/rpc/storage_janitor_discover_ledger_candidates", "ledger_discovery"],
  ["POST /rest/v1/rpc/storage_janitor_discover_unbound_candidates", "unbound_discovery"],
  ["GET /storage/v1/bucket", "storage_buckets"],
  ...["choir-files", "concert-recordings", "organization-branding"].map((bucket) =>
    [`POST /storage/v1/object/list/${bucket}`, "storage_listing"]),
]);
const RETRY_DELAYS_MS = [500, 1500];
const TRANSIENT_HTTP = new Set([429, 502, 503, 504]);
const TRANSPORT_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_SOCKET",
]);

function transportCode(error) {
  const code = error?.cause?.code ?? error?.code;
  return TRANSPORT_CODES.has(code) ? code : "transport_error";
}

// Never log error messages, response bodies, URLs, request headers or payloads.
async function responseCode(response) {
  try {
    const body = await response.clone().json();
    return /^(?:PGRST\d{3}|[0-9A-Z]{5})$/u.test(body?.code ?? "")
      ? body.code : "http_error";
  } catch {
    return "http_error";
  }
}

export function createStorageJanitorProbeFetch({
  origin,
  fetchImpl = globalThis.fetch,
  report = () => {},
  sleep = delay,
}) {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const operation = url.origin === origin
      ? READ_OPERATIONS.get(`${method} ${url.pathname}`) : undefined;
    // Mutating RPCs and Storage removal never enter the retry loop.
    if (!operation) return fetchImpl(input, init);

    for (let attempt = 0; ; attempt += 1) {
      let response;
      let failure;
      try {
        // Cloning preserves a Request body for the next read-only attempt.
        response = await fetchImpl(input instanceof Request ? input.clone() : input, init);
      } catch (error) {
        failure = error;
      }
      if (response?.ok) return response;
      const code = response ? await responseCode(response) : transportCode(failure);
      const transient = response
        ? TRANSIENT_HTTP.has(response.status) || (response.status === 401 && code === "PGRST303")
        : TRANSPORT_CODES.has(code);
      const retry = transient && attempt < RETRY_DELAYS_MS.length && !init?.signal?.aborted
        && !(input instanceof Request && input.signal.aborted);
      report(retry ? "probe_retry" : "probe_failed", {
        operation, http_status: response?.status ?? 0, error_code: code,
        attempt: attempt + 1,
      });
      if (!retry) {
        if (failure) throw failure;
        return response;
      }
      await response?.body?.cancel();
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  };
}
