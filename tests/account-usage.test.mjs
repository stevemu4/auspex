import assert from "node:assert/strict";
import test from "node:test";
import { accountUsageRollupKey, readAccountUsage } from "../shared/account-usage.ts";
import {
  emptyProviderUsage,
  fetchMeteredJson,
  getStoredProviderUsage,
  providerEventKey,
  recordProviderCall,
} from "../shared/provider-metering.ts";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
const now = Date.parse("2026-11-13T15:00:00+08:00");
const base = {
  provider: "deepseek",
  endpoint: "/chat/completions",
  model: "deepseek-flash",
  startedAt: now,
  requestKey: "call-a",
  outcome: "ok",
  usage: { prompt_tokens: 1000, completion_tokens: 200, prompt_cache_hit_tokens: 0 },
};
const account = (id) => ({ kind: "account", accountId: id, operation: "calendar-insights" });

test("per-account, system and unattributed totals reconcile with the existing ledger including legacy snapshots", async () => {
  const store = new MemoryLedger();
  const legacy = emptyProviderUsage("2026-11-13");
  legacy.deepseek = {
    ...legacy.deepseek,
    requests: 2,
    promptTokens: 20,
    completionTokens: 8,
    totalTokens: 28,
    costedRequests: 1,
    minNanoCny: 1000,
    maxNanoCny: 2000,
    unpricedNanoCny: 100000000,
  };
  await store.setJSON("provider-usage/2026-11-13.json", legacy);
  await recordProviderCall({ ...base, attribution: account("a") }, store);
  await recordProviderCall({ ...base, requestKey: "call-b", attribution: account("b") }, store);
  await recordProviderCall({ ...base, requestKey: "legacy-interactive" }, store);
  await recordProviderCall({ ...base, requestKey: "collection:api:old" }, store);
  await recordProviderCall(
    { ...base, requestKey: "new-system", attribution: { kind: "system", operation: "collection" } },
    store,
  );
  await recordProviderCall(
    { ...base, requestKey: "deleted-user", attribution: account("deleted") },
    store,
  );
  const report = await readAccountUsage(["a", "b"], { days: 1, now }, store);
  assert.equal(report.accounts.a.requests, 1);
  assert.equal(report.accounts.b.requests, 1);
  assert.equal(report.system.requests, 2);
  assert.equal(report.unattributed.requests, 4);
  const global = (await getStoredProviderUsage("2026-11-13", store)).deepseek;
  const totals = [...Object.values(report.accounts), report.system, report.unattributed];
  for (const [field, globalField] of [
    ["requests", "requests"],
    ["input", "promptTokens"],
    ["output", "completionTokens"],
    ["tokens", "totalTokens"],
    ["minNanoCny", "minNanoCny"],
    ["maxNanoCny", "maxNanoCny"],
    ["reservedNanoCny", "unpricedNanoCny"],
  ])
    assert.equal(
      totals.reduce((n, t) => n + t[field], 0),
      global[globalField],
      field,
    );
  assert.deepEqual(report.events, []);
});

test("final events replace preflight intents; orphaned attempts keep account attribution and unknown cost", async () => {
  const store = new MemoryLedger();
  let requests = 0;
  const call = { ...base, attribution: account("a"), spendGateEnabled: false };
  await fetchMeteredJson("https://example.invalid", {}, call, store, async () => {
    requests++;
    return Response.json({ usage: base.usage, choices: [] });
  });
  const orphan = {
    ...call,
    requestKey: "orphan",
    usage: null,
    outcome: "in_flight",
    reservedNanoCny: 90000000,
  };
  const sink = new MemoryLedger();
  const { event } = await recordProviderCall(orphan, sink);
  await store.setJSON(
    (await providerEventKey(orphan)).replace("provider-usage-events/", "provider-call-intents/"),
    event,
  );
  const report = await readAccountUsage(["a"], { days: 1, now, accountId: "a" }, store);
  assert.equal(requests, 1);
  assert.equal(report.accounts.a.requests, 2);
  assert.equal(report.accounts.a.priced, 1);
  assert.equal(report.accounts.a.reservedNanoCny, 90000000);
  const pending = report.events.find((e) => e.outcome === "in_flight");
  assert.equal(pending.minNanoCny, null);
  assert.equal(pending.input, null);
  assert.equal(report.events.length, 2);
  await assert.rejects(
    fetchMeteredJson("https://example.invalid", {}, call, store, async () => {
      requests++;
    }),
    /PROVIDER_CALL_NOT_RESERVED/,
  );
  assert.equal(requests, 1);
});

