import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectStatus, notify } from "./monitor-core.mjs";
const now = Date.parse("2026-11-02T03:30:00Z");
const good = {
  collection: {
    date: "2026-11-02",
    state: "done",
    finishedAt: new Date(now).toISOString(),
    failures: 0,
  },
  backup: { state: "ok", at: new Date(now).toISOString() },
  quota: { at: new Date(now).toISOString(), used: 1, limit: 100 },
  xhs: { date: "2026-11-02", state: "received" },
};
test("missing, partial and stale execution never pass watchdog", () => {
  assert.deepEqual(inspectStatus(good, now), []);
  assert.ok(
    inspectStatus({ ...good, collection: { ...good.collection, date: "2026-11-01" } }, now).length,
  );
  assert.ok(
    inspectStatus({ ...good, collection: { ...good.collection, state: "partial" } }, now).length,
  );
});
test("manual backup status does not affect the daily watchdog", () => {
  for (const backup of [undefined, { state: "failed" }, { state: "ok", at: "2020-01-01" }]) {
    assert.deepEqual(inspectStatus({ ...good, backup }, now), []);
  }
});
test("quota 50 and 80 percent thresholds", () => {
  for (const n of [50, 80])
    assert.ok(
      inspectStatus({ ...good, quota: { ...good.quota, used: n } }, now).some((x) =>
        x.includes(n + "%"),
      ),
    );
});
test("unconfigured notification is explicit and simulation does not touch production", async () => {
  assert.deepEqual(await notify("模拟故障", {}, () => assert.fail()), { state: "unconfigured" });
  let calls = 0;
  const r = await notify(
    "模拟故障",
    { FEISHU_WEBHOOK: "https://open.feishu.cn/open-apis/bot/v2/hook/fixture" },
    async (_, options) => {
      calls++;
      assert.match(options.body, /模拟故障/);
      return new Response('{"code":0}');
    },
  );
  assert.equal(r.state, "sent");
  assert.equal(calls, 1);
  await assert.rejects(
    notify("x", { FEISHU_WEBHOOK: "https://example.com/hook" }),
    /INVALID_NOTIFICATION_DESTINATION/,
  );
});
