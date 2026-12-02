import { brandFor, mentionsBrand } from "../collection/config.ts";
import { modelJson } from "../collection/model-json.ts";
import { activityContent } from "./activity-view.ts";
import { exactDate } from "./calendar-view.ts";
import { brandShort, campaignEvents, eventStatus } from "./campaign-view.ts";
import type { CaseRecord, CaseSummary, CampaignEvent } from "./domain.ts";

export type InsightRange = "week" | "recent" | "previous" | "month";
type DateRange = { start: string; end: string };
/** `statuses` and `excerpt` come from the case file itself, never from the model. */
export type InsightSource = {
  id: string;
  brand: string;
  title: string;
  statuses?: string[];
  excerpt?: boolean;
};
/** 动向 = one case; 归纳 = a pattern across separate cases; 可借鉴 = a suggestion. */
export type InsightItem = {
  kind: "动向" | "归纳" | "可借鉴";
  text: string;
  sources: InsightSource[];
};
export type InsightStatusCount = { label: string; count: number };
export type CalendarInsight = {
  range: DateRange;
  total: number;
  brands: number;
  monthOnlyOutside: number;
  referenced: number;
  detailed: number;
  summary: string;
  items: InsightItem[];
  /** Items removed because the text named a brand whose case was not cited. */
  dropped: number;
  /** The model's overview described evidence status differently from the cited cases. */
  statusConflict: boolean;
  citedStatus: InsightStatusCount[];
  preview: boolean;
};

export const MAX_QUESTION = 400;
export const MAX_CONTEXT_CASES = 64;
export const MAX_DETAIL_CASES = 12;
export const MAX_ANSWER_ITEMS = 16;

function offset(date: string, days: number) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function insightDateRange(period: InsightRange, month: string, today: string): DateRange {
  if (period === "week") return { start: offset(today, -6), end: today };
  if (period === "recent") return { start: offset(today, -29), end: today };
  if (period === "previous") {
    const end = offset(today.slice(0, 7) + "-01", -1);
    return { start: end.slice(0, 7) + "-01", end };
  }
  const start = month + "-01";
  if (!exactDate(start) || !/^[12]\d{3}-\d{2}$/.test(month)) throw new Error("INVALID_FIELDS");
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { start, end: offset(next.toISOString().slice(0, 10), -1) };
}

function matchEvent(event: CampaignEvent, range: DateRange) {
  if (event.kind === "报道") return "outside";
  if (exactDate(event.date)) {
    const end = exactDate(event.end) && event.end >= event.date ? event.end : event.date;
    return event.date <= range.end && end >= range.start ? "inside" : "outside";
  }
  const first = event.month + "-01";
  if (!exactDate(first) || !/^[12]/.test(first)) return "outside";
  const { end } = insightDateRange("month", event.month!, range.end);
  if (first >= range.start && end <= range.end) return "inside";
  return first <= range.end && end >= range.start ? "partial" : "outside";
}

export function insightCoverage(cases: CaseSummary[], range: DateRange, brand: string) {
  let monthOnlyOutside = 0;
  const matches = cases.flatMap((item) => {
    if (brand && item.brandId !== brand) return [];
    const events = campaignEvents(item);
    const inRange = events.filter((event) => matchEvent(event, range) === "inside");
    if (inRange.length) return [{ item, events: inRange }];
    if (events.some((event) => matchEvent(event, range) === "partial")) monthOnlyOutside++;
    return [];
  });
  return { matches, monthOnlyOutside };
}

type Match = ReturnType<typeof insightCoverage>["matches"][number];

