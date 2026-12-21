import type { CaseSummary, CampaignEvent } from "./domain.ts";
import { exactDate, calendarMonth, inCalendarMonth } from "./calendar-view.ts";

export const eventStatus = {
  recorded: "来源记载",
  planned: "仅预告",
  unverified: "待复核",
} as const;
export function campaignEvents(c: CaseSummary): CampaignEvent[] {
  if (c.campaign) return c.campaign.events;
  return [
    {
      id: "legacy",
      label: "原记录，待整理",
      kind: "传播",
      date: exactDate(c.start) ? c.start : undefined,
      end: exactDate(c.start) && exactDate(c.end) && c.end >= c.start ? c.end : undefined,
      month: calendarMonth(c) || undefined,
      status: "unverified",
      note: "尚未区分日期性质，不能据此认定首售。",
      evidenceIds: [],
    },
  ];
}
export function eventInMonth(e: CampaignEvent, month: string) {
  if (!exactDate(e.date)) return e.month === month;
  const end = exactDate(e.end) && e.end >= e.date ? e.end : e.date;
  return e.date.slice(0, 7) <= month && end.slice(0, 7) >= month;
}
export function eventOnDay(e: CampaignEvent, day: string) {
  if (!exactDate(e.date)) return false;
  return e.date <= day && (exactDate(e.end) && e.end >= e.date ? e.end : e.date) >= day;
}
export function campaignInMonth(c: CaseSummary, month: string, showReports = true) {
  return c.campaign
    ? campaignEvents(c).some((e) => (showReports || e.kind !== "报道") && eventInMonth(e, month))
    : inCalendarMonth(c, month);
}
export function campaignSearch(c: CaseSummary, query: string) {
  const text = [
    c.brandName,
    c.title,
    c.campaign?.category,
    ...(c.campaign?.tags || []),
    c.campaign?.context,
    c.campaign?.searchText,
    ...campaignEvents(c).map((e) => `${e.label} ${e.note}`),
  ]
    .join(" ")
    .toLowerCase();
  return text.includes(query.trim().toLowerCase());
}
export function eventDate(e: CampaignEvent) {
  if (exactDate(e.date))
    return (
      e.date.slice(5).replace("-", ".") +
      (exactDate(e.end) && e.end !== e.date ? ` — ${e.end.slice(5).replace("-", ".")}` : "")
    );
  return e.month ? `${Number(e.month.slice(5))} 月 · 日待核` : "日期待核";
}
export function campaignMonth(c: CaseSummary) {
  return (
    campaignEvents(c)
      .map((e) => e.date?.slice(0, 7) || e.month || "")
      .filter(Boolean)
      .sort()
      .at(-1) || calendarMonth(c)
  );
}
/** Display name without long legal suffixes (e.g. LINLEE手打柠檬茶 → 林里 stays short in bars). */
export function brandShort(name: string) {
  return name.replace("LINLEE手打柠檬茶", "").trim() || name;
}
/** "品牌｜主题｜副题" → ["主题","副题"]; leading brand and "×" are removed from the first part. */
export function campaignTitleParts(c: CaseSummary): [string, string] {
  const parts = c.title
    .split(/[｜|]/)
    .map((p) => p.trim())
    .filter(Boolean);
  const brand = c.brandName.trim();
  if (parts.length && parts[0].startsWith(brand)) {
    const rest = parts[0]
      .slice(brand.length)
      .replace(/^[\s×x·:：-]+/, "")
      .trim();
    if (rest) parts[0] = rest;
    else parts.shift();
  }
  return [parts[0] || c.title, parts.slice(1).join(" · ")];
}
