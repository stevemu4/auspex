import test from "node:test";
import assert from "node:assert/strict";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import { fetchMeteredJson } from "../shared/provider-metering.ts";
import { saveSpendSettings, spendSnapshot } from "../shared/spend-budget.ts";
import { mergeHistoryEntries } from "../shared/account-guards.ts";
import { deriveAlerts } from "../lib/ops/alerts.ts";
const startedAt = Date.parse("2026-11-04T03:00:00Z");
const call = (i) => ({
  provider: "deepseek",
  model: "deepseek-flash",
  endpoint: "/chat/completions",
  requestKey: "concurrent-" + i,
  startedAt,
  spendGateEnabled: true,
});
test("eight simultaneous calls cannot overbook the daily budget, including unknown final usage", async () => {
  const store = new MemoryLedger();
  await saveSpendSettings(1, 0, store);
  let paid = 0;
  const outcomes = await Promise.allSettled(
    Array.from({ length: 8 }, (_, i) =>
      fetchMeteredJson(
        "https://api.deepseek.com/chat/completions",
        { body: JSON.stringify({ messages: [], max_tokens: 75000 }) },
        call(i),
        store,
        async () => {
          paid++;
          return Response.json({ choices: [] });
        },
      ),
    ),
  );
  assert.equal(paid, 1);
  assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
  const snapshot = await spendSnapshot(store, startedAt);
  assert(snapshot.spentNanoCny >= 600_000_000 && snapshot.spentNanoCny < 1e9);
});
test("aborted calls retain the full reservation instead of freeing uncertain money", async () => {
  const store = new MemoryLedger();
  await saveSpendSettings(1, 0, store);
  let paid = 0;
  const invoke = (i) =>
    fetchMeteredJson(
      "https://api.deepseek.com/chat/completions",
      { body: JSON.stringify({ messages: [], max_tokens: 75000 }) },
      call(i),
      store,
      async () => {
        paid++;
        throw new DOMException("timed out", "TimeoutError");
      },
    );
  await assert.rejects(invoke(1), /timed out/);
  await assert.rejects(invoke(2), /GLOBAL_SPEND_CAP/);
  assert.equal(paid, 1);
});
test("merging the 31st and 51st plans preserves every earlier plan; oversized batch does not mutate existing history", () => {
  const prior = Array.from({ length: 50 }, (_, i) => ({
    id: String(i),
    createdAt: new Date(i * 1000).toISOString(),
    result: "original",
  }));
  const next = mergeHistoryEntries(prior, [
    { id: "new", createdAt: new Date(999000).toISOString(), result: "new" },
  ]);
  assert.equal(next.length, 51);
  assert(prior.every((p) => next.some((n) => n.id === p.id && n.result === p.result)));
  assert.equal(prior.length, 50);
  assert.throws(
    () =>
      mergeHistoryEntries(prior, [
        { id: "large", createdAt: new Date().toISOString(), result: "x".repeat(5_000_001) },
      ]),
    /HISTORY_CAP/,
  );
  assert.equal(prior.length, 50);
});
test("alerts distinguish healthy backup, historical failures, outstanding collection and missing XHS", () => {
  const now = Date.parse("2026-11-04T08:00Z"),
    at = new Date(now).toISOString();
  const base = {
    collection: {
      date: "2026-11-04",
      state: "done",
      finishedAt: at,
      failures: 15,
      unresolvedFailures: 0,
      images: 3,
    },
    backup: { state: "ok", at },
    quota: { at, used: 1200, limit: 40000 },
    xhs: { date: "2026-11-04", state: "received" },
  };
  assert.deepEqual(deriveAlerts(base, now), []);
  const result = deriveAlerts(
    {
      ...base,
      collection: { ...base.collection, state: "partial", unresolvedFailures: 4, images: 0 },
      xhs: null,
    },
    now,
  );
  assert.deepEqual(
    result.map((x) => x.id),
    ["collection-incomplete", "images-empty", "xhs-missing"],
  );
  assert(!result.some((x) => x.id === "backup"));
});
