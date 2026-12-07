import { getStore } from "../../../../shared/company-blob.ts";
import { CloudbaseObjectStore, cloudbaseConfig } from "../../../../lib/archive/cloudbase-store";
import { baseArchiveStore } from "../../../../lib/archive/store";
import { writesPaused } from "../../../../lib/archive/maintenance";
import { validTrigger } from "../../../../lib/collection/trigger-auth";
import { pruneExpiredSessions } from "../../../../lib/ops/maintenance";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  if (!validTrigger(request.headers.get("authorization")))
    return reply({ error: "UNAUTHORIZED" }, 401);
  if (writesPaused()) return reply({ error: "ARCHIVE_MAINTENANCE" }, 503);
  try {
    const config = cloudbaseConfig();
    if (!config) throw Error("ATOMIC_DATABASE_REQUIRED");
    const db = new CloudbaseObjectStore(baseArchiveStore(), config);
    const coordination = await db.coordination<{ removed: number; more: boolean }>(
      "prune",
      "collection-v1/_control/",
    );
    const sessions = await pruneExpiredSessions(getStore("auspex-data"));
    return reply({ ok: true, coordination, sessions });
  } catch {
    return reply({ error: "MAINTENANCE_UNAVAILABLE" }, 503);
  }
}
