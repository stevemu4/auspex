import type { HistoryEntry } from "./types";
export function historyQueue(storage: Storage, key: string) {
  const prefix = key + ":";
  const legacy = (): HistoryEntry[] => {
    const value = JSON.parse(storage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  };
  function list(): HistoryEntry[] {
    const entries = new Map(legacy().map((v) => [v.id, v]));
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (!name?.startsWith(prefix)) continue;
      const item = JSON.parse(storage.getItem(name) || "null");
      if (item && name === prefix + item.id) entries.set(item.id, item);
    }
    return [...entries.values()];
  }
  return {
    list,
    put(entry: HistoryEntry) {
      storage.setItem(prefix + entry.id, JSON.stringify(entry));
    },
    acknowledge(ids: Set<string>) {
      // Remove only receipts from this request. A concurrent tab has separate keys.
      for (const id of ids) storage.removeItem(prefix + id);
      if (storage.getItem(key))
        storage.setItem(key, JSON.stringify(legacy().filter((e) => !ids.has(e.id))));
    },
  };
}
