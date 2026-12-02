import test from "node:test";
import assert from "node:assert/strict";
import { deepCheck } from "../lib/ops/status.ts";
import heartbeatModule from "../cloud-scheduler/heartbeat.cjs";
const { heartbeat } = heartbeatModule;
const now = Date.parse("2026-11-03T03:30:00Z"),
  at = new Date(now).toISOString();
test("deep check retries failure after 15min, killed in-progress after 2min, success after 24h", async () => {
  for (const [code, ok, ttl] of [
    ["OK", true, 86400000],
    ["DATABASE_UNAVAILABLE", false, 900000],
    ["CHECK_IN_PROGRESS", false, 120000],
  ]) {
    let old = { at, ok, code },
      calls = 0;
    const store = {
      get: async () => old,
      put: async (_k, v) => {
        old = v;
      },
    };
    assert.equal(
      (
        await deepCheck(
          store,
          async () => {
            calls++;
          },
          now + ttl - 1,
        )
      ).cached,
      true,
    );
    assert.equal(calls, 0);
    assert.equal(
      (
        await deepCheck(
          store,
          async () => {
            calls++;
          },
          now + ttl + 1,
        )
      ).cached,
      false,
    );
    assert.equal(calls, 1);
  }
});
test("heartbeat only sends current-date terminal signal, with no payload, approved hostname, and no redirects", async () => {
  let calls = 0;
  const env = { AUSPEX_HEARTBEAT_URL: "https://hc-ping.com/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" },
    transport = async (url, init) => {
      calls++;
      assert.equal(init.body, undefined);
      assert.equal(init.redirect, "error");
      assert.equal(url.hostname, "hc-ping.com");
      return new Response("OK");
    };
  for (const state of ["done", "partial", "budget_reached"])
    assert.equal(
      (await heartbeat({ state, date: "2026-11-03" }, env, transport, now)).state,
      "sent",
    );
  for (const result of [
    { state: "waiting", date: "2026-11-03" },
    { state: "done", date: "2026-11-02" },
    { state: "done" },
  ])
    assert.equal((await heartbeat(result, env, transport, now)).state, "skipped");
  assert.equal(calls, 3);
  await assert.rejects(
    heartbeat(
      { state: "done", date: "2026-11-03" },
      { AUSPEX_HEARTBEAT_URL: "https://example.com/private" },
      transport,
      now,
    ),
  );
  assert.equal(calls, 3);
});
