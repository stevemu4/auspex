import type { Summary } from "./review-status.ts";
import { reviewGroup } from "./review-status.ts";
export const views = [
  "automatic",
  "waiting",
  "conflict",
  "imported",
  "industry",
  "all",
  "sources",
] as const;
export function pageItems<T extends Summary>(
  items: T[],
  view = "automatic",
  requested = 1,
  pageSize = 50,
) {
  if (
    !views.includes(view as (typeof views)[number]) ||
    !Number.isSafeInteger(requested) ||
    requested < 1
  )
    throw Error("INVALID_FIELDS");
  const rows = items
    .filter(
      (i) =>
        i.imageState !== "delegated" &&
        (view === "all" || view === "sources" || reviewGroup(i) === view),
    )
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt) || a.id.localeCompare(b.id));
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)),
    page = Math.min(requested, pages);
  return {
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    pagination: { page, pageSize, pages, total: rows.length, view },
  };
}
export function executionLabel(
  run: { status: string } | undefined,
  lease: { purpose?: string; until?: number } | null,
  enabled: boolean,
  now = Date.now(),
) {
  if (!run) return "尚无任务";
  if (["queued", "running"].includes(run.status)) {
    const active = lease?.purpose === "collection" && Number(lease.until) > now;
    if (!enabled) return active ? "当前步骤结束后暂停" : "已暂停";
    return active ? "正在执行" : "等待续跑";
  }
  return (
    (
      {
        done: "本轮完成",
        partial: "本轮结束（有异常）",
        paused: "已暂停",
        budget_reached: "今日金额上限已到",
      } as Record<string, string>
    )[run.status] || "等待续跑"
  );
}
