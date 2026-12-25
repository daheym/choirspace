/** Read untrusted HTTP text without buffering an unbounded body first. */
export async function readBoundedBytes(
  input: Pick<Response, "headers" | "body">,
  maxBytes: number,
): Promise<ArrayBuffer> {
  const declared = Number(input.headers.get("content-length") ?? 0);
  if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) {
    await input.body?.cancel();
    throw new Error("input_too_large");
  }
  if (!input.body) return new ArrayBuffer(0);
  const reader = input.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("input_too_large");
      chunks.push(value);
    }
    const result = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
    return result.buffer;
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function readBoundedText(input: Pick<Response, "headers" | "body">, maxBytes: number) {
  return new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedBytes(input, maxBytes));
}
