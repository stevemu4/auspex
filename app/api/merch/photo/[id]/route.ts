import { requirePrivateRoomOwner } from "../../../../../lib/archive/private-rooms";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { archiveContext, failure } from "../../../../../lib/archive/access";
import { visiblePicture } from "../../../../../lib/merch/catalog";

export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    const picture = visiblePicture((await params).id, ctx);
    if (!picture) throw Error("NOT_FOUND");
    const thumb = new URL(request.url).searchParams.get("size") === "thumb";
    const file = join(
      process.cwd(),
      "merch-assets",
      thumb ? "thumb" : "full",
      picture.id + (thumb ? ".jpg" : ".webp"),
    );
    return new Response(new Uint8Array(await readFile(file)), {
      headers: {
        "Content-Type": thumb ? "image/jpeg" : "image/webp",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
