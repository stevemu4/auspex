/** Revenue, channel totals and delta are in fen. Rates and retention are decimal fractions. */
export type Effect = {
  cohort: number;
  delta: number;
  actual: number;
  rates: Record<"sales" | "orders" | "ticket" | "dine" | "delivery", number | null>;
};
export const benchmarkSchema = "auspex-benchmarks-v1";
export const targetSchema = "auspex-targets-v1";
export const horizons = [7, 30, 90] as const;
export type Horizon = (typeof horizons)[number];
export type Benchmark = {
  id: string;
  name: string;
  level: string;
  mechanics: string;
  ip: string;
  launchDate: string;
  scope: string;
  weeks: (Effect | null)[];
  retention: number | null;
  horizons: Record<Horizon, Effect | null>;
};
export type BenchmarksFile = {
  schema: typeof benchmarkSchema;
  currency: "CNY";
  moneyUnit: "fen";
  salesVersion: string | null;
  region: string;
  projects: Benchmark[];
};
export type TargetsFile = {
  schema: typeof targetSchema;
  campaignId: string;
  currency: "CNY";
  moneyUnit: "yuan";
  targets: Partial<Record<Horizon, number>>;
  scope: string;
  basis: "campaign_sku_gmv" | "store_gmv";
};
export function parseTargets(raw: unknown): TargetsFile {
  const f = raw as TargetsFile;
  if (
    !f ||
    f.schema !== targetSchema ||
    f.currency !== "CNY" ||
    f.moneyUnit !== "yuan" ||
    !["campaign_sku_gmv", "store_gmv"].includes(f.basis) ||
    typeof f.scope !== "string" ||
    !f.scope.trim() ||
    typeof f.campaignId !== "string" ||
    !f.targets ||
    Array.isArray(f.targets) ||
    !Object.keys(f.targets).length ||
    Object.entries(f.targets).some(
      ([k, n]) => !["7", "30", "90"].includes(k) || !Number.isFinite(n) || n <= 0,
    )
  )
    throw Error("目标文件需要项目 ID、范围、GMV 口径和 7/30/90 天的正数目标（人民币元）。");
  return f;
}
