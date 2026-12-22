import { archiveContext, failure, json } from "../../../../../lib/archive/access";
import { assertSameOrigin } from "../../../../../lib/archive/origin";
import { requirePrivateRoomOwner } from "../../../../../lib/archive/private-rooms";
import { merchFor } from "../../../../../lib/merch/catalog";
import { catalogEntries } from "../../../../../lib/packaging/records";
import { visualIndex, queryVector, similarities } from "../../../../../lib/packaging/inference";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    if (
      !request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length")) > 2048
    )
      throw Error("INVALID_FIELDS");
    const input = await request.json().catch(() => null);
    const q = typeof input?.query === "string" ? input.query.trim() : "";
    const id = typeof input?.photo === "string" ? input.photo : "";
    if (q.length > 160 || id.length > 100 || !!q === !!id) throw Error("INVALID_FIELDS");
    const index = await visualIndex();
    if (!index) throw Error("IMAGE_DISABLED");
    const { catalog, photos } = merchFor(ctx);
    const allowed = new Set(
      catalogEntries(catalog.rows, photos, () => undefined).flatMap((row) =>
        row.photos.map((p) => p.id),
      ),
    );
    if (id && (!allowed.has(id) || !index.has(id))) throw Error("NOT_FOUND");
    const vector = id ? index.get(id)!.vector.map((n) => n / 10000) : await queryVector(q);
    return json({ hits: similarities(index, allowed, vector, q) });
  } catch (e) {
    return failure(e);
  }
}
