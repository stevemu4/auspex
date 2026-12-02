import { requireArchiveEditor } from "../../../../lib/archive/sharing";
import { archiveContext, failure, json, sameOrigin } from "../../../../lib/archive/access";
import { importTableRow } from "../../../../lib/archive/table-import";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const ctx = await archiveContext();
    requireArchiveEditor(ctx);
    const { repo, ownerId, user } = ctx;
    const limit = 5_000_000;
    if (Number(request.headers.get("content-length")) > limit)
      return json({ error: "单条导入材料过大" }, 413);
    const reader = request.body?.getReader();
    if (!reader) throw new Error("INVALID_IMPORT");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return json({ error: "单条导入材料过大" }, 413);
      }
      chunks.push(value);
    }
    let body: unknown;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new Error("INVALID_IMPORT");
    }
    return json(await importTableRow(repo, ownerId, body, user.id));
  } catch (e) {
    return failure(e);
  }
}
