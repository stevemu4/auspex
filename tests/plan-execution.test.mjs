import test from "node:test";
import assert from "node:assert/strict";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import {
  lockPlanJob,
  claimPlanExecution,
  completePlanJob,
  savePlanJob,
  readPlanJob,
  restartPaidPlanJob,
} from "../shared/plan-execution.ts";
const job = () => ({
  jobId: "job_test1234567890123",
  ownerId: "user_test123",
  conversationId: "plan_test1234567890123",
  inputHash: "a".repeat(64),
  status: "pending",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});
test("concurrent workers have only one execution lock; release cannot unlock a successor", async () => {
  const store = new MemoryLedger(),
    j = job();
  const a = await Promise.allSettled([
    lockPlanJob(store, j.ownerId, j.jobId),
    lockPlanJob(store, j.ownerId, j.jobId),
  ]);
  assert.equal(a.filter((r) => r.status === "fulfilled").length, 1);
  const release = a.find((r) => r.status === "fulfilled").value;
  await release();
  const next = await lockPlanJob(store, j.ownerId, j.jobId);
  await assert.rejects(release());
  await assert.rejects(lockPlanJob(store, j.ownerId, j.jobId), /BUSY/);
  await next();
});
test("five restarts each consume quota; limit blocks sixth without changing current conversation", async () => {
  const store = new MemoryLedger(),
    j = job();
  await savePlanJob(store, j);
  let count = 0;
  const conversations = new Set();
  const charge = async () => ({ allowed: ++count <= 5 });
  for (let n = 1; n <= 5; n++) {
    const result = await restartPaidPlanJob(
      store,
      j.ownerId,
      j.jobId,
      j.inputHash,
      charge,
      async () => {},
      async () => "ticket",
    );
    assert.equal(result.job.restarts, n);
    conversations.add(result.job.conversationId);
  }
  assert.equal(conversations.size, 5);
  const before = await readPlanJob(store, j.ownerId, j.jobId);
  await assert.rejects(
    restartPaidPlanJob(
      store,
      j.ownerId,
      j.jobId,
      j.inputHash,
      charge,
      async () => {},
      async () => "ticket",
    ),
    /QUOTA/,
  );
  assert.deepEqual(await readPlanJob(store, j.ownerId, j.jobId), before);
});
test("checkpoint resume capped at two, completed jobs cannot restart or change final digest", async () => {
  const store = new MemoryLedger(),
    j = job();
  await savePlanJob(store, j);
  for (let i = 1; i <= 3; i++) assert.equal(await claimPlanExecution(store, j), i);
  await assert.rejects(claimPlanExecution(store, j), /RESUME_LIMIT/);
  await completePlanJob(store, j, '{"sections":[]}');
  assert.equal((await readPlanJob(store, j.ownerId, j.jobId)).status, "completed");
  let charged = 0;
  await assert.rejects(
    restartPaidPlanJob(
      store,
      j.ownerId,
      j.jobId,
      j.inputHash,
      async () => {
        charged++;
        return { allowed: true };
      },
      async () => {},
      async () => "ticket",
    ),
    /NOT_RESTARTABLE/,
  );
  assert.equal(charged, 0);
  await assert.rejects(completePlanJob(store, j, "changed"), /RESULT_CONFLICT/);
});
test("BE-10 create retry after missing job write or response reuses the billed intent", async () => {
  const { createPaidPlanJob } = await import("../shared/plan-execution.ts");
  const store = new MemoryLedger(),
    j = job();
  let calls = 0;
  const run = (input = j) =>
    createPaidPlanJob(
      store,
      input,
      async () => ({ allowed: ++calls === 1 }),
      async () => "token",
    );
  const put = store.setJSON.bind(store);
  store.setJSON = async (k, ...args) => {
    if (k.startsWith("plan-jobs/")) throw Error("disk");
    return put(k, ...args);
  };
  await assert.rejects(run(), /disk/);
  store.setJSON = put;
  assert.equal((await run()).job.conversationId, j.conversationId);
  assert.equal((await run()).resumed, true);
  await assert.rejects(run({ ...j, inputHash: "b".repeat(64) }), /INPUT_CHANGED/);
  assert.equal(calls, 1);
});
