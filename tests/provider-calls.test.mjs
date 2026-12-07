// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
import test from "node:test";
import assert from "node:assert/strict";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import {
  recordProviderCall,
  fetchMeteredJson,
  getStoredProviderUsage,
  providerEventKey,
} from "../shared/provider-metering.ts";
import { backfillProviderCalls } from "../shared/provider-backfill.ts";
import { DeepSeekProvider } from "../lib/collection/providers.ts";
const usage = { prompt_tokens: 1000, completion_tokens: 200, prompt_cache_hit_tokens: 0 };
const base = {
  provider: "deepseek",
  endpoint: "/chat/completions",
  model: "deepseek-flash",
  startedAt: Date.parse("2026-11-03T02:00:00Z"),
  requestKey: "test-1",
};
const transport = async () =>
  Response.json({
    usage,
    choices: [{ finish_reason: "length", message: { content: "incomplete" } }],
  });

test("one paid call stores one immutable event; retries distinct, deterministic replay idempotent", async () => {
  const store = new MemoryLedger();
  await fetchMeteredJson("https://example.test", {}, base, store, transport);
  let result = await getStoredProviderUsage("2026-11-03", store);
  assert.equal(result.deepseek.requests, 1);
  assert.equal(result.deepseek.costedRequests, 1);
  assert.equal((await store.get(await providerEventKey(base))).call.finishReason, "length");
  await recordProviderCall({ ...base, usage, outcome: "ok", finishReason: "length" }, store);
  assert.equal((await getStoredProviderUsage("2026-11-03", store)).deepseek.requests, 1);
  let calls = 0;
  await assert.rejects(
    fetchMeteredJson("https://example.test", {}, base, store, async () => {
      calls++;
      return transport();
    }),
    /NOT_RESERVED/,
  );
  assert.equal(calls, 0);
  await fetchMeteredJson(
    "https://example.test",
    {},
    { ...base, requestKey: "retry-2" },
    store,
    transport,
  );
  assert.equal((await getStoredProviderUsage("2026-11-03", store)).deepseek.requests, 2);
});
test("unknown usage, tools and aborts keep positive placeholders without fake model costs", async () => {
  const store = new MemoryLedger();
  await recordProviderCall({ ...base, usage: null, outcome: "aborted" }, store);
  await recordProviderCall(
    { ...base, requestKey: "tool", endpoint: "/v1/tools/unknown", usage, outcome: "ok" },
    store,
  );
  await recordProviderCall(
    { ...base, requestKey: "unknown", model: "unpriced-model", usage, outcome: "ok" },
    store,
  );
  const result = (await getStoredProviderUsage("2026-11-03", store)).deepseek;
  assert.equal(result.costedRequests, 0);
  assert.equal(result.unpricedNanoCny, 300_000_000);
  assert.equal(result.abortedRequests, 1);
  assert.equal(result.toolRequests, 1);
});
test("failed metering preflight does not contact upstream; crash intent and aborted HTTP stay visible", async () => {
  const store = new MemoryLedger();
  let calls = 0;
  const broken = {
    ...store,
    get: async () => null,
    list: async () => ({ blobs: [] }),
    setJSON: async () => {
      throw Error("offline");
    },
  };
  await assert.rejects(
    fetchMeteredJson("https://example.test", {}, base, broken, async () => {
      calls++;
      return transport();
    }),
    /NOT_RESERVED/,
  );
  assert.equal(calls, 0);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    fetchMeteredJson("https://example.test", { signal: abort.signal }, base, store, async () => {
      throw new DOMException("abort", "AbortError");
    }),
  );
  assert.equal((await getStoredProviderUsage("2026-11-03", store)).deepseek.abortedRequests, 1);
  // Simulate an abrupt worker death: only intent survived, with no final event.
  store.data.delete(await providerEventKey(base));
  const pending = (await getStoredProviderUsage("2026-11-03", store)).deepseek;
  assert.equal(pending.requests, 1);
  assert.equal(pending.unpricedNanoCny, 100_000_000);
});
test("Beijing midnight is determined by request start, including tool calls", async () => {
  const store = new MemoryLedger();
  for (const [requestKey, at] of [
    ["before", "2026-11-03T15:59:00Z"],
    ["after", "2026-11-03T16:01:00Z"],
  ])
    await recordProviderCall(
      { ...base, startedAt: Date.parse(at), requestKey, usage, outcome: "ok" },
      store,
    );
  assert.equal((await getStoredProviderUsage("2026-11-03", store)).deepseek.requests, 1);
  assert.equal((await getStoredProviderUsage("2026-11-04", store)).deepseek.requests, 1);
});
test("cache replay creates no new paid request or ledger event; all collector tools use same metering", async () => {
  const store = new MemoryLedger(),
    cache = new Map();
  let count = 0;
  const old = globalThis.fetch;
  globalThis.fetch = async () => {
    count++;
    return transport();
  };
  try {
    const provider = new DeepSeekProvider(
      { read: async (k) => cache.get(k) || null, save: async (k, v) => cache.set(k, v) },
      { RBB_KEY: "synthetic", RBB_MODEL: "deepseek-flash" },
      store,
    );
    await provider.json("/chat/completions", {}, "same");
    await provider.json("/chat/completions", {}, "same");
    await provider.json("/v1/tools/fetch", {}, "fetch");
    assert.equal(count, 2);
    const events = [...store.data.entries()].filter(([k]) =>
      k.startsWith("provider-usage-events/"),
    );
    assert.equal(events.length, 2);
    assert.equal(events.filter(([, e]) => e.deepseek.toolRequests).length, 1);
  } finally {
    globalThis.fetch = old;
  }
});
test("backfill twice and live-cache replay never double count, omit invalid dates and content", async () => {
  const ledger = new MemoryLedger();
  const cacheKey = "collection-v1/owner/api/abcdef/0000000001.json";
  const source = {
    list: async () => [cacheKey, cacheKey.replace("abcdef", "bad")],
    get: async (k) =>
      k.includes("/bad/")
        ? { at: "unknown" }
        : {
            at: new Date(base.startedAt).toISOString(),
            endpoint: base.endpoint,
            model: base.model,
            usage,
            response: { secretBody: "never store this" },
          },
  };
  assert.equal((await backfillProviderCalls(source, ledger, false)).created, 0);
  assert.equal(ledger.data.size, 0);
  const first = await backfillProviderCalls(source, ledger, true),
    second = await backfillProviderCalls(source, ledger, true);
  assert.equal(first.created, 1);
  assert.equal(first.invalid, 1);
  assert.equal(second.created, 0);
  assert.equal(second.existing, 1);
  assert.equal((await getStoredProviderUsage("2026-11-03", ledger)).deepseek.requests, 1);
  assert.doesNotMatch(JSON.stringify([...ledger.data]), /never store/);
  const live = new MemoryLedger();
  await fetchMeteredJson("https://example.test", {}, base, live, transport);
  const modern = {
    list: async () => [cacheKey],
    get: async () => ({
      at: new Date(base.startedAt).toISOString(),
      endpoint: base.endpoint,
      model: base.model,
      usage,
      requestKey: base.requestKey,
    }),
  };
  assert.equal((await backfillProviderCalls(modern, live, true)).existing, 1);
  assert.equal((await getStoredProviderUsage("2026-11-03", live)).deepseek.requests, 1);
});

