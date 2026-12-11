import { archiveStore, baseArchiveStore } from "../../../../lib/archive/store";
import { readSharingPolicy } from "../../../../lib/archive/sharing";
import { writesPaused } from "../../../../lib/archive/maintenance";
import { triggerCredentials, validTrigger } from "../../../../lib/collection/trigger-auth";
import { observedTick } from "../../../../lib/ops/collection";
import { collectionKey, type CollectionStatus } from "../../../../lib/ops/status";
import { dayKey } from "../../../../lib/collection/config";
import { prepareReviewEvidence } from "../../../../lib/collection/review-evidence";
import { errorCode } from "../../../../lib/collection/engine";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Worker credentials only trigger bounded collection; overlap supports a safe token rotation. */
export async function POST(request: Request) {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
  try {
    if (!triggerCredentials().length) return reply({ error: "COLLECTION_DISABLED" }, 503);
    if (!validTrigger(request.headers.get("authorization")))
      return reply({ error: "UNAUTHORIZED" }, 401);
    if (writesPaused()) return reply({ state: "paused", code: "ARCHIVE_MAINTENANCE" });
    if (new URL(request.url).searchParams.get("mode") === "prepare-review-evidence") {
      const store = archiveStore(),
        policy = await readSharingPolicy(store);
      if (!policy) return reply({ error: "SHARED_ARCHIVE_REQUIRED" }, 503);
      return reply(await prepareReviewEvidence(store, policy.ownerId));
    }
    const complete = await baseArchiveStore().get<CollectionStatus>(collectionKey(dayKey()));
    if (
      complete &&
      ["done", "partial", "budget_reached"].includes(complete.state) &&
      complete.finishedAt
    )
      return reply({ state: complete.state, date: complete.date, cached: true });
    const store = archiveStore(),
      policy = await readSharingPolicy(store);
    if (!policy) return reply({ error: "SHARED_ARCHIVE_REQUIRED" }, 503);
    return reply(await observedTick(store, policy.ownerId));
  } catch (e) {
    const code = errorCode(e);
    console.error(JSON.stringify({ route: "collection-tick", code }));
    return reply({ error: "COLLECTION_FAILED", code }, 500);
  }
}