export function prioritizeInsights(matches: Match[], question: string) {
  const groups = new Map<string, Match[]>();
  for (const match of matches) {
    const brand = match.item.brandName;
    const group = groups.get(brand) || [];
    group.push(match);
    groups.set(brand, group);
  }
  const query = question.toLowerCase();
  const rows = [...groups.values()].flatMap((group) =>
    group
      .map((match) => ({
        match,
        date:
          match.events
            .map((e) => e.date || e.month || "")
            .sort()
            .at(-1) || "",
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(({ match, date }, rank) => ({
        match,
        date,
        rank,
        named: query.includes(brandShort(match.item.brandName).toLowerCase()),
      })),
  );
  return rows
    .sort(
      (a, b) =>
        Number(b.named) - Number(a.named) || a.rank - b.rank || b.date.localeCompare(a.date),
    )
    .map(({ match }) => match);
}

const clip = (value: string | undefined, length: number) =>
  value?.trim().slice(0, length) || undefined;

export function insightContext({ item, events }: Match, reference: string, record?: CaseRecord) {
  const ids = new Set(events.flatMap((event) => event.evidenceIds));
  const fields = record ? activityContent(record) : undefined;
  const detail = fields
    ? [
        fields.product,
        fields.mechanic,
        fields.scope,
        fields.channels,
        fields.packaging,
        fields.unknown,
      ]
        .filter((field) => field.text)
        .map((field) => {
          for (const id of field.evidenceIds) ids.add(id);
          return { label: field.label, text: clip(field.text, 200), confirmed: field.confirmed };
        })
    : [];
  const evidence = record?.evidence.filter((entry) => ids.has(entry.id)) || [];
  return {
    reference,
    brand: item.brandName,
    title: clip(item.title, 150),
    type: clip(item.campaign?.category || item.type, 45),
    mechanic: clip(item.mechanic, 140),
    threshold: clip(item.threshold, 100),
    merch: (item.merch ?? []).slice(0, 4).map((value) => clip(value, 35)),
    platforms: (item.platforms ?? []).slice(0, 5).map((value) => clip(value, 30)),
    context: clip(item.campaign?.context, 160),
    events: events.slice(0, 12).map((event) => ({
      label: clip(event.label, 65),
      kind: event.kind,
      date: event.date,
      end: event.end,
      month: event.month,
      dateBasis: event.basis,
      status: eventStatus[event.status],
      note: clip(event.note, 90),
    })),
    remainingEvents: Math.max(0, events.length - 12),
    gaps: item.campaign?.gaps?.slice(0, 3).map((gap) => clip(gap, 80)),
    coverageThrough: item.campaign?.coverageThrough,
    detail,
    evidence: evidence.slice(0, 3).map((entry) => ({
      source: clip(entry.sourceLabel || entry.source, 60),
      excerpt: clip(entry.verbatim?.join(" ") || entry.text, 280),
    })),
  };
}

const STATUS_ORDER = ["recorded", "planned", "unverified"] as const;
/** Evidence status of the in-range events, read from the case file. */
export function matchStatuses(events: CampaignEvent[]) {
  return STATUS_ORDER.filter((status) => events.some((event) => event.status === status)).map(
    (status) => eventStatus[status],
  );
}
export function insightSource({ item, events }: Match, excerpt = false): InsightSource {
  return {
    id: item.id,
    brand: item.brandName,
    title: item.title,
    statuses: matchStatuses(events),
    excerpt,
  };
}
/** Counts each cited case once, by the status label shown beside it. */
export function citedStatusTally(items: InsightItem[]): InsightStatusCount[] {
  const cited = new Map(items.flatMap((item) => item.sources).map((source) => [source.id, source]));
  const counts = new Map<string, number>();
  for (const source of cited.values()) {
    const label = source.statuses?.length ? source.statuses.join(" + ") : "待复核";
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ label, count }));
}

export function indexedBrandOverview(matches: Match[]) {
  const brands = new Set<string>();
  const items: InsightItem[] = [];
  for (const { item, events } of prioritizeInsights(matches, "")) {
    if (brands.has(item.brandId)) continue;
    brands.add(item.brandId);
    const event = events.at(-1)!;
    const date =
      event.end && event.end !== event.date
        ? `${event.date} 至 ${event.end}`
        : event.date || event.month;
    const status = eventStatus[event.status] || "待复核";
    items.push({
      kind: "动向",
      text: `${item.brandName} · ${date} ${event.label}（${status}）。${event.note || ""}`,
      sources: [insightSource({ item, events })],
    });
  }
  return {
    summary: "模型回答未能通过校验。以下按案卷列出各品牌的一项活动记录。",
    items,
    dropped: 0,
    statusConflict: false,
    citedStatus: citedStatusTally(items),
  };
}

export const HOME_BRAND_ID = "linlee";
function namesBrand(text: string, brand: string) {
  const short = brandShort(brand);
  const known = brandFor(short) || brandFor(brand);
  if (known) return mentionsBrand(text, known.id);
  return short.length > 1 && text.toLowerCase().includes(short.toLowerCase());
}
const isHomeBrand = (brand: string) =>
  (brandFor(brandShort(brand)) || brandFor(brand))?.id === HOME_BRAND_ID ||
  mentionsBrand(brand, HOME_BRAND_ID);
/** Brands from this request's cases that the text names without citing one of their cases. */
export function uncitedBrands(item: InsightItem, supplied: Iterable<InsightSource>) {
  const cited = new Set(item.sources.map((source) => source.brand));
  const missing = new Set<string>();
  for (const { brand } of supplied) {
    if (cited.has(brand) || missing.has(brand)) continue;
    // A suggestion may address the home brand without citing one of its own cases.
    if (item.kind === "可借鉴" && isHomeBrand(brand)) continue;
    if (namesBrand(item.text, brand)) missing.add(brand);
  }
  return [...missing];
}
const BLANKET_STATUS = /(?:均|都|全部|全都|皆)[^。；;\n]{0,8}(来源记载|已执行|已落地|已上线)/;

// A comparison can cite multiple cases, but its citations alone cannot establish simultaneity.
const JOINED_CAMPAIGNS = /同期|同步|同一场|同一活动|同场|期间.{0,12}(?:同时|推出|上线|联动)/;

export function statusSummary(counts: InsightStatusCount[]) {
  return `引用案卷状态：${counts.map(({ label, count }) => `${label} ${count} 份`).join("，")}。`;
}

/** A retry can fall back to individual case titles and statuses supplied by the archive. */
export function parseInsightAnswer(
  raw: string,
  sources: ReadonlyMap<string, InsightSource>,
  options: { lenient?: boolean } = {},
) {
  const value = modelJson(raw) as { summary?: unknown; items?: unknown } | null;
  if (!value || !Array.isArray(value.items) || value.items.length > MAX_ANSWER_ITEMS)
    throw new Error("MODEL_SCHEMA", { cause: "items" });
  const summary = typeof value.summary === "string" ? value.summary.trim() : "";
  const items: InsightItem[] = value.items.map((entry) => {
    if (
      !entry ||
      (entry.kind !== "动向" && entry.kind !== "归纳" && entry.kind !== "可借鉴") ||
      typeof entry.text !== "string" ||
      !entry.text.trim()
    )
      throw new Error("MODEL_SCHEMA", { cause: "item" });
    const refs =
      typeof entry.refs === "string" ? entry.refs.trim().split(/[,，、;；\s]+/) : entry.refs;
    if (!Array.isArray(refs) || refs.length < 1 || refs.length > 5)
      throw new Error("MODEL_SCHEMA", { cause: "citation" });
    const citations = refs.map((value) => {
      const code =
        typeof value === "string" &&
        value
          .trim()
          .match(/^\[?(A\d{1,2})\]?$/i)?.[1]
          .toUpperCase();
      const source = code && sources.get("A" + code.slice(1).padStart(2, "0"));
      if (!source) throw new Error("MODEL_SCHEMA", { cause: "citation" });
      return source;
    });
    return {
      kind: entry.kind,
      text: entry.text.trim(),
      sources: [...new Map(citations.map((source) => [source.id, source])).values()],
    };
  });
  let dropped = 0;
  const kept: InsightItem[] = [];
  const splitCases = new Set<string>();
  for (const item of items) {
    // One 动向 describes one case. Several cases in one item is how two separate
    // collaborations were once merged into a single paragraph.
    if (
      item.sources.length > 1 &&
      (item.kind === "动向" || (item.kind === "归纳" && JOINED_CAMPAIGNS.test(item.text)))
    ) {
      if (!options.lenient) throw new Error("MODEL_SCHEMA", { cause: "grouping" });
      for (const source of item.sources) {
        if (splitCases.has(source.id)) continue;
        splitCases.add(source.id);
        kept.push({
          kind: "动向",
          text: `${source.brand} · ${source.title}（${source.statuses?.join("、") || "待复核"}）。`,
          sources: [source],
        });
      }
      continue;
    }
    if (item.kind === "归纳" && item.sources.length === 1) item.kind = "动向";
    if (uncitedBrands(item, sources.values()).length) {
      if (!options.lenient) throw new Error("MODEL_SCHEMA", { cause: "brand" });
      dropped++;
      continue;
    }
    kept.push(item);
  }
  if (!kept.length && (dropped || !summary)) throw new Error("MODEL_SCHEMA", { cause: "empty" });
  const displayed = kept.slice(0, MAX_ANSWER_ITEMS);
  const citedStatus = citedStatusTally(displayed);
  const statusConflict =
    BLANKET_STATUS.test(summary) && citedStatus.some(({ label }) => label !== eventStatus.recorded);
  if (statusConflict && !options.lenient) throw new Error("MODEL_SCHEMA", { cause: "status" });
  // The overview can repeat a discarded claim. Rebuild it from the same citations the UI exports.
  const useArchiveSummary =
    statusConflict ||
    splitCases.size > 0 ||
    dropped > 0 ||
    (citedStatus.reduce((sum, entry) => sum + entry.count, 0) > 1 &&
      JOINED_CAMPAIGNS.test(summary));
  return {
    summary: useArchiveSummary ? statusSummary(citedStatus) : summary,
    items: displayed,
    dropped,
    statusConflict,
    citedStatus,
  };
}

/** Plain Markdown for pasting into 飞书 or a monthly review. Status labels come from the case files. */
export function insightMarkdown(
  input: { question: string; scope: string; result: CalendarInsight },
  origin: string,
) {
  const { question, scope, result } = input;
  const status = (source: InsightSource) =>
    [
      ...(source.statuses?.length ? source.statuses : ["待复核"]),
      ...(source.excerpt ? [] : ["仅摘要"]),
    ].join("、");
  const lines = [
    `# 竞品盘点｜${scope}｜${result.range.start} 至 ${result.range.end}`,
    "",
    `问题：${question}`,
    `范围：AUSPEX 已收录 ${result.total} 场 / ${result.brands} 个品牌，不代表市场全量。`,
  ];
  if (result.citedStatus.length && result.summary !== statusSummary(result.citedStatus))
    lines.push(statusSummary(result.citedStatus));
  if (result.monthOnlyOutside)
    lines.push(`另有 ${result.monthOnlyOutside} 场仅知月份，无法确认是否落在这段时间内。`);
  if (result.summary) lines.push("", result.summary);
  for (const kind of ["动向", "归纳", "可借鉴"] as const) {
    const items = result.items.filter((item) => item.kind === kind);
    if (!items.length) continue;
    lines.push("", `## ${kind}`);
    for (const item of items) {
      lines.push(`- ${item.text}`);
      for (const source of item.sources)
        lines.push(
          `  - ${source.brand} · ${source.title}（${status(source)}）${origin}/c/${encodeURIComponent(source.id)}`,
        );
    }
  }
  lines.push("", "注：AI 基于已收录案卷整理，判断请回看原案卷；未知的销量、预算、ROI 不作为事实。");
  return lines.join("\n");
}
