import { test } from "node:test";
import assert from "node:assert/strict";
import { deepCheck, validMonitor, runSummary } from "../lib/ops/status.ts";
const memory = () => {
  const values = new Map();
  return { get: async (k) => values.get(k) || null, put: async (k, v) => values.set(k, v) };
};
test("monitor uses a separate credential and rejects missing/short tokens", () => {
  assert.equal(validMonitor(null, {}), false);
  assert.equal(validMonitor("Bearer short", { AUSPEX_MONITOR_TOKEN: "short" }), false);
  const token = "fixture".repeat(8);
  assert.equal(validMonitor("Bearer " + token, { AUSPEX_MONITOR_TOKEN: token }), true);
  assert.equal(validMonitor("Bearer wrong", { AUSPEX_MONITOR_TOKEN: token }), false);
});
test("deep probe caches recent checks and retries expired checks", async () => {
  for (const failing of [false, true]) {
    let calls = 0;
    const store = memory();
    const probe = async () => {
      calls++;
      if (failing) throw Error("private upstream error");
    };
    const first = await deepCheck(store, probe, 1000);
    assert.equal(first.ok, !failing);
    const next = await deepCheck(store, probe, 2000);
    assert.equal(next.ageMs, 1000);
    assert.equal(next.cached, true);
    assert.equal(calls, 1);
    assert.ok(!JSON.stringify(next).includes("private"));
    await deepCheck(store, probe, 86402000);
    assert.equal(calls, 2);
  }
});
test("run status excludes article content and tracks original run date", () => {
  const summary = runSummary({
    date: "2026-11-01",
    status: "done",
    startedAt: "x",
    finishedAt: "y",
    searches: 1,
    analyses: 2,
    images: 0,
    failures: 0,
    message: "private title",
    brandIds: ["private"],
  });
  assert.equal(summary.date, "2026-11-01");
  assert.ok(!JSON.stringify(summary).includes("private"));
});

test("balance preflight caches by Beijing day and only blocks explicit exhaustion", async () => {
  const { readBalance, balanceBlock } = await import("../lib/ops/balance.ts");
  const store = memory();
  let calls = 0;
  const now = Date.parse("2026-11-02T15:55:00Z");
  const fetcher = async () => {
    calls++;
    return Response.json({
      is_available: true,
      balance_infos: [{ currency: "CNY", total_balance: "11" }],
    });
  };
  assert.equal(balanceBlock(await readBalance(store, { RBB_KEY: "fixture" }, fetcher, now)), null);
  await readBalance(store, { RBB_KEY: "fixture" }, fetcher, now + 1000);
  assert.equal(calls, 1);
  await readBalance(store, { RBB_KEY: "fixture" }, fetcher, now + 600000);
  assert.equal(calls, 2);
  assert.equal(balanceBlock({ state: "low", available: false }), "DEEPSEEK_BALANCE_EXHAUSTED");
  assert.equal(balanceBlock({ state: "low", available: true }), null);
  assert.equal(balanceBlock({ state: "unavailable" }), null);
  const failed = memory();
  let retries = 0;
  const fail = async () => {
    retries++;
    throw Error("unavailable");
  };
  await readBalance(failed, { RBB_KEY: "fixture" }, fail, now);
  await readBalance(failed, { RBB_KEY: "fixture" }, fail, now + 1000);
  assert.equal(retries, 1);
  await readBalance(failed, { RBB_KEY: "fixture" }, fail, now + 600001);
  assert.equal(retries, 2);
});

test("credential expiry exposes only explicit dates, never credentials", async () => {
  const { credentialExpiries } = await import("../lib/ops/status.ts");
  const data = credentialExpiries({
    AUSPEX_CLOUDBASE_API_KEY: "private",
    AUSPEX_CLOUDBASE_API_KEY_EXPIRES_AT: "2026-11-09T00:00:00Z",
    AUSPEX_GITHUB_ACTIONS_EXPIRES_AT: "2027-11-02T00:00:00Z",
  });
  assert.equal(data[0].expiresAt, "2026-11-09T00:00:00.000Z");
  assert.ok(!JSON.stringify(data).includes("private"));
});
