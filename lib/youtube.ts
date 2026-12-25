export function extractYouTubeVideoId(value: string | null) {
  const url = parseUrl(value);

  if (!url) {
    return null;
  }

  if (belongsTo(url.hostname, "youtu.be")) {
    return url.pathname.split("/").filter(Boolean)[0] ?? null;
  }

  if (isYouTubeHost(url.hostname)) {
    if (url.pathname.startsWith("/embed/")) {
      return url.pathname.split("/").filter(Boolean)[1] ?? null;
    }

    return cleanYouTubeVideoId(url.searchParams.get("v"));
  }

  return null;
}

export function extractYouTubeStartSeconds(value: string | null) {
  const url = parseUrl(value);

  if (!url) {
    return null;
  }

  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
  const timestamp =
    getSearchParam(url.searchParams, "start") ??
    getSearchParam(url.searchParams, "t") ??
    hashParams.get("start") ??
    hashParams.get("t");

  return parseYouTubeTimestamp(timestamp);
}

export function youtubeEmbedUrl(videoId: string, sourceUrl?: string | null) {
  const url = new URL(
    `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`,
  );
  const startSeconds = extractYouTubeStartSeconds(sourceUrl ?? null);

  if (startSeconds) {
    url.searchParams.set("start", String(startSeconds));
  }

  return url.toString();
}

function parseUrl(value: string | null) {
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value.replaceAll("&amp;", "&"));
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function isYouTubeHost(hostname: string) {
  return belongsTo(hostname, "youtube.com") || belongsTo(hostname, "youtube-nocookie.com");
}

function belongsTo(hostname: string, domain: string) {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function cleanYouTubeVideoId(value: string | null) {
  return value?.split(/[?&]/)[0] || null;
}

function getSearchParam(params: URLSearchParams, key: string) {
  const directValue = params.get(key);

  if (directValue) {
    return directValue;
  }

  for (const value of params.values()) {
    const nestedParams = new URLSearchParams(value.replace(/^[^?&]*/, ""));
    const nestedValue = nestedParams.get(key);

    if (nestedValue) {
      return nestedValue;
    }
  }

  return null;
}

function parseYouTubeTimestamp(value: string | null) {
  if (!value) {
    return null;
  }

  const timestamp = value.trim().toLowerCase();

  if (/^\d+$/.test(timestamp)) {
    return Number(timestamp);
  }

  if (/^\d+(?::\d+){1,2}$/.test(timestamp)) {
    const parts = timestamp.split(":").map(Number);
    return parts.reduce((total, part) => total * 60 + part, 0);
  }

  let seconds = 0;
  let matched = false;
  const unitPattern = /(\d+)(h|m|s)/g;
  let match: RegExpExecArray | null;

  while ((match = unitPattern.exec(timestamp)) !== null) {
    matched = true;
    const amount = Number(match[1]);
    const unit = match[2];

    if (unit === "h") {
      seconds += amount * 60 * 60;
    } else if (unit === "m") {
      seconds += amount * 60;
    } else {
      seconds += amount;
    }
  }

  return matched ? seconds : null;
}
