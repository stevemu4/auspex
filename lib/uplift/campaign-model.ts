import { listEntries, type Entry, type Group, type Access } from "../opportunities/entries.ts";
import type { ObjectStore } from "../archive/repository.ts";
import { campaignSeeds } from "./catalog.ts";
import { mergeEntries } from "./register.ts";
import { salesIndex, corrected, stockFlags, fitsScope } from "./yoy.ts";
import { plusDays, median, type Scored } from "./types.ts";
import { horizons, type Benchmark, type Horizon } from "./benchmarks-schema.ts";
import type { CaseSignal } from "./planning.ts";
export async function registry(ctx: Access & { store: ObjectStore }, group: Group) {
  const rows = await listEntries(ctx.store, ctx, group);
  return group === "campaigns" ? mergeEntries(campaignSeeds, rows) : rows;
}
export function projectStats(
  c: Entry,
  index: ReturnType<typeof salesIndex>,
  region: string,
): Benchmark {
  const f = c.fields,
    weeks = [0, 7, 14, 21].map((i) => corrected(index, f.launchDate, i, 7, f.scope, region));
  const first = weeks[0]?.rates.sales,
    third = weeks[2]?.rates.sales;
  return {
    id: c.id,
    name: f.name,
    level: f.level || "待核",
    ip: f.ip || "",
    mechanics: f.mechanics || "",
    scope: f.scope,
    launchDate: f.launchDate,
    weeks,
    retention: first != null && first > 0 && third != null ? third / first : null,
    horizons: Object.fromEntries(
      horizons.map((n) => [n, corrected(index, f.launchDate, 0, n, f.scope, region)]),
    ) as Benchmark["horizons"],
  };
}
export function actualGmv(rows: Scored[], c: Entry, n: Horizon, region: string) {
  const end = plusDays(c.fields.launchDate, n - 1);
  const filtered = rows.filter(
    (r) =>
      r.date >= c.fields.launchDate && r.date <= end && fitsScope(r.city, c.fields.scope, region),
  );
  if (new Set(filtered.map((r) => r.date)).size !== n) return null;
  return filtered.reduce((v, r) => v + r.sales, 0);
}
export function projectFlags(rows: Scored[], c: Entry, region: string) {
  return stockFlags(
    rows,
    c.fields.launchDate,
    c.fields.endDate || plusDays(c.fields.launchDate, 27),
    c.fields.scope,
    region,
  );
}
export function impactSignals(
  cases: CaseSignal[],
  index: ReturnType<typeof salesIndex>,
  region: string,
) {
  return cases
    .filter((c) => c.city && c.theme)
    .map((c) => ({
      ...c,
      first: corrected(index, c.date, 0, 7, c.city, region)?.rates.sales ?? null,
      second: corrected(index, c.date, 7, 7, c.city, region)?.rates.sales ?? null,
    }));
}
export function interval(values: (number | null | undefined)[]) {
  const xs = values.filter((v): v is number => v != null);
  return {
    n: xs.length,
    low: xs.length ? Math.min(...xs) : null,
    mid: median(xs),
    high: xs.length ? Math.max(...xs) : null,
  };
}
