import test from "node:test";
import assert from "node:assert/strict";
import { CloudbaseObjectStore, cloudbaseConfig } from "../lib/archive/cloudbase-store.ts";
const config = { envId: "isolated-test-env", apiKey: "x".repeat(40), namespace: "preview-test" };
test("database opt-in fails closed on missing or invalid config", () => {
  assert.equal(cloudbaseConfig({}), null);
  assert.equal(cloudbaseConfig({ AUSPEX_DATABASE_BACKEND: "blob" }), null);
  assert.throws(() => cloudbaseConfig({ AUSPEX_DATABASE_BACKEND: "cloudbase" }), /INCOMPLETE/);
  assert.throws(() => cloudbaseConfig({ AUSPEX_DATABASE_BACKEND: "typo" }), /INVALID/);
  assert.throws(
    () =>
      cloudbaseConfig({
        AUSPEX_DATABASE_BACKEND: "cloudbase",
        AUSPEX_CLOUDBASE_ENV_ID: "https://evil",
        AUSPEX_CLOUDBASE_API_KEY: "x".repeat(40),
        AUSPEX_CLOUDBASE_NAMESPACE: "test",
      }),
    /INCOMPLETE/,
  );
});
test("image bytes and unrelated account/private data stay on the original store", async () => {
  const calls = [];
  const base = {
    cacheNamespace: "original",
    get: async (k) => (calls.push(k), { original: true }),
    put: async (k) => {
      calls.push(k);
    },
    list: async (k) => (calls.push(k), []),
    binaryGet: async (k) => (calls.push(k), new Uint8Array([1, 2]).buffer),
    binaryPut: async (k) => {
      calls.push(k);
    },
  };
  const store = new CloudbaseObjectStore(base, config, () => {
    throw Error("RPC_MUST_NOT_RUN");
  });
  await store.get("users/a");
  await store.put("archive-access-v1/versions/1.json", {});
  await store.list("workbench-preview/");
  await store.get("archive-v1/owner/plans/private-plan.json");
  assert.deepEqual([...new Uint8Array(await store.binaryGet("archive-v1/a/image.png"))], [1, 2]);
  await store.binaryPut("archive-v1/a/image.png", new ArrayBuffer(0));
  assert.equal(calls.length, 6);
});
test("cloud failure never falls back or leaks provider details", async () => {
  const fallback = new Proxy(
    {},
    {
      get: () => () => {
        throw Error("FALLBACK_MUST_NOT_RUN");
      },
    },
  );
  const store = new CloudbaseObjectStore(
    fallback,
    config,
    async () => new Response(JSON.stringify({ message: "sensitive detail" }), { status: 503 }),
  );
  await assert.rejects(
    store.put("collection-v1/u/state/1.json", {}, true),
    /^Error: DATABASE_REQUEST_FAILED_503$/,
  );
});
test("conditional insert conflict reaches repository conflict recovery", async () => {
  for (const code of ["23505", "DATABASE_23505"]) {
    let sent;
    const store = new CloudbaseObjectStore({}, config, async (_url, init) => {
      sent = JSON.parse(init.body);
      return new Response(JSON.stringify({ code }), { status: 409 });
    });
    await assert.rejects(store.put("archive-v1/u/a", { z: 1, a: 2 }, true), /PRECONDITION_FAILED/);
    assert.equal(sent.p_payload, '{"z":1,"a":2}');
    assert.equal(sent.p_only_if_new, true);
  }
});
test("isolated database keeps an actionable error without retries or fallback writes", async () => {
  let requests = 0;
  const fallback = new Proxy(
    {},
    {
      get: () => () => {
        throw Error("FALLBACK_MUST_NOT_RUN");
      },
    },
  );
  const store = new CloudbaseObjectStore(fallback, config, async () => {
    requests++;
    return Response.json(
      { code: "DATABASE_RESOURCE_ISOLATED", message: "private provider detail" },
      { status: 402 },
    );
  });
  await assert.rejects(store.get("archive-v1/u/a"), /^Error: DATABASE_RESOURCE_ISOLATED$/);
  await assert.rejects(store.put("archive-v1/u/a", {}), /^Error: DATABASE_RESOURCE_ISOLATED$/);
  assert.equal(requests, 2);
});
test("RPC paging preserves all keys and rejects a stalled cursor", async () => {
  let n = 0;
  const page = Array.from({ length: 200 }, (_, i) => `archive-v1/u/${String(i).padStart(4, "0")}`);
  const store = new CloudbaseObjectStore({}, config, async () =>
    Response.json({ keys: n++ === 0 ? page : ["archive-v1/u/0200"] }),
  );
  assert.equal((await store.list("archive-v1/u/")).length, 201);
  const stalled = new CloudbaseObjectStore({}, config, async () => Response.json({ keys: page }));
  await assert.rejects(stalled.list("archive-v1/u/"), /RESPONSE_INVALID/);
});
test("transient reads retry once; uncertain writes are left to version recovery", async () => {
  let reads = 0,
    writes = 0;
  const store = new CloudbaseObjectStore({}, config, async (_url, init) => {
    const op = JSON.parse(init.body).p_operation;
    if (op === "get") {
      if (reads++ === 0) throw Error("TRANSIENT");
      return Response.json({ payload: '{"z":1,"a":2}' });
    }
    writes++;
    throw Error("REPLY_LOST");
  });
  assert.deepEqual(await store.get("archive-v1/u/a"), { z: 1, a: 2 });
  assert.equal(reads, 2);
  await assert.rejects(store.put("archive-v1/u/a", {}, true), /DATABASE_UNAVAILABLE/);
  assert.equal(writes, 1);
});
test("archive reads share bounded gateway concurrency and release slots on failure", async () => {
  let active = 0,
    peak = 0,
    count = 0;
  const transport = async () => {
    active++;
    peak = Math.max(peak, active);
    const n = ++count;
    await new Promise((r) => setTimeout(r, 2));
    active--;
    return n === 3 ? new Response("{}", { status: 400 }) : Response.json({ payload: "{}" });
  };
  const a = new CloudbaseObjectStore({}, config, transport),
    b = new CloudbaseObjectStore({}, config, transport);
  const values = await Promise.allSettled(
    Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).get("archive-v1/u/" + i)),
  );
  assert.ok(peak <= 8, `peak ${peak}`);
  assert.equal(values.filter((v) => v.status === "fulfilled").length, 39);
  assert.equal(values.filter((v) => v.status === "rejected").length, 1);
  assert.deepEqual(await a.get("archive-v1/u/after"), {});
  assert.equal(active, 0);
});
test("company getMany counts both SQL batches for 41 keys without calling the gateway", async () => {
  const { storeTelemetrySnapshot, resetStoreTelemetry } = await import(
    "../lib/archive/telemetry.ts"
  );
  const { CloudbaseObjectStore } = await import("../lib/archive/cloudbase-store.ts");
  resetStoreTelemetry();
  const batches = [];
  const db = {
    array: (a) => a,
    unsafe: async (_sql, params) => {
      batches.push(params[1].length);
      return [];
    },
  };
  const store = new CloudbaseObjectStore(
    {},
    { company: true, envId: "fixture", apiKey: "", namespace: "fixture" },
    () => assert.fail("no external request"),
    () => db,
  );
  const result = await store.getMany(
    Array.from({ length: 41 }, (_, i) => "collection-v1/test/items/" + i),
  );
  assert.equal(result.length, 41);
  assert.deepEqual(batches, [40, 1]);
  assert.equal(
    Object.values(storeTelemetrySnapshot().operations).reduce((sum, t) => sum + t.calls, 0),
    2,
  );
});
test("AR-11 company health uses the local read path, safe booleans and no gateway fallback", async () => {
  const { companyHealth } = await import("../lib/archive/storage-health.ts");
  let attempts = 0;
  const env = { RBB_KEY: "synthetic", RBB_AGENT_SECRET: "separate" };
  const read = async (key) => {
    attempts++;
    assert.equal(key, "collection-v1/health/probe.json");
    return null;
  };
  const response = await companyHealth({ get: read }, env);
  assert.equal(response.dedicatedSigningSecret, true);
  assert.doesNotMatch(JSON.stringify(response), /synthetic|separate/);
  assert.equal(
    (await companyHealth({ get: read }, { ...env, RBB_AGENT_SECRET: "synthetic" }))
      .dedicatedSigningSecret,
    false,
  );
  await assert.rejects(
    companyHealth(
      {
        get: async () => {
          attempts++;
          throw Error("LOCAL_UNAVAILABLE");
        },
      },
      env,
    ),
    /LOCAL_UNAVAILABLE/,
  );
  assert.equal(attempts, 3);
});
