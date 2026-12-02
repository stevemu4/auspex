import type { ObjectStore } from "../archive/repository.ts";
import { collectionKey, OPS_ROOT, type CollectionStatus } from "./status.ts";
import { dayKey } from "../collection/config.ts";

/** Scheduled compensation reads two small Blob objects, never the database.
 * Missing/error states allow recovery; terminal runs cannot be restarted here. */
export async function scheduledCollectionState(blob: ObjectStore, now = Date.now()) {
  const date = dayKey(new Date(now));
  const [run, attempt] = await Promise.all([
    blob.get<CollectionStatus>(collectionKey(date)),
    blob.get<{ date: string; at: string; state: string; until?: string }>(
      OPS_ROOT + "attempt.json",
    ),
  ]);
  if (run && ["done", "partial", "budget_reached"].includes(run.state) && run.finishedAt)
    return { state: run.state, date };
  if (attempt?.date === date && (!run || Date.parse(attempt.at) >= Date.parse(run.at))) {
    if (["paused", "idle"].includes(attempt.state)) return { state: attempt.state, date };
    if (["waiting", "cooldown"].includes(attempt.state) && Date.parse(attempt.until || "") > now)
      return { state: "waiting", date, until: attempt.until };
  }
  return { state: "queued", date };
}
