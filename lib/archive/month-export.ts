import type { CaseRecord, CaseSummary, Evidence } from "./domain.ts";
import { activityContent } from "./activity-view.ts";
import {
  campaignEvents,
  campaignInMonth,
  campaignSearch,
  eventInMonth,
  eventStatus,
} from "./campaign-view.ts";

export interface MonthExportScope {
  month: string;
  brand?: string;
  query?: string;
  category?: string;
  showReports: boolean;
  label: string;
}
export function selectMonthCases<T extends CaseSummary>(cases: T[], scope: MonthExportScope): T[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(scope.month)) throw Error("请选择有效月份");
  const key = (c: CaseSummary) =>
    campaignEvents(c)
      .filter((e) => (scope.showReports || e.kind !== "报道") && eventInMonth(e, scope.month))
      .map((e) => e.date || `${e.month}-99`)
      .sort()[0] || "";
  return cases
    .filter(
      (c) =>
        (!scope.brand || c.brandId === scope.brand) &&
        (!scope.category || (c.campaign?.category || c.type) === scope.category) &&
        campaignSearch(c, scope.query || "") &&
        campaignInMonth(c, scope.month, scope.showReports),
    )
    .sort(
      (a, b) =>
        key(a).localeCompare(key(b)) ||
        a.brandName.localeCompare(b.brandName, "zh") ||
        a.title.localeCompare(b.title, "zh"),
    );
}
export function exportImageSlots(images: Evidence[]) {
  return {
    visual: images
      .filter((e) => !e.imageGroup || ["主视觉", "产品", "活动机制"].includes(e.imageGroup))
      .sort((a, b) => (a.imageGroup === "主视觉" ? -1 : 0) - (b.imageGroup === "主视觉" ? -1 : 0))
      .slice(0, 2),
    materials: images
      .filter((e) => e.imageGroup === "包材" || e.imageGroup === "周边")
      .sort((a, b) => (a.imageGroup === "包材" ? -1 : 0) - (b.imageGroup === "包材" ? -1 : 0))
      .slice(0, 2),
  };
}
export function exportActivity(record: CaseRecord, scope: MonthExportScope) {
  const c = activityContent(record),
    events = campaignEvents(record).filter((e) => scope.showReports || e.kind !== "报道");
  const dates = events
    .filter((e) => eventInMonth(e, scope.month))
    .map(
      (e) =>
        `${e.date || `${e.month}（具体日期待核）`}${e.end && e.end !== e.date ? ` 至 ${e.end}` : ""}\n${e.kind} · ${e.label}（${eventStatus[e.status]}）`,
    )
    .join("\n\n");
  const sources = [
    ...new Set(record.evidence.flatMap((e) => (/^https?:\/\//i.test(e.url || "") ? [e.url!] : []))),
  ];
  return { record, c, events, dates, sources, slots: exportImageSlots(c.images) };
}

export const MAX_EXPORT_CASES = 150,
  MAX_EXPORT_IMAGES = 400;
export function validateExportSize(records: CaseRecord[]) {
  if (!records.length) throw Error("当前月份和筛选条件下没有可导出的活动");
  if (
    records.length > MAX_EXPORT_CASES ||
    records.reduce((n, r) => n + activityContent(r).images.length, 0) > MAX_EXPORT_IMAGES
  )
    throw Error("本次活动或图片较多，请选择一个品牌后分批导出");
}