test("Shanghai periods and paginated details isolate the selected account, without prompt or request identifiers", async () => {
  const store = new MemoryLedger();
  for (let i = 0; i < 53; i++)
    await recordProviderCall(
      { ...base, requestKey: `a-${i}`, startedAt: now - i * 1000, attribution: account("a") },
      store,
    );
  await recordProviderCall({ ...base, requestKey: "b-private", attribution: account("b") }, store);
  await recordProviderCall(
    {
      ...base,
      requestKey: "yesterday",
      startedAt: Date.parse("2026-11-12T23:59:59+08:00"),
      attribution: account("a"),
    },
    store,
  );
  const page1 = await readAccountUsage(["a", "b"], { days: 1, now, accountId: "a" }, store);
  assert.equal(page1.accounts.a.requests, 53);
  assert.equal(page1.events.length, 50);
  assert.equal(page1.hasNext, true);
  assert.equal(page1.events[0].at, now);
  assert.ok(page1.events.every((e) => e.operation === "calendar-insights"));
  assert.doesNotMatch(
    JSON.stringify(page1),
    /requestKey|b-private|usageReported|prompt_tokens|Authorization/,
  );
  const page2 = await readAccountUsage(
    ["a", "b"],
    { days: 1, now, accountId: "a", page: 2 },
    store,
  );
  assert.equal(page2.events.length, 3);
  assert.equal(page2.hasNext, false);
  const week = await readAccountUsage(["a", "b"], { days: 7, now }, store);
  assert.equal(week.accounts.a.requests, 54);
  await assert.rejects(
    readAccountUsage(["a"], { days: 1, accountId: "b", now }, store),
    /ACCOUNT_NOT_FOUND/,
  );
  await assert.rejects(readAccountUsage(["a"], { days: 365, now }, store), /INVALID_USAGE_QUERY/);
});

test("unpriced and legacy event deltas preserve reserves; a missing event fails instead of returning zero", async () => {
  const store = new MemoryLedger();
  await recordProviderCall({ ...base, model: "unknown-model", attribution: account("a") }, store);
  await store.setJSON("provider-usage-events/2026-11-13/old-delta.json", {
    deepseek: { requests: 1 },
  });
  const report = await readAccountUsage(["a"], { days: 1, accountId: "a", now }, store);
  assert.equal(report.accounts.a.priced, 0);
  assert.equal(report.events[0].maxNanoCny, null);
  const global = (await getStoredProviderUsage("2026-11-13", store)).deepseek;
  assert.equal(
    report.accounts.a.reservedNanoCny + report.unattributed.reservedNanoCny,
    global.unpricedNanoCny,
  );
  const broken = {
    get: async () => null,
    list: async ({ prefix }) => ({
      blobs: prefix.startsWith("provider-usage-events/") ? [{ key: prefix + "missing.json" }] : [],
    }),
  };
  await assert.rejects(
    readAccountUsage(["a"], { days: 1, now }, broken),
    /PROVIDER_USAGE_EVENT_UNAVAILABLE/,
  );
});

test("attribution validates IDs and persists only allowed metadata in both intents and final events", async () => {
  const store = new MemoryLedger();
  await assert.rejects(
    recordProviderCall(
      { ...base, attribution: { kind: "account", accountId: undefined, operation: "brief" } },
      store,
    ),
    /INVALID_CALL_ATTRIBUTION/,
  );
  await assert.rejects(
    recordProviderCall(
      { ...base, attribution: { kind: "account", accountId: "a@example.com", operation: "brief" } },
      store,
    ),
    /INVALID_CALL_ATTRIBUTION/,
  );
  await fetchMeteredJson(
    "https://example.invalid",
    {},
    {
      ...base,
      attribution: { ...account("a"), email: "private@example.com", prompt: "secret text" },
      spendGateEnabled: false,
    },
    store,
    async () => Response.json({ usage: base.usage }),
  );
  for (const [key, event] of store.data) {
    if (!key.startsWith("provider-")) continue;
    assert.deepEqual(event.call.attribution, account("a"));
    assert.doesNotMatch(JSON.stringify(event), /private@example|secret text/);
  }
});

