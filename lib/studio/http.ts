import { failure, json, sameOrigin } from "../archive/access";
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
export function studioError(e: unknown) {
  const m = e instanceof Error ? e.message : "";
  const match = /^STUDIO_HTTP_(\d{3})(?:_([a-zA-Z0-9_-]+))?$/.exec(m);
  if (match)
    return json(
      { error: `供应商返回 HTTP ${match[1]}${match[2] ? "（" + match[2] + "）" : ""}。` },
      502,
    );
  const messages: Record<string, [number, string]> = {
    STUDIO_NEW_KEY: [400, "启用接口或更换地址时，请输入对应的 Key。"],
    STUDIO_CONTEXT: [409, "对话上下文已失效或过长，请重新开始。"],
    PLAN_BUSY: [429, "上一条请求仍在处理中，请稍后再试。"],
    PROVIDER_CALL_NOT_RESERVED: [409, "此请求已经提交。"],
    STUDIO_NETWORK: [502, "AUSPEX 连接供应商失败，请稍后重试。"],
  };
  if (messages[m]) return json({ error: messages[m][1] }, messages[m][0]);
  return failure(e);
}
