import test from "node:test";
import assert from "node:assert/strict";
import { CollectionStore } from "../lib/collection/state.ts";
import {
  enqueue,
  readJob,
  publicJob,
  claimJob,
  cancelJob,
  completeJob,
} from "../lib/archive/xhs-manual.ts";
function store() {
  const rows = new Map();
  return new CollectionStore(
    {
      get: async (k) => rows.get(k) ?? null,
      list: async (p) => [...rows.keys()].filter((k) => k.startsWith(p)),
      put: async (k, v, create) => {
        if (create && rows.has(k)) throw Error("exists");
        rows.set(k, v);
      },
    },
    "owner",
  );
}
const stats = {
  accountsChecked: 13,
  totalAccounts: 13,
  newNotes: 0,
  pushed: 0,
  pending: 0,
  error: null,
  detailsLimited: false,
};
test("concurrent admin taps and worker claims can start just one manual scan", async () => {
  const s = store(),
    now = Date.now();
  const tries = await Promise.allSettled([enqueue(s, 0, now), enqueue(s, 0, now)]);
  assert.equal(tries.filter((r) => r.status === "fulfilled").length, 1);
  const job = await readJob(s);
  assert.equal((await enqueue(s, 0)).id, job.id);
  const claims = await Promise.allSettled(["first", "second"].map((t) => claimJob(s, job.id, t)));
  assert.equal(claims.filter((r) => r.status === "fulfilled").length, 1);
  const running = await readJob(s);
  assert(!("claim" in publicJob(running)));
  await assert.rejects(completeJob(s, job.id, "wrong", stats), /VERSION_CONFLICT/);
  await completeJob(s, job.id, running.claim, stats);
  await completeJob(s, job.id, running.claim, stats);
  const done = await readJob(s);
  assert.equal(done.status, "done");
  assert.equal(done.version, 3);
  await assert.rejects(enqueue(s, 0), /VERSION_CONFLICT/);
});
test("stale worker results cannot overwrite a replacement; daily limit and login errors remain visible", async () => {
  const s = store(),
    now = Date.now(),
    a = await enqueue(s, 0, now);
  await claimJob(s, a.id, "a", now);
  const old = await readJob(s);
  const later = now + 91 * 60000;
  assert.equal(publicJob(old, later).status, "unconfirmed");
  const b = await enqueue(s, old.version, later);
  await assert.rejects(completeJob(s, a.id, "a", stats), /VERSION_CONFLICT/);
  await claimJob(s, b.id, "b", later);
  await completeJob(s, b.id, "b", { ...stats, detailsLimited: true }, later);
  const partial = await readJob(s);
  assert.equal(partial.status, "partial");
  const c = await enqueue(s, partial.version, later);
  await claimJob(s, c.id, "c", later);
  await assert.rejects(
    completeJob(s, c.id, "c", { ...stats, newNotes: -1 }, later),
    /INVALID_FIELDS/,
  );
  await completeJob(
    s,
    c.id,
    "c",
    { ...stats, accountsChecked: 0, error: "OPENCLI_LOGIN_REQUIRED" },
    later,
  );
  assert.equal((await readJob(s)).status, "failed");
});

test("the selected detail count survives claim, replay and duplicate enqueue", async () => {
  const s = store(),
    first = await enqueue(s, 0, 100, 3);
  assert.equal((await enqueue(s, 0, 101, 12)).detailLimit, 3);
  assert.equal(await claimJob(s, first.id, "worker", 102), 3);
  assert.equal(await claimJob(s, first.id, "worker", 103), 3);
  assert.equal(publicJob(await readJob(s)).detailLimit, 3);
});

test("expired and cancelled queue entries cannot be claimed after a delayed poll", async () => {
  const s = store();
  const first = await enqueue(s, 0, 100);
  const later = 100 + 30 * 60000;
  assert.equal(publicJob(first, later).status, "unconfirmed");
  await assert.rejects(claimJob(s, first.id, "late", later), /VERSION_CONFLICT/);
  const next = await enqueue(s, first.version, later);
  await assert.rejects(cancelJob(s, first.version, later), /VERSION_CONFLICT/);
  const cancelled = await cancelJob(s, next.version, later);
  assert.equal(cancelled.result.code, "CANCELLED_BY_ADMIN");
  await assert.rejects(claimJob(s, next.id, "late", later), /VERSION_CONFLICT/);
  assert.equal((await enqueue(s, cancelled.version, later)).status, "queued");
});
