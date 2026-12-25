import { campaignEvents } from "../archive/campaign-view.ts";
import type { CaseSummary } from "../archive/domain.ts";
import type { Entry } from "../opportunities/entries.ts";
import { validDay } from "../opportunities/events-model.ts";
import { median, groupBy, plusDays } from "./types.ts";
export type CaseSignal = {
  id: string;
  brand: string;
  brandId: string;
  title: string;
  ip: string;
  date: string;
  theme: string;
  city: string;
  kind?: string;
};
const nodes = [
  "春节",
  "元宵",
  "清明",
  "端午",
  "七夕",
  "中秋",
  "国庆",
  "双十一",
  "圣诞",
  "跨年",
  "元旦",
  "情人节",
  "儿童节",
  "草莓",
  "杨梅",
  "桑葚",
  "黄皮",
  "荔枝",
  "桂花",
  "栀子",
  "柚子",
  "柿子",
  "青提",
  "桃",
  "橙",
  "椰子",
  "杨枝甘露",
];
export function caseSignals(rows: CaseSummary[], calendar = false): CaseSignal[] {
  return rows.flatMap((c) => {
    if (/LINLEE|林里/i.test(c.brandName)) return [];
    const launches = campaignEvents(c)
      .filter(
        (e) =>
          e.status === "recorded" &&
          (e.kind === "上新" ||
            (calendar && ["官宣", "权益", "第二波", "线下"].includes(e.kind))) &&
          validDay(e.date || ""),
      )
      .sort((a, b) => a.date!.localeCompare(b.date!));
    if (!launches.length) return [];
    const chosen = launches.find((e) => e.kind === "上新") || launches[0];
    const date = chosen.date!,
      words = c.title + " " + (c.campaign?.tags || []).join(" ");
    const theme =
      nodes.find((s) => words.includes(s)) ||
      c.ip?.name ||
      (c.ip?.kind && c.ip.kind !== "其他" ? c.ip.kind : "");
    const location = [c.title, c.campaign?.context || "", chosen.note].join(" ");
    // Keep a narrow, explicit scope. A city mentioned in a title alone may be an IP name.
    const local =
      location.match(/([\u4e00-\u9fa5]{2,6}市)(?:限定|指定门店|全市门店)/)?.[1] ||
      location.match(
        /(广州|深圳|厦门|上海|北京|成都|武汉|杭州|长沙|南京|福州)(?:限定|指定门店|全市门店)/,
      )?.[1];
    const city =
      c.areaHint && local && local.replace(/市$/, "") !== c.areaHint
        ? ""
        : c.areaHint || local || (/全国(?:门店|上市|上线|范围)/.test(location) ? "全国" : "");
    return [
      {
        id: c.id,
        brand: c.brandName,
        brandId: c.brandId,
        title: c.title,
        kind: chosen.kind,
        ip: c.ip?.name || "",
        date,
        theme,
        city,
      },
    ];
  });
}
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
export function ipRadar(events: Entry[], cases: CaseSignal[], today: string) {
  return events
    .map(({ id, fields: f }) => {
      const norm = (s: string) => s.toLowerCase().replace(/\s/g, "");
      const matching = cases.filter((c) => c.ip && norm(c.ip) === norm(f.ip) && c.date <= today);
      // Estimate typical lead only from cases paired with a real, nearby historical IP event.
      const history = events.filter(
        (e) =>
          e.fields.confirmed === "已确认" &&
          norm(e.fields.ip) === norm(f.ip) &&
          e.fields.eventDate <= today,
      );
      const leads = matching.flatMap((c) => {
        const nearby = history
          .map((e) => dayDiff(e.fields.eventDate, c.date))
          .filter((d) => Math.abs(d) <= 90)
          .sort((a, b) => Math.abs(a) - Math.abs(b));
        return nearby.slice(0, 1);
      });
      const lead = median(leads) ?? Number(f.leadDays || 7),
        talk = Number(f.negotiationWeeks || (["S", "S+"].includes(f.level) ? 16 : 12)),
        make = Number(f.productionWeeks || 8);
      const start = plusDays(f.eventDate, -Math.round(lead + (talk + make) * 7));
      const competition = matching
        .filter((c) => c.date >= plusDays(today, -730))
        .sort((a, b) => b.date.localeCompare(a.date));
      return {
        id,
        ip: f.ip,
        sourceUrl: f.sourceUrl,
        eventDate: f.eventDate,
        confirmed: f.confirmed,
        kind: f.kind,
        start,
        lead,
        talk,
        make,
        leadSamples: leads.length,
        competition,
        contactLag: f.contactDate ? dayDiff(f.contactDate, start) / 7 : null,
        due: start <= today && f.eventDate >= today && !f.contactDate && f.confirmed === "已确认",
      };
    })
    .filter((row) => row.eventDate >= today && row.eventDate <= plusDays(today, 183))
    .sort((a, b) => a.start.localeCompare(b.start));
}
export function rhythm(cases: CaseSignal[], projects: Entry[], today: string) {
  const end = plusDays(today, 55);
  const matches = new Map<string, { when: string; evidence: CaseSignal[]; years: Set<string> }>();
  for (const c of cases) {
    if (!c.theme) continue;
    for (const year of new Set([Number(today.slice(0, 4)), Number(end.slice(0, 4))])) {
      const diff = year - Number(c.date.slice(0, 4));
      if (diff !== 1 && diff !== 2) continue;
      const date = year + c.date.slice(4);
      if (!validDay(date) || date < today || date > end) continue;
      const key = [c.brand, c.theme, c.kind || "上新", date.slice(0, 7)].join("|"),
        g = matches.get(key) || { when: date, evidence: [], years: new Set<string>() };
      g.evidence.push(c);
      g.years.add(c.date.slice(0, 4));
      if (date < g.when) g.when = date;
      matches.set(key, g);
    }
  }
  return [...matches.values()]
    .map((g) => {
      const c = g.evidence[0],
        high = g.years.size === 2;
      const collisions = projects.filter(
        (p) =>
          p.fields.launchDate >= today &&
          p.fields.launchDate <= end &&
          (Math.abs(dayDiff(p.fields.launchDate, g.when)) <= 6 ||
            [p.fields.name, p.fields.product, p.fields.ip].some((v) => v?.includes(c.theme))),
      );
      return {
        when: g.when,
        theme: c.theme,
        brand: c.brand,
        high,
        evidence: g.evidence,
        collisions: collisions.map((p) => ({
          name: p.fields.name,
          advice:
            high && ["B", "C", "Z"].includes(p.fields.level)
              ? "优先评估错峰"
              : "核对档期和产品差异",
        })),
      };
    })
    .sort((a, b) => a.when.localeCompare(b.when));
}
export function merchEconomics(item: Entry, signals: Entry[]) {
  const f = item.fields;
  const num = (k: string) => (f[k] !== undefined && f[k] !== "" ? Number(f[k]) : null);
  const unit = num("unitCost"),
    qty = num("quantity"),
    sold = num("skuUnits"),
    days = num("sellingDays"),
    planned = num("plannedDays");
  const cost = unit !== null && qty !== null ? unit * qty : null,
    daily = sold !== null && days && days > 0 ? sold / days : null;
  const stockDays = daily && qty ? qty / daily : null;
  const prices = signals
    .filter((s) => s.fields.itemId === item.id)
    .map((s) => Number(s.fields.price));
  const price = median(prices),
    acquire = num("acquireCost");
  const premium = price !== null && acquire ? price / acquire : null;

  const suggested =
    stockDays !== null && planned && daily && stockDays < planned * (num("selloutRatio") ?? 0.5)
      ? Math.ceil(daily * planned * (num("buffer") ?? 1.2))
      : null;
  return {
    cost,
    price,
    premium,
    stockDays,
    suggested,
    signals: prices.length,
    remark:
      premium !== null && premium > (num("highPremium") ?? 2)
        ? "挂牌溢价较高，可测试加价购。"
        : premium !== null &&
            premium < (num("lowPremium") ?? 1) &&
            planned &&
            stockDays &&
            stockDays > planned
          ? "消耗慢且挂牌低于获取成本，复核门槛和品类。"
          : "",
  };
}
export function mechanismComparison(
  projects: {
    mechanics: string;
    weeks: ({ rates: { sales: number | null } } | null)[];
    retention: number | null;
  }[],
) {
  return ["换鸭", "盲抽", "联名", "加价购"].map((tag) => {
    const groups = groupBy(
      projects.filter((p) => p.weeks[0]?.rates.sales != null && p.retention !== null),
      (p) => (p.mechanics.split(/[、,，]/).includes(tag) ? "有" : "无"),
    );
    return {
      tag,
      groups: ["有", "无"].map((k) => {
        const g = groups.get(k) ?? [];
        return {
          label: k,
          n: g.length,
          first: g.length >= 3 ? median(g.map((p) => p.weeks[0]!.rates.sales!)) : null,
          retention: g.length >= 3 ? median(g.map((p) => p.retention!)) : null,
        };
      }),
    };
  });
}
