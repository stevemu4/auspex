import { toolResultKind } from "./model-pricing.ts";
import {
  recordProviderCall,
  providerEventKey,
  type ProviderCall,
  type ProviderLedgerStore,
} from "./provider-metering.ts";

export interface CacheReader {
  list(prefix: string): Promise<string[]>;
  get(key: string): Promise<unknown>;
}
/** Input is immutable cache v1 only. No prompts/responses leave this function. */
export async function backfillProviderCalls(
  source: CacheReader,
  target: ProviderLedgerStore,
  apply = false,
) {
  const keys = (await source.list("collection-v1/"))
    .filter((k) => /^collection-v1\/[^/]+\/api\/[^/]+\/0000000001\.json$/.test(k))
    .sort();
  const stats = {
    scanned: 0,
    eligible: 0,
    created: 0,
    existing: 0,
    invalid: 0,
    pricedCalls: 0,
    unpricedCalls: 0,
    maxNanoCny: 0,
    unpricedNanoCny: 0,
    byDay: {} as Record<string, { calls: number; maxNanoCny: number; unpricedNanoCny: number }>,
  };
  for (const key of keys) {
    stats.scanned++;
    const row = (await source.get(key)) as {
      at?: string;
      endpoint?: string;
      model?: string;
      usage?: unknown;
      requestKey?: string;
      response?: {
        usage?: unknown;
        choices?: { finish_reason?: string }[];
        [key: string]: unknown;
      };
    } | null;
    const startedAt = Date.parse(row?.at || "");
    if (
      !row ||
      !Number.isFinite(startedAt) ||
      !row.endpoint ||
      !/^\/[a-zA-Z0-9/_-]{1,100}$/.test(row.endpoint)
    ) {
      stats.invalid++;
      continue;
    }
    const cache = key.split("/").slice(2, 4).join("/");
    const call: ProviderCall = {
      provider: "deepseek",
      endpoint: row.endpoint,
      model: row.model || "unknown",
      usage: row.usage ?? row.response?.usage ?? null,
      startedAt,
      // Historical cache keys are owner-scoped. New caches preserve the exact live ID.
      requestKey: row.requestKey || `collection:${key.split("/")[1]}:${cache}`,
      outcome: "ok",
      toolResult: toolResultKind(row.endpoint, row.response || {}),
      finishReason: row.response?.choices?.[0]?.finish_reason,
    };
    const eventKey = await providerEventKey(call);
    const old = await target.get(eventKey, { type: "json", consistency: "strong" });
    let event;
    if (old) {
      stats.existing++;
      event = old as Awaited<ReturnType<typeof recordProviderCall>>["event"];
    } else if (apply) {
      const result = await recordProviderCall(call, target);
      stats.created += Number(result.created);
      stats.existing += Number(!result.created);
      event = result.event;
    } else {
      // Use an isolated sink to compute the exact immutable event without writes.
      const sink: ProviderLedgerStore = {
        get: async () => null,
        list: async () => ({ blobs: [] }),
        setJSON: async () => {},
      };
      event = (await recordProviderCall(call, sink)).event;
    }
    stats.eligible++;
    const cost = event.deepseek?.cost;
    stats.pricedCalls += Number(!!cost);
    stats.unpricedCalls += Number(!cost);
    stats.maxNanoCny += cost?.maxNanoCny || 0;
    stats.unpricedNanoCny += event.deepseek?.unpricedNanoCny || 0;
    const day = eventKey.split("/")[1];
    stats.byDay[day] ??= { calls: 0, maxNanoCny: 0, unpricedNanoCny: 0 };
    stats.byDay[day].calls++;
    stats.byDay[day].maxNanoCny += cost?.maxNanoCny || 0;
    stats.byDay[day].unpricedNanoCny += event.deepseek?.unpricedNanoCny || 0;
  }
  return stats;
}
