import { baseArchiveStore } from "../../../../lib/archive/store";
import { validTrigger, triggerCredentials } from "../../../../lib/collection/trigger-auth";
import { writesPaused } from "../../../../lib/archive/maintenance";
import { scheduledCollectionState } from "../../../../lib/ops/schedule";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
  if (!triggerCredentials().length) return reply({ error: "COLLECTION_DISABLED" }, 503);
  if (!validTrigger(request.headers.get("authorization")))
    return reply({ error: "UNAUTHORIZED" }, 401);
  if (writesPaused()) return reply({ state: "paused" });
  try {
    return reply(await scheduledCollectionState(baseArchiveStore()));
  } catch {
    return reply({ error: "SCHEDULE_UNAVAILABLE" }, 503);
  }
}
