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
    throw Error("INVALID_FIELDS");
  if (
    group === "events" &&
    f.confirmed &&
    !["已确认", "待核", "传闻", "已取消"].includes(f.confirmed)
  )
    throw Error("INVALID_FIELDS");
  if (group === "events" && (f.showDates || f.venueId)) {
    try {
      showDates(f);
    } catch {
      throw Error("INVALID_FIELDS");
    }
  }
  if (group === "campaigns") {
    if (
      !levels.includes(f.level) ||
      (f.endDate && f.endDate < f.launchDate) ||
      (f.mechanics && f.mechanics.split(/[、,，]/).some((s) => !mechanisms.includes(s.trim())))
    )
      throw Error("INVALID_FIELDS");
    if (f.targetBasis && !["campaign_sku_gmv", "store_gmv"].includes(f.targetBasis))
      throw Error("INVALID_FIELDS");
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
      throw Error("INVALID_FIELDS");
    if (f.targets) {
      let v;
      try {
        v = JSON.parse(f.targets);
      } catch {
        throw Error("INVALID_FIELDS");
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
        throw Error("INVALID_FIELDS");
    }
  }
  if (
    group === "ipEvents" &&
    (!eventKinds.includes(f.kind) ||
      !["已确认", "待核"].includes(f.confirmed) ||
      !levels.includes(f.level))
  )
    throw Error("INVALID_FIELDS");
  if (group === "signals" && (!positive(f.price) || !publicSource(f.sourceUrl)))
    throw Error("INVALID_FIELDS");
  for (const k of [
    "negotiationWeeks",
    "productionWeeks",
    "leadDays",
    "unitCost",
    "quantity",
    "threshold",
    "plannedDays",
    "skuUnits",
    "sellingDays",
    "acquireCost",
    "rate",
    "margin",
    "buffer",
    "selloutRatio",
    "highPremium",
    "lowPremium",
  ]) {
    if (!f[k]) continue;
    if (
      !Number.isFinite(Number(f[k])) ||
      Number(f[k]) < 0 ||
      Number(f[k]) > 1e10 ||
      (["rate", "margin", "selloutRatio"].includes(k) && Number(f[k]) > 1) ||
      (["quantity", "skuUnits", "sellingDays", "plannedDays"].includes(k) &&
        !Number.isInteger(Number(f[k])))
    )
      throw Error("INVALID_FIELDS");
  }
}
