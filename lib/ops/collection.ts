import { baseArchiveStore } from "../archive/store.ts";
import type { ObjectStore } from "../archive/repository.ts";
import { tick, errorCode } from "../collection/engine.ts";
import { dayKey } from "../collection/config.ts";
import { collectionKey, runSummary, OPS_ROOT } from "./status.ts";
import { readBalance, balanceBlock } from "./balance.ts";
export async function invalidateCollectionStatus() {
  await baseArchiveStore().put(collectionKey(dayKey()), {
    date: dayKey(),
    state: "queued",
    at: new Date().toISOString(),
  });
}
export async function observedTick(store: ObjectStore, owner: string) {
  const blob = baseArchiveStore();
  try {
    const block = balanceBlock(
      await readBalance(blob).catch(() => ({
        at: new Date().toISOString(),
        state: "unavailable" as const,
      })),
    );
    if (block && process.env.AUSPEX_SPEND_GATE_ENABLED !== "true") {
      const result = { state: "paused" as const, code: block };
      await blob.put(OPS_ROOT + "attempt.json", {
        date: dayKey(),
        at: new Date().toISOString(),
        ...result,
      });
      return result;
    }
    const result = await tick(store, owner, undefined, async (run) => {
      await blob
        .put(collectionKey(run.date), { ...runSummary(run), at: new Date().toISOString() })
        .catch(() => {});
    });
    await blob
      .put(OPS_ROOT + "attempt.json", {
        date: dayKey(),
        at: new Date().toISOString(),
        state: result.state,
        ...("until" in result ? { until: result.until } : {}),
      })
      .catch(() => {});
    return result;
  } catch (e) {
    await blob
      .put(OPS_ROOT + "attempt.json", {
        date: dayKey(),
        at: new Date().toISOString(),
        state: "error",
        code: errorCode(e),
      })
      .catch(() => {});
    throw e;
  }
}
