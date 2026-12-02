import type { ProviderLedgerStore } from "../../shared/provider-metering.ts";
export type SessionStore = ProviderLedgerStore & { delete(key: string): Promise<unknown> };
/** Walk a bounded slice each day, preserving every valid session. No raw tokens
 * are read or logged; session objects contain only their hashes. */
export async function pruneExpiredSessions(store: SessionStore, now = Date.now(), limit = 100) {
  const marker = "operations-v1/session-prune.json";
  const saved = (await store.get(marker, { type: "json", consistency: "strong" })) as {
    after?: string;
  } | null;
  const keys = (await store.list({ prefix: "sessions/", consistency: "strong" })).blobs
    .map((row) => row.key)
    .sort();
  const after = keys.filter((key) => key > (saved?.after || ""));
  const batch = (after.length ? after : keys).slice(0, limit);
  let removed = 0;
  for (let offset = 0; offset < batch.length; offset += 10) {
    await Promise.all(
      batch.slice(offset, offset + 10).map(async (key) => {
        const value = (await store.get(key, { type: "json", consistency: "strong" })) as {
          expiresAt?: string;
        } | null;
        if (
          value &&
          Number.isFinite(Date.parse(value.expiresAt || "")) &&
          Date.parse(value.expiresAt!) <= now
        ) {
          await store.delete(key);
          removed++;
        }
      }),
    );
  }
  await store.setJSON(marker, {
    after: batch.at(-1) || "",
    at: new Date(now).toISOString(),
    checked: batch.length,
    removed,
  });
  return { checked: batch.length, removed };
}
