import test from "node:test";
import assert from "node:assert/strict";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import { createAtomicStore } from "../shared/atomic-blob-store.ts";
import { usageLedger } from "../app/usage-ledger.ts";
import { lockPlanJob } from "../shared/plan-execution.ts";
import { recordProviderCall, getStoredProviderUsage } from "../shared/provider-metering.ts";
function setup() {
  const blob = new MemoryLedger();
  blob.setJSON = async (k, v) => {
    blob.data.set(k, structuredClone(v));
  };
  const rows = new Map(),
    db = {
      get: async (k) => rows.get(k) ?? null,
      list: async (p) => [...rows.keys()].filter((k) => k.startsWith(p)),
      put: async (k, v, once) => {
        if (once && rows.has(k)) throw Error("PRECONDITION_FAILED");
        rows.set(k, structuredClone(v));
      },
    };
  return { blob, db, rows, store: createAtomicStore(blob, db) };
}
test("realistic overwrite-only Blob cannot defeat database mutex", async () => {
  const { store, blob, rows } = setup();
  const r = await Promise.allSettled(
    Array.from({ length: 20 }, () => lockPlanJob(store, "owner", "job")),
  );
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(blob.data.size, 0);
  assert.equal(rows.size, 1);
  await r.find((x) => x.status === "fulfilled").value();
  const release = await lockPlanJob(store, "owner", "job");
  await release();
});
test("existing Blob quota survives cutover and new simultaneous claims cannot exceed limit", async () => {
  const { store, blob } = setup(),
    owner = "owner",
    date = "2026-11-03";
  await blob.setJSON(`usage-ledger/${owner}/${date}/claims/000000000001.json`, {
    id: "old",
    reservedAt: date,
  });
  const ledger = usageLedger(store, owner, date);
  const r = await Promise.all(Array.from({ length: 20 }, () => ledger.reserve(3, 0)));
  assert.equal(r.filter((x) => x.allowed).length, 2);
  assert.equal((await ledger.snapshot()).count, 3);
  const old = await store.get(`usage-ledger/${owner}/${date}/claims/000000000001.json`, {
    type: "json",
    consistency: "strong",
  });
  assert.equal(old.id, "old");
});
test("old and new metering events merge, repeats do not overwrite or count twice", async () => {
  const { store, blob } = setup(),
    day = "2026-11-03";
  await blob.setJSON(`provider-usage-events/${day}/old.json`, {
    deepseek: { requests: 1, unpricedNanoCny: 100000000 },
  });
  const call = {
    provider: "deepseek",
    endpoint: "/v1/tools/search",
    model: "deepseek-flash",
    usage: null,
    toolResult: "nonempty",
    startedAt: Date.parse(day + "T00:00Z"),
    requestKey: "test",
    outcome: "ok",
  };
  assert.equal((await recordProviderCall(call, store)).created, true);
  assert.equal((await recordProviderCall(call, store)).created, false);
  const result = await getStoredProviderUsage(day, store);
  assert.equal(result.deepseek.requests, 2);
  assert.equal(result.deepseek.maxNanoCny, 5000000);
  assert.equal(blob.data.size, 1);
  await assert.rejects(
    recordProviderCall({ ...call, toolResult: "empty" }, store),
    /PRECONDITION_FAILED/,
  );
});
test("coordination database failure never falls back to unsafe Blob writes", async () => {
  const { blob } = setup();
  const store = createAtomicStore(blob, {
    get: async () => {
      throw Error("offline");
    },
    put: async () => {
      throw Error("offline");
    },
    list: async () => {
      throw Error("offline");
    },
  });
  await assert.rejects(lockPlanJob(store, "owner", "job"));
  assert.equal(blob.data.size, 0);
});
