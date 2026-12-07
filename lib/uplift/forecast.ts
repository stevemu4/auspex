import { holidays, params as p } from "./params.ts";
import { groupBy, median, weekday, type Forecast, type Scored } from "./types.ts";
import { cityKey } from "../opportunities/events-model.ts";
export function catchment(rows: Scored[], city: string, dates: string[]) {
  const shows = new Set(dates);
  const valid = rows.filter(
    (r) =>
      cityKey(r.city) === cityKey(city) &&
      shows.has(r.date) &&
      !r.ramp &&
      (r.base ?? 0) >= p.minBase &&
      r.lift !== null,
  );
  const measured = new Set(valid.map((r) => r.date));
  const candidates = Array.from(
    groupBy(valid, (r) => r.key),
    ([store, days]) => ({
      store,
      coverage: days.length / shows.size,
      median: median(days.map((r) => r.lift!))!,
      hit: days.filter((r) => r.lift! >= p.catchHit).length / days.length,
      days: days.length,
    }),
  ).filter((s) => s.coverage >= p.coverage);
  const enough = measured.size >= p.minEvents && candidates.length > 0;
  const stores = enough
    ? candidates
        .filter((s) => s.median >= p.catchLift && s.hit >= p.catchShare)
        .sort((a, b) => b.median - a.median)
    : [];
  return {
    state: !enough ? "样本不足" : stores.length ? "有辐射" : "空白场馆",
    stores,
    measured: measured.size,
    total: shows.size,
  };
}
const weekClass = (day: string) => {
  const wd = weekday(day);
  return wd === 5 ? "周五" : wd === 0 || wd === 6 ? "周末" : "工作日";
};
export function forecast(
  rows: Scored[],
  store: string,
  dates: string[],
  target: string,
  excludedHolidays: ReadonlySet<string> = holidays,
): Forecast | null {
  const shows = new Set(dates);
  const history = rows
    .filter((r) => r.key === store && r.date < target && !r.ramp)
    .sort((a, b) => a.date.localeCompare(b.date));
  const samples = history.filter(
    (r) =>
      shows.has(r.date) &&
      weekClass(r.date) === weekClass(target) &&
      (r.base ?? 0) >= p.minBase &&
      (r.baseOrders ?? 0) > 0,
  );
  const clean = history
    .filter(
      (r) =>
        weekday(r.date) === weekday(target) &&
        !excludedHolidays.has(r.date) &&
        !shows.has(r.date) &&
        !r.firstAnomaly &&
        !r.anomaly,
    )
    .slice(-4);
  if (samples.length < 3 || clean.length < 4) return null;
  const base = median(clean.map((r) => r.sales))!,
    baseOrders = median(clean.map((r) => r.orders))!;
  function bounds(reference: number, ratios: number[]): [number, number] {
    const recent = ratios.at(-1)!,
      typical = median(ratios)!;
    return [
      Math.round(reference * Math.min(recent, typical)),
      Math.round(reference * Math.max(recent, typical)),
    ];
  }
  const excess = samples.reduce((n, r) => n + r.sales - r.base!, 0),
    dine = samples.reduce((n, r) => n + r.dine - r.dineNorm, 0);
  return {
    store,
    date: target,
    samples: samples.length,
    confidence: samples.length >= 5 ? "高" : "中",
    base,
    baseOrders,
    sales: bounds(
      base,
      samples.map((r) => r.sales / r.base!),
    ),
    orders: bounds(
      baseOrders,
      samples.map((r) => r.orders / r.baseOrders!),
    ),
    dineShare: excess > 0 ? dine / excess : null,
  };
}
