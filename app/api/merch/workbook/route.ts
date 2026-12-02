import { requirePrivateRoomOwner } from "../../../../lib/archive/private-rooms";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { archiveContext, failure } from "../../../../lib/archive/access";
import { merchFor } from "../../../../lib/merch/catalog";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    if (!merchFor(ctx).fullDownload) throw Error("NOT_FOUND");
    const bytes = await readFile(join(process.cwd(), "merch-assets", "catalog.xlsx"));
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="AUSPEX-merch.xlsx"; filename*=UTF-8''${encodeURIComponent("AUSPEX-周边策划清单.xlsx")}`,
      },
    });
  } catch (error) {
    return failure(error);
  }
}
