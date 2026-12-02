import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { CloudbaseObjectStore } from "../lib/archive/cloudbase-store.ts";
import { createAtomicStore } from "../shared/atomic-blob-store.ts";
import { getStoredProviderUsage } from "../shared/provider-metering.ts";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
const db = new PGlite();
await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;");
const sql = await readFile(new URL("../scripts/cloudbase-objects.sql", import.meta.url), "utf8");
await db.exec(sql);
after(() => db.close());
const rpc = async (ns, op, key, payload = null, only = false, after = "") => {
  const r = await db.query("SELECT auspex_objects_v1($1,$2,$3,$4,$5,$6) result", [
    op,
    ns,
    key,
    payload === null ? null : JSON.stringify(payload),
    only,
    after,
  ]);
  return r.rows[0].result;
};
const root = "collection-v1/_control/";
const day = "2026-11-06";
const intent = (id) => root + `provider-call-intents/${day}/${id}.json`;
const event = (id) => root + `provider-usage-events/${day}/${id}.json`;
const pending = (amount) => ({ deepseek: { requests: 1, unpricedNanoCny: amount } });
const final = (amount) => ({
  deepseek: { requests: 1, cost: { minNanoCny: amount, maxNanoCny: amount }, unpricedNanoCny: 0 },
});
const blobFallback = {
  get: async () => null,
  put: async () => {},
  list: async () => [],
  binaryGet: async () => null,
  binaryPut: async () => {},
};
function cloud(ns) {
  return new CloudbaseObjectStore(
    blobFallback,
    { envId: "isolated-test", apiKey: "x".repeat(32), namespace: ns },
    async (_url, init) => {
      if (!init.body) {
        const url = new URL(_url),
          keys = url.searchParams.get("object_key").slice(4, -1).split(",");
        const rows = await db.query(
          "SELECT object_key,payload FROM auspex_objects WHERE namespace=$1 AND object_key IN(SELECT json_array_elements_text($2::json))",
          [ns, JSON.stringify(keys)],
        );
        return Response.json(rows.rows);
      }
      const p = JSON.parse(init.body);
      try {
        return Response.json(
          await rpc(
            p.p_namespace,
            p.p_operation,
            p.p_key,
            p.p_payload === null ? null : JSON.parse(p.p_payload),
            p.p_only_if_new,
            p.p_after,
          ),
        );
      } catch (e) {
        return Response.json(
          { code: e.code || "TEST_ERROR" },
          { status: e.code === "23505" ? 409 : 400 },
        );
      }
    },
  );
}

