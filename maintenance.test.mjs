import test from "node:test";
import assert from "node:assert/strict";
import { maintain } from "./maintenance.mjs";
test("cleanup uses the fixed origin and configured write token exactly once", async () => {
  let count = 0;
  const result = await maintain(
    { AUSPEX_COLLECTION_TOKEN: "x".repeat(40) },
    async (url, options) => {
      count++;
      assert.equal(url, "https://auspex-ai.cn/api/ops/maintenance");
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer " + "x".repeat(40));
      return Response.json({
        ok: true,
        coordination: { removed: 12, more: false },
        sessions: { removed: 2 },
        privateValue: "must not return",
      });
    },
  );
  assert.equal(count, 1);
  assert.deepEqual(result, {
    ok: true,
    coordinationRemoved: 12,
    sessionsRemoved: 2,
    more: false,
    passes: 1,
  });
});
test("cleanup fails closed without a write token and does not echo upstream errors", async () => {
  await assert.rejects(
    maintain({}, () => {
      throw Error("should not fetch");
    }),
    /MAINTENANCE_NOT_CONFIGURED/,
  );
  await assert.rejects(
    maintain(
      { AUSPEX_COLLECTION_TOKEN: "x".repeat(40) },
      async () => new Response("sensitive", { status: 401 }),
    ),
    { message: "MAINTENANCE_FAILED_401" },
  );
});

test("cleanup drains bounded pages and reports unfinished work without pretending completion", async () => {
  let calls = 0;
  const result = await maintain({ AUSPEX_COLLECTION_TOKEN: "x".repeat(40) }, async () => {
    calls++;
    return Response.json({
      ok: true,
      coordination: { removed: 1000, more: true },
      sessions: { removed: 0 },
    });
  });
  assert.equal(calls, 10);
  assert.equal(result.more, true);
  assert.equal(result.coordinationRemoved, 10000);
  assert.equal(result.passes, 10);
});
