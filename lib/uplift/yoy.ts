import { groupBy, median, plusDays, type Scored } from "./types.ts";
import { cityKey } from "../opportunities/events-model.ts";
export const salesMetrics = ["sales", "orders", "ticket", "dine", "delivery"] as const;
import type { Effect } from "./benchmarks-schema.ts";
export function salesIndex(rows: Scored[]) {
  const byShop = new Map<string, Map<string, Scored>>();
  const dates = new Set<string>();
  for (const [k, days] of groupBy(rows, (r) => r.key)) {
    byShop.set(k, new Map(days.map((d) => [d.date, d])));
    for (const d of days) dates.add(d.date);
  }
  return { byShop, dates };
}
export function fitsScope(city: string, scope: string, region: string) {
  return (
    scope === "全国" ||
    scope === region ||
    scope.split(/[、,，]/).some((s) => cityKey(s) === cityKey(city))
  );
}
export function corrected(
  index: ReturnType<typeof salesIndex>,
  launch: string,
  offset: number,
  length: number,
  scope: string,
  region: string,
): Effect | null {
  const before = Array.from({ length: 28 }, (_, i) => plusDays(launch, i - 28)),
    period = Array.from({ length }, (_, i) => plusDays(launch, offset + i));
  const windows = [
    before,
    period,
    before.map((d) => plusDays(d, -364)),
    period.map((d) => plusDays(d, -364)),
  ];
  if (windows.some((ds) => ds.some((d) => !index.dates.has(d)))) return null;
  const totals = windows.map(() => ({ sales: 0, orders: 0, dine: 0, delivery: 0, ticket: 0 }));
  let cohort = 0;
  for (const shop of index.byShop.values()) {
    const first = shop.get(launch);
    if (
      !first ||
      !fitsScope(first.city, scope, region) ||
      windows.some((ds) => ds.some((d) => !shop.has(d)))
    )
      continue;
    cohort++;
    windows.forEach((ds, i) => {
      for (const date of ds) {
        const r = shop.get(date)!;
        for (const m of ["sales", "orders", "dine", "delivery"] as const) totals[i][m] += r[m];
      }
    });
  }
  if (!cohort) return null;
  for (const t of totals) t.ticket = t.orders > 0 ? t.sales / t.orders : 0;
  const [pre, post, oldPre, oldPost] = totals,
    rates = {} as Effect["rates"];
  let delta = 0;
  for (const m of salesMetrics) {
    // Baseline daily means and period lengths cancel in this ratio of totals.
    const expected = oldPre[m] > 0 ? (pre[m] * oldPost[m]) / oldPre[m] : 0;
    rates[m] = expected > 0 ? post[m] / expected - 1 : null;
    if (m === "sales") {
      if (!expected) return null;
      delta = Math.round(post.sales - expected);
    }
  }
  return { cohort, delta, actual: post.sales, rates };
}
export function stockFlags(
  rows: Scored[],
  start: string,
  end: string,
  scope: string,
  region: string,
) {
  const flags: { store: string; city: string; first: string; last: string; days: number }[] = [];
  const eligible = rows.filter(
    (r) =>
      r.date >= start &&
      r.date <= end &&
      fitsScope(r.city, scope, region) &&
      !r.ramp &&
      r.base !== null &&
      r.base >= 80000,
  );
  const candidates: Scored[] = [];
  for (const local of groupBy(eligible, (r) => cityKey(r.city) + "|" + r.date).values()) {
    if (local.length < 5) continue;
    for (const r of local) {
      if (r.lift === null || r.lift >= 0.7) continue;
      const peers = median(
        local.filter((other) => other.key !== r.key).map((other) => other.sales / other.base!),
      );
      if (peers !== null && peers >= 0.85 && peers <= 1.15) candidates.push(r);
    }
  }
  for (const days of groupBy(candidates, (r) => r.key).values()) {
    let run: (typeof flags)[number] | null = null;
    for (const d of days.sort((a, b) => a.date.localeCompare(b.date))) {
      if (run && plusDays(run.last, 1) === d.date) {
        run.last = d.date;
        run.days++;
      } else {
        if (run && run.days >= 2) flags.push(run);
        run = { store: d.key, city: d.city, first: d.date, last: d.date, days: 1 };
      }
    }
    if (run && run.days >= 2) flags.push(run);
  }
  return flags.sort((a, b) => b.days - a.days || a.store.localeCompare(b.store));
}
