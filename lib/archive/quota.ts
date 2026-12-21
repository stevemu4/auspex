import type { ObjectStore } from "./repository.ts";
export async function reserveQuota(
  store: ObjectStore,
  root: string,
  requestId: string,
  limit: number,
) {
  if (store.quotaSlot) return { allowed: await store.quotaSlot(root, requestId, limit), requestId };
  const rows = await store.list(root + "/slots/");
  const occupied = new Set(rows);
  if (store.getMany) {
    const reservations = await store.getMany<{ requestId: string }>(rows);
    if (reservations.some((r) => r?.requestId === requestId)) return { allowed: true, requestId };
  } else
    for (const key of rows) {
      if ((await store.get<{ requestId: string }>(key))?.requestId === requestId)
        return { allowed: true, requestId };
    }
  const refunds = (await store.list(root + "/refunds/")).length;
  for (let i = 0; i < limit + refunds; i++) {
    const key = `${root}/slots/${String(i).padStart(5, "0")}.json`;
    if (occupied.has(key)) continue;
    try {
      await store.put(key, { requestId }, true);
      return { allowed: true, requestId };
    } catch (e) {
      const back = await store.get<{ requestId: string }>(key);
      if (back?.requestId === requestId) return { allowed: true, requestId };
      if (!back) throw e;
    }
  }
  return { allowed: false, requestId };
}
export async function refundQuota(store: ObjectStore, root: string, requestId: string) {
  if (store.quotaSlot) {
    await store.quotaSlot(root, requestId, 0, true);
    return;
  }
  const slots = await store.list(root + "/slots/");
  let found = false;
  for (const key of slots) {
    if ((await store.get<{ requestId: string }>(key))?.requestId === requestId) found = true;
  }
  if (!found) return;
  const key = `${root}/refunds/${requestId}.json`;
  try {
    await store.put(key, { requestId }, true);
  } catch (e) {
    if (!(await store.get(key))) throw e;
  }
}
