export async function boundedForm(request: Request, limit = 5 * 1024 * 1024) {
  if (!request.body) throw new Error("INVALID_FIELDS");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("IMAGE_TOO_LARGE");
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return new Response(data, {
    headers: { "Content-Type": request.headers.get("content-type") || "" },
  }).formData();
}
