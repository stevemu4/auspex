import { archiveContext, failure } from "../../../../../lib/archive/access";
import { ownsPrivateRooms } from "../../../../../lib/archive/private-rooms";
import { readApprovedHistoryPhoto } from "../../../../../lib/archive/xhs-history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    const ctx = await archiveContext();
    if (!ctx.admin || !ownsPrivateRooms(ctx.user)) throw Error("PRIVATE_ROOM");
    const { key } = await params;
    const photo = readApprovedHistoryPhoto(key);
    if (!photo) throw Error("NOT_FOUND");
    return new Response(new Uint8Array(photo.bytes), {
      headers: {
        "Content-Type": photo.type,
        "Content-Length": String(photo.bytes.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