test("settled days are served from a monthly rollup; today and settling days always come from the ledger", async () => {
  const store = new MemoryLedger();
  const at = (day, hour = 12) => Date.parse(`2026-11-${day}T${hour}:00:00+08:00`);
  const call = (day, key, attribution) =>
    recordProviderCall({ ...base, startedAt: at(day), requestKey: key, attribution }, store);
  await call("09", "old-a", account("a"));
  await call("09", "old-gone", account("gone"));
  await call("09", "old-system", { kind: "system", operation: "collection" });
  await call("12", "settling-a", account("a"));
  await call("13", "today-a", account("a"));
  const first = await readAccountUsage(["a"], { days: 7, accountId: "a", now }, store);
  assert.equal(first.accounts.a.requests, 3);
  assert.equal(first.system.requests, 1);
  assert.equal(first.unattributed.requests, 1);
  assert.equal(first.events.length, 3);
  const rollup = await store.get(accountUsageRollupKey("2026-11"));
  // Today and the two preceding Shanghai dates are still settling.
  assert.deepEqual(Object.keys(rollup.days).sort(), [
    "2026-11-07",
    "2026-11-08",
    "2026-11-09",
    "2026-11-10",
  ]);
  assert.equal(rollup.days["2026-11-09"].accounts.gone.requests, 1);
  assert.equal(JSON.stringify(rollup).includes("old-a"), false);

  // Count ledger reads: a second report must not re-read the settled days.
  const reads = [];
  const list = store.list.bind(store);
  store.list = (options) => (reads.push(options.prefix), list(options));
  await call("13", "today-b", account("a"));
  const second = await readAccountUsage(["a", "gone"], { days: 7, now }, store);
  assert.equal(second.accounts.a.requests, 4);
  // The same stored day follows the current account list instead of a frozen decision.
  assert.equal(second.accounts.gone.requests, 1);
  assert.equal(second.unattributed.requests, 0);
  assert.deepEqual([...new Set(reads.map((prefix) => prefix.split("/")[1]))].sort(), [
    "2026-11-11",
    "2026-11-12",
    "2026-11-13",
  ]);

  // A late ledger correction is picked up by an explicit refresh, which rewrites the rollup.
  await call("09", "late-a", account("a"));
  assert.equal((await readAccountUsage(["a"], { days: 7, now }, store)).accounts.a.requests, 4);
  const fresh = await readAccountUsage(["a"], { days: 7, now, fresh: true }, store);
  assert.equal(fresh.accounts.a.requests, 5);
  assert.equal((await readAccountUsage(["a"], { days: 7, now }, store)).accounts.a.requests, 5);
});

test("an unreadable, outdated or unwritable rollup falls back to the ledger without changing totals", async () => {
  const store = new MemoryLedger();
  await recordProviderCall(
    { ...base, startedAt: Date.parse("2026-11-09T12:00:00+08:00"), attribution: account("a") },
    store,
  );
  const key = accountUsageRollupKey("2026-11");
  await store.setJSON(key, { v: 0, month: "2026-11", days: { "2026-11-09": {} } });
  assert.equal((await readAccountUsage(["a"], { days: 7, now }, store)).accounts.a.requests, 1);
  const rollup = await store.get(key);
  rollup.days["2026-11-09"].unpricedNanoCny += 1;
  rollup.days["2026-11-09"].accounts.a.requests = 99;
  await store.setJSON(key, rollup);
  assert.equal((await readAccountUsage(["a"], { days: 7, now }, store)).accounts.a.requests, 1);
  const get = store.get.bind(store);
  const setJSON = store.setJSON.bind(store);
  store.get = async (k, o) => {
    if (k === key) throw Error("BLOB_DOWN");
    return get(k, o);
  };
  store.setJSON = async (k, v, o) => {
    if (k === key) throw Error("BLOB_DOWN");
    return setJSON(k, v, o);
  };
  assert.equal((await readAccountUsage(["a"], { days: 7, now }, store)).accounts.a.requests, 1);
});

test("two full Shanghai days elapse after a day ends before its ledger is cached", async () => {
  const store = new MemoryLedger();
  const before = Date.parse("2026-12-02T23:59:59.999+08:00");
  const day = "2026-11-30";
  const key = accountUsageRollupKey("2026-11");
  await readAccountUsage(["a"], { days: 7, now: before }, store);
  assert.equal((await store.get(key)).days[day], undefined);
  await recordProviderCall(
    {
      ...base,
      attribution: account("a"),
      startedAt: Date.parse(day + "T23:59:00+08:00"),
    },
    store,
  );
  assert.equal(
    (await readAccountUsage(["a"], { days: 7, now: before }, store)).accounts.a.requests,
    1,
  );
  await readAccountUsage(["a"], { days: 7, now: before + 1 }, store);
  assert.equal((await store.get(key)).days[day].accounts.a.requests, 1);
});
