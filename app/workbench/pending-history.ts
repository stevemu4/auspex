import type { HistoryEntry } from "./types";
export function historyQueue(storage: Storage, key: string) {
  const prefix = key + ":";
  function read(name: string) {
    const raw = storage.getItem(name);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const legacy = (): HistoryEntry[] | null => {
    const value = read(key);
    return Array.isArray(value) && value.every((v) => v && typeof v.id === "string") ? value : null;
  };
  function list(): HistoryEntry[] {
    const entries = new Map((legacy() ?? []).map((v) => [v.id, v]));
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (!name?.startsWith(prefix)) continue;
      const item = read(name);
      if (typeof item?.id === "string" && name === prefix + item.id) entries.set(item.id, item);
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
      const old = legacy();
      if (old?.some((e) => ids.has(e.id)))
        storage.setItem(key, JSON.stringify(old.filter((e) => !ids.has(e.id))));
    },
  };
}
