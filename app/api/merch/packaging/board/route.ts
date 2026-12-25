import { archiveContext, failure, json, sameOrigin } from "../../../../../lib/archive/access";
import { requirePrivateRoomOwner } from "../../../../../lib/archive/private-rooms";
import { safeId } from "../../../../../lib/archive/repository";
import { boundedBody } from "../../../../../lib/archive/limited-body";
import { merchFor } from "../../../../../lib/merch/catalog";
import { archiveEntries, catalogEntries } from "../../../../../lib/packaging/records";
import { mergeRows } from "../../../../../lib/packaging/library";
import { accountBoard } from "../../../../../lib/packaging/board";
export const dynamic = "force-dynamic";
async function board(request?: Request) {
  try {
    if (request) sameOrigin(request);
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    const { catalog, photos } = merchFor(ctx);
    const live = await archiveEntries(ctx.repo);
    if (live.missing) throw Error("INCOMPLETE_ARCHIVE");
    const rows = mergeRows(
      catalogEntries(catalog.rows, photos, () => undefined),
      live.rows,
      new Set(live.ids),
    );
    const visible = new Set(rows.map((r) => r.id));
    const payload = request
      ? JSON.parse((await boundedBody(request, 256 * 1024)).toString("utf8"))
      : undefined;
    const prefix = ctx.repo.root + "boards/" + safeId(ctx.user.id) + "/versions/";
    return json(await accountBoard(ctx.repo.store, prefix, visible, payload));
  } catch (e) {
    return failure(e);
  }
}
export async function GET() {
  return board();
}
export async function POST(request: Request) {
  return board(request);
}
