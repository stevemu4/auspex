import { validDay, publicSource } from "../opportunities/events-model.ts";
import type { Fields, Entry } from "../opportunities/entries.ts";
export const levels = ["S+", "S", "A", "B", "C", "Z"];
export const mechanisms = [
  "联名",
  "纯产品",
  "套餐赠周边",
  "加价购",
  "换鸭",
  "盲抽",
  "买一送一",
  "免单",
  "明星",
];
export const venueKinds = ["体育场", "体育馆", "演艺中心", "户外场地"];
export const eventKinds = ["新番", "电影上映", "游戏版本", "周年", "展会", "线下活动"];
export function showDates(f: Fields) {
  if (f.showDates) {
    const dates = f.showDates.split(/[,，、\s]+/).filter(Boolean);
    if (
      !dates.length ||
      dates.length > 366 ||
      dates.some((d) => !validDay(d) || d < f.startDate || d > f.endDate)
    )
      throw Error("场次日期须在活动起止范围内，格式为 YYYY-MM-DD。");
    return [...new Set(dates)].sort();
  }
  if (!validDay(f.startDate) || !validDay(f.endDate)) throw Error("请填写活动起止日");
  const count = 1 + (Date.parse(f.endDate) - Date.parse(f.startDate)) / 86400000;
  if (count < 1 || count > 366) throw Error("活动超过一年，请填写具体场次。");
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.parse(f.startDate) + 86400000 * i).toISOString().slice(0, 10),
  );
}
export function mergeEntries(seeds: Entry[], rows: Entry[]) {
  const m = new Map(seeds.map((r) => [r.id, r]));
  for (const r of rows) m.set(r.id, r);
  return [...m.values()];
}
export function positive(s: string, max = 1e12) {
  return (
    s !== undefined &&
    s.trim() !== "" &&
    Number.isFinite(Number(s)) &&
    Number(s) > 0 &&
    Number(s) <= max
  );
}
export function checkRegistry(group: string, f: Fields) {
  if (group === "venues" && (!venueKinds.includes(f.kind) || (f.capacity && !positive(f.capacity))))
    throw Error("INVALID_FIELDS:请选择有效的场馆类型，容纳人数需为正数");
  if (
    group === "events" &&
    f.confirmed &&
    !["已确认", "待核", "传闻", "已取消"].includes(f.confirmed)
  )
    throw Error("INVALID_FIELDS:确认状态仅支持「已确认 / 待核 / 传闻 / 已取消」");
  if (group === "events" && (f.showDates || f.venueId)) {
    try {
      showDates(f);
    } catch (e) {
      const detail = e instanceof Error && e.message ? e.message : "演出场次日期格式无效";
      throw Error(`INVALID_FIELDS:${detail}`);
    }
  }
  if (group === "campaigns") {
    if (!levels.includes(f.level))
      throw Error(`INVALID_FIELDS:项目级别无效，可选：${levels.join(" / ")}`);
    if (f.endDate && f.endDate < f.launchDate)
      throw Error("INVALID_FIELDS:活动结束日期不能早于上线日期");
    if (f.mechanics) {
      const bad = f.mechanics
        .split(/[、,，]/)
        .map((s) => s.trim())
        .filter((s) => s && !mechanisms.includes(s));
      if (bad.length)
        throw Error(
          `INVALID_FIELDS:存在不支持的玩法机制「${bad.join("、")}」，仅支持：${mechanisms.join("、")}`,
        );
    }
    if (f.targetBasis && !["campaign_sku_gmv", "store_gmv"].includes(f.targetBasis))
      throw Error("INVALID_FIELDS:目标统计口径仅支持项目 SKU GMV 或门店 GMV");
    if (
      ["skuGmv7", "skuGmv30", "skuGmv90"].some(
        (k) =>
          f[k] !== undefined &&
          (!Number.isFinite(Number(f[k])) ||
            Number(f[k]) < 0 ||
            Number(f[k]) > 1e12 ||
            !f.skuGmvSource ||
            !f.skuGmvScope),
      )
    )
      throw Error("INVALID_FIELDS:填写 SKU GMV 实绩时，需为非负数并同时填写数据来源与统计范围");
    if (f.targets) {
      let v;
      try {
        v = JSON.parse(f.targets);
      } catch {
        throw Error("INVALID_FIELDS:目标 JSON 格式无效");
      }
      if (
        !v ||
        typeof v !== "object" ||
        Array.isArray(v) ||
        Object.entries(v).some(
          ([k, n]) =>
            !["7", "30", "90"].includes(k) ||
            typeof n !== "number" ||
            !Number.isFinite(n) ||
            n <= 0,
        )
      )
        throw Error("INVALID_FIELDS:目标仅支持 7 / 30 / 90 天正数口径");
    }
  }
  if (
    group === "ipEvents" &&
    (!eventKinds.includes(f.kind) ||
      !["已确认", "待核"].includes(f.confirmed) ||
      !levels.includes(f.level))
  )
    throw Error("INVALID_FIELDS:请检查 IP 事件类型、确认状态（已确认/待核）与 IP 级别");
  if (group === "signals" && (!positive(f.price) || !publicSource(f.sourceUrl)))
    throw Error("INVALID_FIELDS:二手挂牌价需为正数，且来源必须为公开 HTTP/HTTPS 链接");
  const numericLabels: Record<string, string> = {
    negotiationWeeks: "洽谈周数",
    productionWeeks: "制作周数",
    leadDays: "提前备货天数",
    unitCost: "单件成本",
    quantity: "采购数量",
    threshold: "获取门槛",
    plannedDays: "计划售卖天数",
    skuUnits: "已售件数",
    sellingDays: "已售天数",
    acquireCost: "获取成本",
    rate: "到手率",
    margin: "毛利率",
    buffer: "首批缓冲倍数",
    selloutRatio: "偏快阈值",
    highPremium: "溢价上阈值",
    lowPremium: "溢价下阈值",
  };
  for (const k of Object.keys(numericLabels)) {
    if (!f[k]) continue;
    const label = numericLabels[k];
    const n = Number(f[k]);
    if (!Number.isFinite(n) || n < 0 || n > 1e10)
      throw Error(`INVALID_FIELDS:「${label}」需为有效非负数字`);
    if (["rate", "margin", "selloutRatio"].includes(k) && n > 1)
      throw Error(`INVALID_FIELDS:「${label}」请填写 0 到 1 之间的小数（例如 65% 请填 0.65）`);
    if (["quantity", "skuUnits", "sellingDays", "plannedDays"].includes(k) && !Number.isInteger(n))
      throw Error(`INVALID_FIELDS:「${label}」需为整数`);
  }
}
