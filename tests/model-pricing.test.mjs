import assert from "node:assert/strict";
import test from "node:test";
import { estimateModelCost, formatNanoCny, priceWindow } from "../shared/model-pricing.ts";
import {
  normalizeModelTokenUsage,
  mergeProviderUsage,
  emptyProviderUsage,
  recordProviderUsage,
  getStoredProviderUsage,
} from "../shared/provider-metering.ts";

const peak = Date.parse("2026-10-16T09:30:00+08:00");
const offpeak = Date.parse("2026-10-16T19:00:00+08:00");
const usage = normalizeModelTokenUsage({
  prompt_tokens: 1_000_000,
  completion_tokens: 100_000,
  prompt_cache_hit_tokens: 250_000,
});

test("Flash uses separate cache input and output prices without double counting reasoning", () => {
  const result = estimateModelCost(usage, "deepseek-flash", peak);
  // 250k * .04/M + 750k * 2/M + 100k * 8/M = 2.31 CNY.
  assert.equal(result.minNanoCny, 2_310_000_000);
  assert.equal(result.maxNanoCny, result.minNanoCny);
  assert.equal(estimateModelCost(usage, "deepseek-flash", offpeak).maxNanoCny, 1_155_000_000);
  const reasoning = normalizeModelTokenUsage({
    prompt_tokens: 10,
    completion_tokens: 20,
    prompt_cache_hit_tokens: 0,
    completion_tokens_details: { reasoning_tokens: 15 },
  });
  assert.equal(estimateModelCost(reasoning, "deepseek-flash", peak).maxNanoCny, 180_000);
});

test("Beijing peak boundaries, weekends, holidays and unknown future calendar", () => {
  for (const [time, expected] of [
    ["08:59", "offpeak"],
    ["09:00", "peak"],
    ["11:59", "peak"],
    ["12:00", "offpeak"],
    ["13:59", "offpeak"],
    ["14:00", "peak"],
    ["17:59", "peak"],
    ["18:00", "offpeak"],
  ]) {
    assert.equal(priceWindow(Date.parse(`2026-10-16T${time}:00+08:00`)), expected);
  }
  assert.equal(priceWindow(Date.parse("2026-10-01T10:00:00+08:00")), "offpeak");
  assert.equal(priceWindow(Date.parse("2026-10-10T10:00:00+08:00")), "offpeak");
  assert.equal(priceWindow(Date.parse("2027-05-03T10:00:00+08:00")), "unknown");
  assert.equal(priceWindow(Date.parse("2027-05-03T22:00:00+08:00")), "offpeak");
});

test("cache details accept OpenAI shape and miss-only shape, and unknown cache yields a range", () => {
  for (const extra of [
    { prompt_tokens_details: { cached_tokens: 250_000 } },
    { prompt_cache_miss_tokens: 750_000 },
  ]) {
    const u = normalizeModelTokenUsage({
      prompt_tokens: 1_000_000,
      completion_tokens: 100_000,
      ...extra,
    });
    assert.equal(u.cachedPromptTokens, 250_000);
    assert.equal(estimateModelCost(u, "deepseek-flash", peak).maxNanoCny, 2_310_000_000);
  }
  const unknown = normalizeModelTokenUsage({ prompt_tokens: 1_000_000, completion_tokens: 0 });
  const result = estimateModelCost(unknown, "deepseek-flash", peak);
  assert.equal(result.minNanoCny, 40_000_000);
  assert.equal(result.maxNanoCny, 2_000_000_000);
  const invalid = normalizeModelTokenUsage({
    prompt_tokens: 100,
    completion_tokens: 1,
    prompt_cache_hit_tokens: 200,
  });
  assert.equal(invalid.cachedPromptTokens, undefined);
});

test("unknown model or missing usage cannot be presented as zero cost", () => {
  assert.equal(estimateModelCost(usage, "private-model", peak), null);
  assert.equal(
    estimateModelCost(normalizeModelTokenUsage(undefined), "deepseek-flash", peak),
    null,
  );
  assert.equal(
    estimateModelCost(normalizeModelTokenUsage({ total_tokens: 100 }), "deepseek-flash", peak),
    null,
  );
  assert.equal(estimateModelCost(usage, "deepseek-v4-flash", peak).model, "deepseek-flash");
});

test("legacy usage retains counters and is explicitly outside pricing coverage", () => {
  const old = emptyProviderUsage("2026-10-16");
  old.deepseek = { requests: 1, promptTokens: 61, completionTokens: 31, totalTokens: 92 };
  const next = mergeProviderUsage(old, {
    deepseek: { requests: 1, ...usage, cost: estimateModelCost(usage, "deepseek-flash", peak) },
  });
  assert.equal(next.deepseek.requests, 2);
  assert.equal(next.deepseek.costedRequests, 1);
  assert.equal(next.deepseek.maxNanoCny, 2_310_000_000);
  assert.equal(next.deepseek.totalTokens, 1_100_092);
});

test("changing models adds each request's own estimate without repricing earlier calls", () => {
  const flash = estimateModelCost(usage, "deepseek-flash", peak);
  const pro = estimateModelCost(usage, "deepseek-v4-pro", offpeak);
  assert.equal(pro.maxNanoCny, 4_762_500_000);
  let daily = emptyProviderUsage("2026-10-16");
  for (const cost of [flash, pro])
    daily = mergeProviderUsage(daily, { deepseek: { requests: 1, ...usage, cost } });
  assert.equal(daily.deepseek.maxNanoCny, 7_072_500_000);
  assert.equal(daily.deepseek.costedRequests, 2);
});

test("tiny nonzero amounts stay visible", () => {
  assert.equal(formatNanoCny(185_000), "¥0.000185");
  assert.equal(formatNanoCny(20), "<¥0.000001");
});

test("concurrent usage events preserve every request and old summary without overwriting it", async () => {
  const data = new Map();
  const legacy = emptyProviderUsage("2026-10-16");
  legacy.deepseek = { requests: 1, promptTokens: 61, completionTokens: 31, totalTokens: 92 };
  data.set("provider-usage/2026-10-16.json", structuredClone(legacy));
  const store = {
    get: async (key) => structuredClone(data.get(key) ?? null),
    list: async ({ prefix }) => ({
      blobs: [...data.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
    }),
    setJSON: async (key, value, options) => {
      assert.equal(options.onlyIfNew, true);
      assert.equal(data.has(key), false);
      await new Promise((resolve) => setTimeout(resolve, 1));
      data.set(key, structuredClone(value));
    },
  };
  await Promise.all(
    Array.from({ length: 30 }, () =>
      recordProviderUsage(
        "2026-10-16",
        {
          deepseek: {
            requests: 1,
            ...usage,
            cost: estimateModelCost(usage, "deepseek-flash", peak),
          },
        },
        store,
      ),
    ),
  );
  const result = await getStoredProviderUsage("2026-10-16", store);
  assert.equal(result.deepseek.requests, 31);
  assert.equal(result.deepseek.costedRequests, 30);
  assert.equal(result.deepseek.maxNanoCny, 30 * 2_310_000_000);
  assert.deepEqual(data.get("provider-usage/2026-10-16.json"), legacy);
});
