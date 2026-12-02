import test from "node:test";
import assert from "node:assert/strict";
import { CloudbaseObjectStore } from "../lib/archive/cloudbase-store.ts";
const cfg = { envId: "env-test", apiKey: "a".repeat(40), namespace: "test" },
  fallback = { cacheNamespace: "test" };
test("a transient gateway refusal is retried with the same authorization", async () => {
  let calls = 0;
  const db = new CloudbaseObjectStore(fallback, cfg, async (_url, init) => {
    assert.equal(init.headers.Authorization, "Bearer " + cfg.apiKey);
    return ++calls === 1
      ? Response.json({ code: "GATEWAY_BUSY" }, { status: 503 })
      : Response.json({ payload: '{"ok":true}' });
  });
  assert.deepEqual(await db.get("collection-v1/o/test"), { ok: true });
  assert.equal(calls, 2);
});
test("writes are never retried; persistent denial is bounded and fails closed without leaking key", async () => {
  let calls = 0;
  const db = new CloudbaseObjectStore(fallback, cfg, async () => {
    calls++;
    return Response.json({ code: "AUTH_DENIED", message: cfg.apiKey }, { status: 403 });
  });
  await assert.rejects(
    db.put("collection-v1/o/test", {}),
    (e) => e.message === "DATABASE_AUTH_FAILED" && !JSON.stringify(e.cause).includes(cfg.apiKey),
  );
  assert.equal(calls, 1);
  await assert.rejects(db.get("collection-v1/o/test"), /DATABASE_AUTH_FAILED/);
  assert.equal(calls, 2);
});
test("batch reads recover from a gateway interruption", async () => {
  let calls = 0;
  const key = "collection-v1/o/test";
  const db = new CloudbaseObjectStore(fallback, cfg, async () =>
    ++calls === 1
      ? Response.json({ code: "GATEWAY_BUSY" }, { status: 502 })
      : Response.json([{ object_key: key, payload: { ok: true } }]),
  );
  assert.deepEqual(await db.getMany([key]), [{ ok: true }]);
  assert.equal(calls, 2);
});
