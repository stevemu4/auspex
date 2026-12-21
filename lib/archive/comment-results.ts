import { createHash, randomUUID } from "node:crypto";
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
    // Claim once across workers. An expired timer cannot prove the provider did not bill.
    const intent = key.replace(/\.json$/, ".intent.json");
    const claim = { attemptId: randomUUID(), startedAt: new Date().toISOString() };
    try {
      await store.put(intent, claim, true);
    } catch (e) {
      const current = await store.get<typeof claim>(intent);
      if (!current) throw e;
      if (current.attemptId !== claim.attemptId) {
        const winner = await store.get<Label[]>(key);
        if (winner) return winner;
        throw Error("COMMENT_RESULT_PENDING");
      }
    }
    const labels = await classify();
    try {
      await store.put(key, labels, true);
    } catch (e) {
      const winner = await store.get<Label[]>(key);
      if (winner) return winner;
      // Retry persistence only, never the paid classification.
      try {
        await store.put(key, labels, true);
      } catch {
        const saved = await store.get<Label[]>(key);
        if (saved) return saved;
        throw e;
      }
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
