/** Bound the stream even when the caller omits Content-Length. */
export async function boundedBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit || !request.body)
    throw Error("INVALID_FIELDS");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        void reader.cancel().catch(() => {});
        throw Error("INVALID_FIELDS");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}
