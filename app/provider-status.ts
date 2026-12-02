import { getStore } from "@edgeone/pages-blob";
import {
  getStoredProviderUsage,
  shanghaiUsageDate,
  type StoredProviderUsage,
} from "../shared/provider-metering.ts";

type ProviderState = "available" | "warning" | "critical" | "unavailable" | "unconfigured";

export type TavilyStatus = {
  state: ProviderState;
  currentPlan: string;
  usage: number | null;
  limit: number | null;
  remaining: number | null;
  searchUsage: number | null;
  paygoUsage: number | null;
};

type ProviderAccountStatus = {
  tavily: TavilyStatus;
  fetchedAt: string;
};

export type ProviderStatusSnapshot = ProviderAccountStatus & {
  today: StoredProviderUsage;
  stale: boolean;
};

const CACHE_KEY = "provider-status/tavily-cache-v3.json";
const CACHE_TTL_MS = 5 * 60 * 1000;
const PROVIDER_TIMEOUT_MS = 8_000;

function getDataStore() {
  return getStore("auspex-data");
}

function safeNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function unconfiguredTavily(): TavilyStatus {
  return {
    state: "unconfigured",
    currentPlan: "",
    usage: null,
    limit: null,
    remaining: null,
    searchUsage: null,
    paygoUsage: null,
  };
}

function unavailableTavily(): TavilyStatus {
  return { ...unconfiguredTavily(), state: "unavailable" };
}

async function fetchWithTimeout(input: string, init: RequestInit, fetchImpl: typeof fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    return await fetchImpl(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchTavilyStatus(fetchImpl: typeof fetch = fetch): Promise<TavilyStatus> {
  const key =
    process.env.RBB_SEARCH_KEY?.trim() ||
    process.env.TAVILY_API_KEY?.trim() ||
    process.env.SEARCH_API_KEY?.trim();
  if (!key) return unconfiguredTavily();
  try {
    const response = await fetchWithTimeout(
      "https://api.tavily.com/usage",
      {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${key}`,
          ...(process.env.TAVILY_PROJECT?.trim()
            ? { "X-Project-ID": process.env.TAVILY_PROJECT.trim() }
            : {}),
        },
      },
      fetchImpl,
    );
    if (!response.ok) return unavailableTavily();
    const payload = (await response.json()) as {
      key?: Record<string, unknown>;
      account?: Record<string, unknown>;
    };
    const account = payload.account || {};
    const keyUsage = payload.key || {};
    const usage = safeNumber(account.plan_usage) ?? safeNumber(keyUsage.usage);
    const limit = safeNumber(account.plan_limit) ?? safeNumber(keyUsage.limit);
    const remaining = usage !== null && limit !== null ? Math.max(0, limit - usage) : null;
    const ratio = usage !== null && limit && limit > 0 ? usage / limit : 0;
    return {
      state: ratio >= 0.95 ? "critical" : ratio >= 0.8 ? "warning" : "available",
      currentPlan:
        typeof account.current_plan === "string" ? account.current_plan.slice(0, 80) : "",
      usage,
      limit,
      remaining,
      searchUsage: safeNumber(account.search_usage) ?? safeNumber(keyUsage.search_usage),
      paygoUsage: safeNumber(account.paygo_usage),
    };
  } catch {
    return unavailableTavily();
  }
}

async function readStatusCache() {
  const value = await getDataStore().get(CACHE_KEY, {
    type: "json",
    consistency: "strong",
  });
  return value ? (value as ProviderAccountStatus) : null;
}

async function writeStatusCache(status: ProviderAccountStatus) {
  await getDataStore().setJSON(CACHE_KEY, status);
}

export async function getProviderStatusSnapshot(): Promise<ProviderStatusSnapshot> {
  const usageDate = shanghaiUsageDate();
  const [today, cached] = await Promise.all([
    getStoredProviderUsage(usageDate),
    readStatusCache().catch(() => null),
  ]);
  const cacheAge = cached ? Date.now() - Date.parse(cached.fetchedAt) : Number.POSITIVE_INFINITY;
  if (cached && Number.isFinite(cacheAge) && cacheAge < CACHE_TTL_MS) {
    return { ...cached, today, stale: false };
  }

  const tavily = await fetchTavilyStatus();
  const fetched: ProviderAccountStatus = { tavily, fetchedAt: new Date().toISOString() };
  const bothUnavailable = ["unavailable", "unconfigured"].includes(tavily.state);
  if (bothUnavailable && cached) {
    return { ...cached, today, stale: true };
  }
  await writeStatusCache(fetched).catch(() => undefined);
  return { ...fetched, today, stale: false };
}
