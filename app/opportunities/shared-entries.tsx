"use client";
import { createContext, useContext, useState, type ReactNode } from "react";
import type { Entry, Group, Fields } from "../../lib/opportunities/entries";
export type EntryGroups = Partial<Record<Group, Entry[]>>;
type Context = {
  data: EntryGroups;
  save: (group: Group, id: string, fields: Fields) => Promise<void>;
};
const Shared = createContext<Context | null>(null);
export function SharedEntries({
  initial,
  children,
}: {
  initial: EntryGroups;
  children: ReactNode;
}) {
  const [data, setData] = useState(initial);
  async function save(group: Group, id: string, fields: Fields) {
    if (!data[group]) throw Error("团队记录尚未载入，请刷新后重试。");
    const expectedVersion = data[group]?.find((e) => e.id === id)?.version ?? 0;
    const res = await fetch("/api/opportunities/" + group, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, expectedVersion, fields }),
    });
    const result = await res.json();
    if (!res.ok)
      throw Error(
        res.status === 409
          ? "另一位编辑已更新此条记录。请保留当前输入，刷新后核对。"
          : result.error || "记录保存失败，请重试。",
      );
    const row = result.entry as Entry;
    setData((prev) => ({
      ...prev,
      [group]: [...(prev[group] ?? []).filter((r) => r.id !== id), row],
    }));
  }
  return <Shared.Provider value={{ data, save }}>{children}</Shared.Provider>;
}
export function useSharedEntries(group: Group) {
  const ctx = useContext(Shared);
  if (!ctx) throw Error("SharedEntries provider is required");
  return {
    rows: ctx.data[group] ?? [],
    save: (id: string, fields: Fields) => ctx.save(group, id, fields),
  };
}
