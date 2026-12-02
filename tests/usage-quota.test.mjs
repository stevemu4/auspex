import assert from "node:assert/strict";
import test from "node:test";
import { usageLedger } from "../app/usage-ledger.ts";

function fakeStore({ loseClaim = false, loseRefund = false, writeError = false } = {}) {
  const data = new Map();
  return {
    data,
    async get(key) {
      return data.get(key) ?? null;
    },
    async list({ prefix }) {
      return {
        blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      };
    },
    async setJSON(key, value) {
      if (writeError) throw new Error("storage unavailable");
      if (data.has(key)) throw Object.assign(new Error("exists"), { code: "PRECONDITION_FAILED" });
      data.set(key, structuredClone(value));
      if (loseClaim && key.includes("/claims/")) {
        loseClaim = false;
        throw Object.assign(new Error("write persisted, SDK retry got 412"), {
          code: "PRECONDITION_FAILED",
        });
      }
      if (loseRefund && key.includes("/refunds/")) {
        loseRefund = false;
        throw new Error("refund persisted, response lost");
      }
    },
  };
}

test("60 concurrent reservations honour limit including legacy usage", async () => {
  const store = fakeStore();
  const ledger = usageLedger(store, "test-user", "2026-09-20");
  const results = await Promise.all(Array.from({ length: 60 }, () => ledger.reserve(20, 3)));
  assert.equal(results.filter((x) => x.allowed).length, 17);
  assert.equal((await ledger.snapshot()).count, 17);
});

test("write succeeded but response was lost: one successful reservation charges once", async () => {
  const store = fakeStore({ loseClaim: true });
  const ledger = usageLedger(store, "test-user", "2026-09-20");
  const result = await ledger.reserve(20, 0);
  assert.equal(result.allowed, true);
  assert.equal((await ledger.snapshot()).count, 1);
  assert.equal(store.data.size, 1);
});

test("concurrent refunds are independent; duplicate and late retries never refund newer claims", async () => {
  const ledger = usageLedger(fakeStore({ loseRefund: true }), "test-user", "2026-09-20");
  const a = await ledger.reserve(2, 0),
    b = await ledger.reserve(2, 0);
  await Promise.all([
    ledger.refund(a.reservation),
    ledger.refund(b.reservation),
    ledger.refund(a.reservation),
  ]);
  assert.equal((await ledger.snapshot()).count, 0);
  const c = await ledger.reserve(2, 0);
  await ledger.refund(a.reservation);
  assert.equal((await ledger.snapshot()).count, 1);
  await ledger.refund(c.reservation);
  assert.equal((await ledger.snapshot()).count, 0);
});

test("refund and allocation race preserves capacity and request ownership", async () => {
  const ledger = usageLedger(fakeStore(), "test-user", "2026-09-20");
  const first = await ledger.reserve(3, 0);
  const [results] = await Promise.all([
    Promise.all(Array.from({ length: 35 }, () => ledger.reserve(3, 0))),
    ledger.refund(first.reservation),
  ]);
  const accepted = results.filter((r) => r.allowed);
  assert.equal((await ledger.snapshot()).count, accepted.length);
  assert.ok(accepted.length <= 3);
  await ledger.refund(first.reservation);
  assert.equal((await ledger.snapshot()).count, accepted.length);
});

test("foreign owner/date and wrong reservation cannot be refunded", async () => {
  const store = fakeStore();
  const ledger = usageLedger(store, "test-a", "2026-09-20");
  const { reservation } = await ledger.reserve(2, 0);
  await assert.rejects(usageLedger(store, "test-b", "2026-09-20").refund(reservation), /MISMATCH/);
  await assert.rejects(usageLedger(store, "test-a", "2026-09-21").refund(reservation), /MISMATCH/);
  await assert.rejects(ledger.refund({ ...reservation, id: "another-request" }), /MISMATCH/);
  assert.equal((await ledger.snapshot()).count, 1);
});

test("storage failures fail closed without inventing a successful reservation", async () => {
  const store = fakeStore({ writeError: true });
  await assert.rejects(usageLedger(store, "test-a", "2026-09-20").reserve(2, 0), /unavailable/);
  assert.equal(store.data.size, 0);
});
