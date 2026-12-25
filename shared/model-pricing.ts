// Public CNY list prices verified on 2026-10-16. Store each estimate at call time;
// changing a model or price later must not reprice already recorded requests.
export const PRICE_SOURCE = "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/";
export const PRICE_VERSION = "deepseek-cny-2026-10-16";
export const PRICE_CHECKED_AT = "2026-10-16";

export type BillableUsage = {
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens?: number;
  usageReported?: boolean;
};

export type CostEstimate = {
  minNanoCny: number;
  maxNanoCny: number;
  model: string;
  priceVersion: string;
  startedAt: number;
  window: "peak" | "offpeak" | "unknown";
};

// CNY per million tokens, at peak hours. Off-peak prices are exactly half.
export const MODEL_PRICES: Record<
  string,
  { label: string; hit: number; miss: number; output: number }
> = {
  "deepseek-flash": { label: "DeepSeek V4.1 Flash", hit: 0.04, miss: 2, output: 8 },
  "deepseek-v4-pro": { label: "DeepSeek V4 Pro", hit: 0.3, miss: 9, output: 27 },
};

export function canonicalModel(model: string) {
  return ["deepseek-v4-flash", "deepseek-v4-flash-vision-exp"].includes(model)
    ? "deepseek-flash"
    : model;
}

export function modelLabel(model: string) {
  return MODEL_PRICES[canonicalModel(model)]?.label || model;
}

// Official 2026 holiday schedule: https://www.gov.cn/zhengce/content/202511/content_7047090.htm
// DeepSeek explicitly says weekends are off-peak, including make-up workdays.
const HOLIDAYS_2026 = [
  ["01-01", "01-03"],
  ["02-15", "02-23"],
  ["04-04", "04-06"],
  ["05-01", "05-05"],
  ["06-19", "06-21"],
  ["09-25", "09-27"],
  ["10-01", "10-07"],
];

import { holidays2027 } from "./holidays.ts";
const VERIFIED_HOLIDAYS: Record<number, Array<[string, string]>> = {
  2027: holidays2027,
  2026: HOLIDAYS_2026 as Array<[string, string]>,
};

function parseConfiguredHolidays(raw?: string): Record<number, Array<[string, string]>> {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<number, Array<[string, string]>> = {};
    for (const [yearKey, ranges] of Object.entries(parsed)) {
      const year = Number(yearKey);
      if (!Number.isInteger(year) || year < 2026 || year > 2035 || !Array.isArray(ranges)) continue;
      const valid = ranges.filter(
        (r): r is [string, string] =>
          Array.isArray(r) &&
          r.length === 2 &&
          typeof r[0] === "string" &&
          typeof r[1] === "string" &&
          /^\d{2}-\d{2}$/.test(r[0]) &&
          /^\d{2}-\d{2}$/.test(r[1]) &&
          r[0] <= r[1],
      );
      if (valid.length) out[year] = valid;
    }
    return out;
  } catch {
    return {};
  }
}

export function hasVerifiedHolidayCalendar(
  year: number,
  env: Record<string, string | undefined> = process.env,
) {
  if (VERIFIED_HOLIDAYS[year]) return true;
  const configured = parseConfiguredHolidays(env.AUSPEX_VERIFIED_HOLIDAYS);
  return Boolean(configured[year]?.length);
}

export function priceWindow(
  timestamp: number,
  env: Record<string, string | undefined> = process.env,
): CostEstimate["window"] {
  if (!Number.isFinite(timestamp)) return "unknown";
  const local = new Date(timestamp + 8 * 60 * 60 * 1000);
  const hour = local.getUTCHours();
  if (
    [0, 6].includes(local.getUTCDay()) ||
    !((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18))
  ) {
    return "offpeak";
  }
  const year = local.getUTCFullYear();
  // Do not guess future public holidays before the calendar has been verified.
  const ranges =
    VERIFIED_HOLIDAYS[year] || parseConfiguredHolidays(env.AUSPEX_VERIFIED_HOLIDAYS)[year];
  if (!ranges) return "unknown";
  const day = local.toISOString().slice(5, 10);
  return ranges.some(([start, end]) => day >= start && day <= end) ? "offpeak" : "peak";
}

export function estimateModelCost(
  usage: BillableUsage,
  model: string,
  startedAt: number,
): CostEstimate | null {
  const canonical = canonicalModel(model);
  const price = MODEL_PRICES[canonical];
  if (!price || usage.usageReported !== true) return null;
  const window = priceWindow(startedAt);
  const cacheKnown = usage.cachedPromptTokens !== undefined;
  const hit = Math.min(usage.promptTokens, Math.max(0, usage.cachedPromptTokens || 0));
  // Integer nanoyuan: one CNY / 1M tokens = 1000 nanoyuan / token.
  const cost = (cached: number, multiplier: number) =>
    Math.round(
      (cached * price.hit +
        (usage.promptTokens - cached) * price.miss +
        usage.completionTokens * price.output) *
        1000 *
        multiplier,
    );
  return {
    minNanoCny: cost(cacheKnown ? hit : usage.promptTokens, window === "peak" ? 1 : 0.5),
    maxNanoCny: cost(cacheKnown ? hit : 0, window === "offpeak" ? 0.5 : 1),
    model: canonical,
    priceVersion: PRICE_VERSION,
    startedAt,
    window,
  };
}

export function formatNanoCny(value: number) {
  if (value > 0 && value < 1000) return "<¥0.000001";
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 6,
    maximumFractionDigits: 6,
  }).format(value / 1_000_000_000);
}

// Verified 2026-11-03: https://api-docs.deepseek.com/zh-cn/guides/search/
// No retrospective assumptions for calls before the documented Nov 1 billing boundary.
export function estimateToolCost(
  endpoint: string,
  startedAt: number,
  outcome: string,
  result?: "nonempty" | "empty" | "unknown",
): CostEstimate | null {
  if (
    !["/v1/tools/search", "/v1/tools/fetch"].includes(endpoint) ||
    startedAt < Date.parse("2026-10-31T16:00:00Z")
  )
    return null;
  const amount =
    outcome === "http_error"
      ? 0
      : outcome === "ok" && result === "empty"
        ? 0
        : outcome === "ok" && result === "nonempty"
          ? 5_000_000
          : null;
  if (amount === null) return null;
  return {
    minNanoCny: amount,
    maxNanoCny: amount,
    model: endpoint.endsWith("/search") ? "deepseek-search" : "deepseek-fetch",
    priceVersion: "deepseek-tools-cny-2026-11-03",
    startedAt,
    window: "unknown",
  };
}
export function toolResultKind(
  endpoint: string,
  data: Record<string, unknown>,
): "nonempty" | "empty" | "unknown" {
  if (endpoint === "/v1/tools/search" && Array.isArray(data.results))
    return data.results.length ? "nonempty" : "empty";
  if (endpoint === "/v1/tools/fetch" && typeof data.content === "string")
    return data.content.trim() ? "nonempty" : "empty";
  return "unknown";
}