test("latest heads are monotonic, backfill preserves exact source JSON, and reads skip old versions", async () => {
  const ns = "heads";
  const store = cloud(ns),
    prefix = "archive-v1/owner/index/case/";
  await store.put(prefix + "0000000002.json", { id: "case", version: 2, title: "current" });
  await store.put(prefix + "0000000001.json", { id: "case", version: 1, title: "old" });
  assert.equal((await store.latest(prefix)).version, 2);
  assert.deepEqual(
    (await store.latestMany("archive-v1/owner/index/")).map((r) => r.version),
    [2],
  );
  const before = (
    await db.query(
      "SELECT object_key,payload::text payload FROM auspex_objects WHERE namespace=$1 ORDER BY object_key",
      [ns],
    )
  ).rows;
  await db.exec(sql);
  assert.deepEqual(
    (
      await db.query(
        "SELECT object_key,payload::text payload FROM auspex_objects WHERE namespace=$1 ORDER BY object_key",
        [ns],
      )
    ).rows,
    before,
  );
  assert.equal((await store.latest(prefix)).title, "current");
});
test("C-collated range pagination treats underscores and percent signs literally", async () => {
  const ns = "prefix",
    prefix = "archive-v1/owner/_test%/";
  for (let i = 0; i < 205; i++) await rpc(ns, "put", prefix + String(i).padStart(4, "0"), { i });
  await rpc(ns, "put", "archive-v1/owner/XtestZZ/other", { wrong: true });
  const keys = await cloud(ns).list(prefix);
  assert.equal(keys.length, 205);
  assert.equal(keys.at(-1), prefix + "0204");
  const result = await db.query("SELECT auspex_prefix_end($1) upper", [
    "a" + String.fromCodePoint(1114111),
  ]);
  assert.equal(result.rows[0].upper, "b");
});
test("atomic reservation enforces exact cap across concurrent calls and never reuses an ID", async () => {
  const ns = "budget";
  await rpc(ns, "spend_seed", intent(""), { legacyNanoCny: 0 });
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      rpc(ns, "spend_reserve", intent(String(i)), {
        event: pending(500_000_000),
        reserveNanoCny: 500_000_000,
        capNanoCny: 1_000_000_000,
      }),
    ),
  );
  assert.equal(results.filter((r) => !r.error).length, 2);
  assert.equal(results.filter((r) => r.error === "GLOBAL_SPEND_CAP").length, 6);
  assert.equal((await rpc(ns, "spend_snapshot", intent(""))).spentNanoCny, 1_000_000_000);
  await rpc(ns, "put", event("0"), final(5_000_000), true);
  assert.equal((await rpc(ns, "spend_snapshot", intent(""))).spentNanoCny, 505_000_000);
  assert.equal(
    (
      await rpc(ns, "spend_reserve", intent("0"), {
        event: pending(1),
        reserveNanoCny: 1,
        capNanoCny: 1_000_000_000,
      })
    ).error,
    "PROVIDER_CALL_NOT_RESERVED",
  );
  await db.exec(sql);
  assert.equal((await rpc(ns, "spend_snapshot", intent(""))).spentNanoCny, 505_000_000);
});
test("a final event replaces an intent, late intents never overwrite it, and unknown calls stay reserved", async () => {
  const ns = "settle";
  await rpc(ns, "spend_seed", intent(""), { legacyNanoCny: 7 });
  await rpc(ns, "put", event("a"), final(123), true);
  await rpc(ns, "put", intent("a"), pending(900), true);
  await rpc(ns, "put", intent("b"), pending(456), true);
  assert.equal((await rpc(ns, "spend_snapshot", intent(""))).spentNanoCny, 586);
  await rpc(ns, "spend_seed", intent(""), { legacyNanoCny: 0 });
  assert.equal((await rpc(ns, "spend_snapshot", intent(""))).spentNanoCny, 586);
});
test("legacy Blob base usage and SQL event duplicates are reconciled once", async () => {
  const ns = "legacy",
    blob = new MemoryLedger(),
    database = cloud(ns);
  await blob.setJSON("provider-usage/" + day + ".json", {
    usageDate: day,
    deepseek: { requests: 1, costedRequests: 1, maxNanoCny: 10 },
    tavily: { requests: 0, credits: 0 },
  });
  await blob.setJSON(`provider-usage-events/${day}/copied.json`, final(20));
  await database.put(event("copied"), final(20));
  await blob.setJSON(`provider-call-intents/${day}/old-pending.json`, pending(30));
  const store = createAtomicStore(blob, database);
  assert.equal(await store.spendTotal(day), 60);
  assert.equal((await getStoredProviderUsage(day, store)).deepseek.maxNanoCny, 30);
  await database.put(event("new"), final(40));
  assert.equal(await store.spendTotal(day), 100);
});
test("native mutex respects live legacy claims, stale release cannot unlock a successor", async () => {
  const ns = "locks",
    prefix = root + "plan-locks/account/job/",
    oldKey = prefix + "0000000001.json";
  await rpc(ns, "put", oldKey, { until: Date.now() + 60000, token: "old" });
  assert.equal(
    (await rpc(ns, "lock_acquire", prefix, { ttlMs: 30000, token: "new-token-000000000001" }))
      .error,
    "PLAN_BUSY",
  );
  await rpc(ns, "put", oldKey + ".released", { at: Date.now() });
  const got = await rpc(ns, "lock_acquire", prefix, {
    ttlMs: 30000,
    token: "new-token-000000000001",
  });
  assert.ok(got.claimKey.endsWith("0000000002.json"));
  await rpc(ns, "lock_release", prefix, { token: "wrong-token-000000001", claimKey: got.claimKey });
  assert.equal(
    (await rpc(ns, "lock_acquire", prefix, { ttlMs: 30000, token: "next-token-0000000001" })).error,
    "PLAN_BUSY",
  );
  await rpc(ns, "lock_release", prefix, {
    token: "new-token-000000000001",
    claimKey: got.claimKey,
  });
  assert.ok(
    (await rpc(ns, "lock_acquire", prefix, { ttlMs: 30000, token: "next-token-0000000001" }))
      .claimKey,
  );
});
test("native rate slots reject concurrent overflow and preserve old worker claims", async () => {
  const ns = "rates",
    prefix = root + "auth-control/rate/register/123/" + "a".repeat(64) + "/";
  await rpc(ns, "put", prefix + "0.json", { at: Date.now() }, true);
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      rpc(ns, "rate_limit", prefix, { limit: 5, expiresAt: Date.now() + 10000 }),
    ),
  );
  assert.equal(results.filter((r) => r.ok).length, 4);
  assert.equal(results.filter((r) => r.error === "AUTH_RATE_LIMIT").length, 6);
});
test("prune removes only expired coordination, retains live locks, billing and business history", async () => {
  const ns = "prune",
    old = Date.now() - 5 * 86400000;
  const data = [
    [root + "auth-control/rate/login/1/" + "a".repeat(64) + "/0.json", { at: old }],
    [root + "plan-locks/old/job/0000000001.json", { until: old }],
    [root + "plan-locks/live/job/0000000001.json", { until: Date.now() + 60000 }],
    [event("old-bill"), { ...final(3), at: old }],
    ["archive-v1/owner/cases/case/versions/0000000001.json", { id: "case", at: old }],
  ];
  for (const [key, value] of data) await rpc(ns, "put", key, value);
  const result = await rpc(ns, "prune", root);
  assert.equal(result.removed, 2);
  const keys = (
    await db.query("SELECT object_key FROM auspex_objects WHERE namespace=$1", [ns])
  ).rows.map((row) => row.object_key);
  assert.deepEqual(
    keys.sort(),
    data
      .slice(2)
      .map((row) => row[0])
      .sort(),
  );
});
test("image metadata reads just the requested evidence and anon cannot call RPC", async () => {
  const ns = "image",
    prefix = "archive-v1/owner/cases/case/versions/";
  await rpc(ns, "put", prefix + "0000000001.json", {
    id: "case",
    version: 1,
    privateField: "never-return",
    evidence: [
      { id: "a", blobKey: "images/a", sha256: "x" },
      { id: "b", blobKey: "images/b" },
    ],
  });
  const value = await cloud(ns).evidence(prefix, "a");
  assert.deepEqual(value, { version: 1, evidence: { id: "a", blobKey: "images/a", sha256: "x" } });
  assert.equal(await cloud(ns).evidence(prefix, "missing"), null);
  await db.exec("SET ROLE anon");
  try {
    await assert.rejects(rpc(ns, "get", prefix + "0000000001.json"), /permission denied/);
  } finally {
    await db.exec("RESET ROLE");
  }
});

