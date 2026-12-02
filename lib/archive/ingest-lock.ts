import type { ObjectStore } from "./repository.ts";

/** Claims live in the archive's PostgreSQL namespace. Twenty minutes exceeds a
 * server invocation's hard lifetime; releases never overwrite a later claim. */
export async function withIngestLock<T>(
  store: ObjectStore,
  root: string,
  id: string,
  work: () => Promise<T>,
  now = Date.now(),
) {
  const prefix = root + `ingest-locks/${id}/`;
  const keys = (await store.list(prefix)).filter((k) => /\/\d{10}\.json$/.test(k)).sort();
  const last = keys.at(-1);
  if (last) {
    const claim = await store.get<{ until: number }>(last);
    if (!claim) throw Error("INGEST_BUSY");
    if (claim.until > now && !(await store.get(last + ".released"))) throw Error("INGEST_BUSY");
  }
  const version = last ? Number(last.slice(prefix.length, -5)) + 1 : 1;
  const key = prefix + String(version).padStart(10, "0") + ".json";
  try {
    await store.put(key, { until: now + 1_200_000 }, true);
  } catch (error) {
    if (await store.get(key)) throw Error("INGEST_BUSY");
    throw error;
  }
  try {
    return await work();
  } finally {
    await store.put(key + ".released", { at: Date.now() }, true).catch(() => {});
  }
}
