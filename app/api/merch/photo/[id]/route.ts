import { requirePrivateRoomOwner } from "../../../../../lib/archive/private-rooms";
import { readFile, stat } from "node:fs/promises";
import { archiveContext, failure } from "../../../../../lib/archive/access";
import { merchAssetPath, visiblePicture } from "../../../../../lib/merch/catalog";

export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    const picture = visiblePicture((await params).id, ctx);
    if (!picture) throw Error("NOT_FOUND");
    const thumb = new URL(request.url).searchParams.get("size") === "thumb";
    const file = merchAssetPath(picture.id, thumb);
    const info = await stat(file);
    const etag = `W/"${picture.id}-${thumb ? "t" : "f"}-${info.size}-${Math.floor(info.mtimeMs)}"`;
    if (request.headers.get("if-none-match") === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": "private, max-age=86400, must-revalidate",
          Vary: "Cookie",
        },
      });
    }
    return new Response(new Uint8Array(await readFile(file)), {
      headers: {
        "Content-Type": thumb ? "image/jpeg" : "image/webp",
        ETag: etag,
        "Cache-Control": "private, max-age=86400, must-revalidate",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
