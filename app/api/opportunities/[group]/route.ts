import { requirePrivateRoomOwner } from "../../../../lib/archive/private-rooms";
import { archiveContext, failure, json, sameOrigin } from "../../../../lib/archive/access";
import { isGroup, listEntries, saveEntry } from "../../../../lib/opportunities/entries";
export const dynamic = "force-dynamic";
type Params = { params: Promise<{ group: string }> };
export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    const { group } = await params;
    if (!isGroup(group)) throw Error("NOT_FOUND");
    return json({ rows: await listEntries(ctx.store, ctx, group) });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request, { params }: Params) {
  try {
    sameOrigin(request);
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    if (!ctx.canEdit) throw Error("ARCHIVE_READ_ONLY");
    const { group } = await params;
    if (!isGroup(group)) throw Error("NOT_FOUND");
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      throw Error("INVALID_FIELDS");
    const body = await request.json().catch(() => null);
    if (!body) throw Error("INVALID_FIELDS");
    return json({
      entry: await saveEntry(ctx.store, ctx, group, body.id, body.fields, body.expectedVersion),
    });
  } catch (e) {
    return failure(e);
  }
}
