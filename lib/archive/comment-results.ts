import { createHash } from "node:crypto";
import type { ObjectStore } from "./repository.ts";
type Label = { category: string; sentiment: string };
const pending = new Map<string, Promise<Label[]>>();
/** Call after owner/account authorization. Persist only validated labels, never raw comments. */
export async function commentResults(
  store: ObjectStore,
  owner: string,
  account: string,
  model: string,
  cleaned: string[],
  classify: () => Promise<Label[]>,
) {
  const hash = createHash("sha256")
    .update(JSON.stringify([owner, account, model, cleaned]))
    .digest("hex");
  const key = "collection-v1/_control/comment-results-v1/" + hash + ".json";
  const existing = await store.get<Label[]>(key);
  if (existing) return existing;
  const active = pending.get(key);
  if (active) return active;
  const run = async () => {
    const ready = await store.get<Label[]>(key);
    if (ready) return ready;
    const labels = await classify();
    try {
      await store.put(key, labels, true);
    } catch (e) {
      const winner = await store.get<Label[]>(key);
      if (winner) return winner;
      throw e;
    }
    return labels;
  };
  const task = run();
  pending.set(key, task);
  try {
    return await task;
  } finally {
    pending.delete(key);
  }
}
