"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHandler } = require("./index.js");
const { notify } = require("./notify.cjs");
test("daily function sends one bounded partial alert and keeps the result", async () => {
  const sent = [],
    logs = [],
    result = { state: "incomplete", reason: "TIME_LIMIT", steps: 12 };
  const run = createHandler({
    run: async () => result,
    send: async (m) => {
      sent.push(m);
      return { state: "sent" };
    },
    log: (x) => logs.push(x),
    now: () => Date.parse("2026-11-02T01:54:00Z"),
  });
  assert.deepEqual(await run(), result);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /09:54:00 北京时间/);
  assert.match(sent[0], /TIME_LIMIT/);
});
test("successful, overlapping and out-of-window runs remain quiet", async () => {
  for (const state of ["done", "idle", "busy", "disabled", "outside-window"])
    await createHandler({
      run: async () => ({ state }),
      send: async () => assert.fail("unexpected notification"),
    })();
});
test("notification failure cannot hide or replace the collection error", async () => {
  const error = Error("TICK_TIMEOUT");
  await assert.rejects(
    createHandler({
      run: async () => {
        throw error;
      },
      send: async () => {
        throw Error("DELIVERY_FAILED");
      },
      log: () => {},
    })(),
    (e) => e === error,
  );
});
test("missing webhook is explicit and never sends", async () => {
  assert.deepEqual(await notify("test", {}, async () => assert.fail("unexpected request")), {
    state: "unconfigured",
  });
});
test("webhook checks destination and server acknowledgement", async () => {
  await assert.rejects(
    notify("test", { FEISHU_WEBHOOK: "https://example.com/hook" }, async () =>
      assert.fail("unexpected request"),
    ),
    /INVALID_NOTIFICATION_DESTINATION/,
  );
  let body;
  assert.deepEqual(
    await notify(
      "test",
      {
        FEISHU_WEBHOOK: "https://open.feishu.cn/open-apis/bot/v2/hook/fixture",
        FEISHU_SIGN_SECRET: "fixture",
      },
      async (_u, o) => {
        body = JSON.parse(o.body);
        return new Response('{"code":0}');
      },
    ),
    { state: "sent" },
  );
  assert.ok(body.sign);
  assert.equal(body.content.text, "test");
  await assert.rejects(
    notify(
      "test",
      { FEISHU_WEBHOOK: "https://open.feishu.cn/open-apis/bot/v2/hook/fixture" },
      async () => new Response('{"code":123}'),
    ),
    /NOTIFICATION_FAILED/,
  );
});