test("old and new workers share the current budget cap during a rolling release", async () => {
  const ns = "rolling-budget",
    prefix = root + "provider-call-intents/" + day + "/";
  await rpc(ns, "spend_seed", prefix, { legacyNanoCny: 0 });
  await rpc(
    ns,
    "put",
    root + "spend-settings-v1/0000000001.json",
    { version: 1, dailySpendCapCny: 1 },
    true,
  );
  await rpc(ns, "put", intent("old-worker"), { schema: 2, ...pending(600000000) }, true);
  const blocked = await rpc(ns, "spend_reserve", intent("new-worker"), {
    reserveNanoCny: 600000000,
    capNanoCny: 1000000000,
    event: { schema: 2, ...pending(600000000) },
  });
  assert.equal(blocked.error, "GLOBAL_SPEND_CAP");
  await assert.rejects(
    rpc(ns, "put", intent("old-worker-race"), { schema: 2, ...pending(600000000) }, true),
    /GLOBAL_SPEND_CAP/,
  );
  assert.equal((await rpc(ns, "spend_snapshot", prefix)).spentNanoCny, 600000000);
  assert.equal((await rpc(ns, "get", intent("old-worker-race"))).payload, null);
  await rpc(ns, "put", event("old-worker"), { schema: 2, ...final(100000000) }, true);
  const success = await rpc(ns, "spend_reserve", intent("new-worker"), {
    reserveNanoCny: 600000000,
    capNanoCny: 1000000000,
    event: { schema: 2, budgetGuarded: true, ...pending(600000000) },
  });
  assert.equal(success.spentNanoCny, 700000000);
});
test("directory pages return current immutable version keys, namespace isolated across two pages", async () => {
  const ns = "directory",
    prefix = "archive-v1/o_a/index/";
  await db.query(
    "INSERT INTO auspex_objects SELECT $1,$2||g::text||'/0000000001.json',json_build_object('brandId','tea','brandName','Tea') FROM generate_series(1,205) g",
    [ns, prefix],
  );
  await rpc(ns, "put", prefix + "2/0000000002.json", { brandId: "coffee", brandName: "Coffee" });
  await rpc(ns, "put", "archive-v1/oXa/index/other/0000000001.json", {
    brandId: "no",
    brandName: "Hidden",
  });
  const rows = await cloud(ns).directoryRows(prefix);
  assert.equal(rows.length, 205);
  assert.equal(new Set(rows.map((r) => r.id)).size, 205);
  assert.deepEqual(
    rows.find((r) => r.id === "2"),
    { id: "2", key: prefix + "2/0000000002.json", brandId: "coffee", brandName: "Coffee" },
  );
  assert.deepEqual(await cloud("unrelated").directoryRows(prefix), []);
});
