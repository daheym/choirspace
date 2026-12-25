// The unmodified processor from @soundtouchjs/audio-worklet. Verify against
// the lockfile installation and the production asset in the release checks.
const processorSha256 = "59635b112697ad403f7aebb46fc5386231d5db06877707afcec19f555b4d68ca";

export async function pitchWorkletUrl(source: URL): Promise<URL | string> {
  if (
    typeof window === "undefined" || navigator.onLine !== false ||
    source.origin !== window.location.origin || !navigator.serviceWorker?.controller
  ) return source;

  // Offline WebKit can reject worklet network loads, even for cached URLs.
  // Read only the exact bundled script already precached by the service worker.
  // A data URL keeps the verified self-contained module entirely in memory.
  let cached: Response | undefined;
  try {
    cached = await window.caches.match(source);
  } catch {
    return source;
  }
  if (!cached?.ok || cached.redirected ||
      !/^(?:text|application)\/javascript(?:;|$)/iu.test(cached.headers.get("content-type") ?? "")) {
    return source;
  }
  const bytes = await cached.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
  if (hex !== processorSha256) throw new Error("unexpected_audio_processor");
  return "data:text/javascript;charset=utf-8," + encodeURIComponent(new TextDecoder().decode(bytes));
}
