import { params as p, holidays } from "./params.ts";
import { groupBy, median, type Daily, type Scored } from "./types.ts";
export function scoreDays(
  days: Daily[],
  excludedHolidays: ReadonlySet<string> = holidays,
): Scored[] {
  const posBaselines = new WeakMap<Scored, number>();
  const rows: Scored[] = days.map((d) => ({
    ...d,
    base: null,
    baseOrders: null,
    cityIndex: 1,
    lift: null,
    excess: null,
    anomaly: false,
    firstAnomaly: false,
    ramp: !!d.opened && (Date.parse(d.date) - Date.parse(d.opened)) / 86400000 < p.rampDays,
    kind: "到店",
    dineNorm: 0,
  }));
  const weeks = groupBy(rows, (r) => r.key + "|" + new Date(r.date).getUTCDay()),
    cities = groupBy(rows, (r) => r.city + "|" + r.date);
  const ord = new Map<string, number>();
  for (const r of rows) if (!ord.has(r.date)) ord.set(r.date, Date.parse(r.date) / 86400000);
  for (const pass of [1, 2]) {
    for (const series of weeks.values()) {
      const dineNorm = median(series.map((d) => d.dine))!,
        deliveryNorm = median(series.map((d) => d.delivery))!,
        posNorm = median(series.map((d) => d.pos))!;
      for (const r of series) {
        const t = ord.get(r.date)!;
        const peers = series.filter(
          (d) =>
            d !== r &&
            !excludedHolidays.has(d.date) &&
            !(pass === 2 && d.firstAnomaly) &&
            Math.abs(ord.get(d.date)! - t) <= p.window,
        );
        r.base = peers.length >= p.minSamples ? median(peers.map((d) => d.sales)) : null;
        if (pass === 2) {
          r.baseOrders = peers.length >= p.minSamples ? median(peers.map((d) => d.orders)) : null;
          r.dineNorm = dineNorm;
          r.kind = r.dine - dineNorm >= r.delivery - deliveryNorm ? "到店" : "外卖";
        }
      }
      if (pass === 2) for (const r of series) posBaselines.set(r, posNorm);
    }
    for (const day of cities.values()) {
      const eligible = day.filter((r) => !r.ramp && r.base !== null && r.base >= p.minBase);
      const idx =
        eligible.length >= p.cityStores ? median(eligible.map((r) => r.sales / r.base!))! : 1;
      for (const r of day) {
        r.cityIndex = idx;
        r.lift = r.base !== null && r.base > 0 && idx > 0 ? r.sales / r.base / idx : null;
        r.excess = r.base !== null ? r.sales - r.base * idx : null;
        r.anomaly =
          !r.ramp &&
          (r.base ?? 0) >= p.minBase &&
          (r.lift ?? 0) >= p.minLift &&
          (r.excess ?? 0) >= p.minExcess;
        if (pass === 1) r.firstAnomaly = r.anomaly;
        else if (r.anomaly && r.pos - posBaselines.get(r)! > r.excess! * 0.5) r.kind = "POS团单";
      }
    }
  }
  return rows;
}
