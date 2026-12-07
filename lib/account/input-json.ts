import { sameOrigin } from "../archive/access";
export async function inputJSON(r: Request) {
  sameOrigin(r);
  if (!r.headers.get("origin") || !r.headers.get("content-type")?.startsWith("application/json"))
    throw Error("CROSS_ORIGIN");
  const reader = r.body?.getReader();
  if (!reader) throw Error("INVALID_FIELDS");
  const chunks: Uint8Array[] = [];
  let n = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > 32768) {
      await reader.cancel();
      throw Error("INVALID_FIELDS");
    }
    chunks.push(value);
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v)) throw Error();
    return v as Record<string, unknown>;
  } catch {
    throw Error("INVALID_FIELDS");
  }
}