test("legacy unpriced day snapshots and old events get placeholders while known old costs are retained", async () => {
  const store = new MemoryLedger();
  await store.setJSON("provider-usage/2026-11-03.json", {
    usageDate: "2026-11-03",
    updatedAt: "",
    archivedSearch: { requests: 9, credits: 12 },
    deepseek: {
      requests: 3,
      promptTokens: 5,
      completionTokens: 0,
      totalTokens: 5,
      costedRequests: 1,
      minNanoCny: 10,
      maxNanoCny: 20,
    },
  });
  const legacyOnly = await getStoredProviderUsage("2026-11-03", store);
  assert.deepEqual(Object.keys(legacyOnly).sort(), ["deepseek", "updatedAt", "usageDate"]);
  assert.equal(legacyOnly.deepseek.maxNanoCny, 20);
  await store.setJSON("provider-usage-events/2026-11-03/search.json", {
    archivedSearch: { requests: 1, credits: 1 },
  });
  await store.setJSON("provider-usage-events/2026-11-03/legacy.json", {
    deepseek: { requests: 1 },
  });
  const result = (await getStoredProviderUsage("2026-11-03", store)).deepseek;
  assert.equal(result.requests, 4);
  assert.equal(result.unpricedNanoCny, 300_000_000);
  assert.equal(result.maxNanoCny, 20);
});

test("official tool pricing distinguishes successful results, empty responses, HTTP failures and client aborts", async () => {
  const store = new MemoryLedger();
  for (const [id, status, data] of [
    ["nonempty", 200, { results: [{ title: "x" }] }],
    ["empty", 200, { results: [] }],
    ["failed", 404, { error: {} }],
  ]) {
    await fetchMeteredJson(
      "https://example.test",
      {},
      { ...base, endpoint: "/v1/tools/search", requestKey: id },
      store,
      async () => Response.json(data, { status }),
    );
  }
  const result = (await getStoredProviderUsage("2026-11-03", store)).deepseek;
  assert.equal(result.requests, 3);
  assert.equal(result.costedRequests, 3);
  assert.equal(result.maxNanoCny, 5_000_000);
  assert.equal(result.unpricedNanoCny, 0);
  await recordProviderCall(
    {
      ...base,
      endpoint: "/v1/tools/fetch",
      requestKey: "aborted-tool",
      usage: null,
      outcome: "aborted",
    },
    store,
  );
  assert.equal(
    (await getStoredProviderUsage("2026-11-03", store)).deepseek.unpricedNanoCny,
    100_000_000,
  );
});
