import test from "node:test";
import assert from "node:assert/strict";
import { CloudbaseObjectStore } from "../lib/archive/cloudbase-store.ts";
const config = { envId: "test-env", namespace: "isolated", apiKey: "x".repeat(40) };
test("bulk read partitions requests, preserves ordering and duplicates, fixes gateway omissions", async () => {
  let bulk = 0,
    rpc = 0;
  const keys = Array.from({ length: 85 }, (_, n) => `archive-v1/owner/index/c${n}/0001.json`);
  const store = new CloudbaseObjectStore({}, config, async (url, init) => {
    if (init.method === "POST") {
      rpc++;
      const key = JSON.parse(init.body).p_key;
      return Response.json({ payload: JSON.stringify({ key }) });
    }
    bulk++;
    const u = new URL(url);
    assert.equal(u.searchParams.get("namespace"), "eq.isolated");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    const selected = u.searchParams.get("object_key").slice(4, -1).split(",");
    assert.ok(selected.length <= 40);
    return Response.json(
      selected
        .slice(1)
        .reverse()
        .map((key) => ({ object_key: key, payload: { key } })),
    );
  });
  assert.deepEqual(
    await store.getMany([...keys, keys[0]]),
    [...keys, keys[0]].map((key) => ({ key })),
  );
  assert.equal(bulk, 3);
  assert.equal(rpc, 3);
});
test("private plans and accounts are never included in table queries", async () => {
  const calls = [];
  const store = new CloudbaseObjectStore(
    { get: async (k) => (calls.push(k), { private: true }) },
    config,
    async () => {
      throw Error("unexpected cloud read");
    },
  );
  assert.deepEqual(await store.getMany(["users/by-email/a", "archive-v1/owner/plans/x"]), [
    { private: true },
    { private: true },
  ]);
  assert.equal(calls.length, 2);
});
test("bulk response cannot introduce keys outside requested scope or duplicate rows", async () => {
  for (const rows of [
    [{ object_key: "archive-v1/other/a", payload: {} }],
    [
      { object_key: "archive-v1/u/a", payload: {} },
      { object_key: "archive-v1/u/a", payload: {} },
    ],
  ]) {
    const store = new CloudbaseObjectStore({}, config, async () => Response.json(rows));
    await assert.rejects(store.getMany(["archive-v1/u/a"]), /RESPONSE_INVALID/);
  }
});
test("invalid filter characters never reach the gateway and errors fail closed", async () => {
  let sent = 0;
  const store = new CloudbaseObjectStore({}, config, async () => {
    sent++;
    return new Response("{}", { status: 403 });
  });
  await assert.rejects(store.getMany(["archive-v1/u/a,namespace.eq.other"]), /INVALID_KEY/);
  assert.equal(sent, 0);
  await assert.rejects(store.getMany(["archive-v1/u/a"]), /AUTH_FAILED/);
});

import { maintenanceStore } from "../lib/archive/maintenance.ts";
test("production maintenance wrapper preserves batched reads while blocking writes", async () => {
  let calls = 0;
  const base = {
    getMany: async (keys) => {
      calls++;
      return keys.map((key) => ({ key }));
    },
    put: async () => {
      throw Error("WRITE_RAN");
    },
  };
  const wrapped = maintenanceStore(base, { AUSPEX_ARCHIVE_MAINTENANCE: "1" });
  assert.deepEqual(await wrapped.getMany(["a"]), [{ key: "a" }]);
  assert.equal(calls, 1);
  await assert.rejects(wrapped.put("a", {}), /ARCHIVE_MAINTENANCE/);
});
