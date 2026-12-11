import { archiveContext, failure } from "../../../../../lib/archive/access";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    if (!(await archiveContext()).admin) throw Error("FORBIDDEN");
    const { key } = await params;
    if (!/^[a-f0-9]{64}$/.test(key)) throw Error("NOT_FOUND");
    const bytes = await readFile(
      resolve(process.cwd(), "../jobs/xhs/data/avatars", key + ".png"),
    ).catch(() => null);
    if (!bytes || createHash("sha256").update(bytes).digest("hex") !== key)
      throw Error("NOT_FOUND");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        Vary: "Cookie",
      },
    });
  } catch (e) {
    return failure(e);
  }
}
