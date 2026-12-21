import { atomicBlobStore } from "./atomic-blob-store.ts";
import type { ProviderLedgerStore } from "./provider-metering.ts";

export type PlanJob = {
  jobId: string;
  ownerId: string;
  conversationId: string;
  inputHash: string;
  status: "pending" | "running" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  restarts?: number;
};
export const planDataStore = (
  env: Record<string, string | undefined> = process.env,
): ProviderLedgerStore => atomicBlobStore(env);
const options = { type: "json", consistency: "strong" } as const;
export const planJobKey = (owner: string, job: string) => `plan-jobs/${owner}/${job}.json`;
export async function readPlanJob(store: ProviderLedgerStore, owner: string, job: string) {
  return (await store.get(planJobKey(owner, job), options)) as PlanJob | null;
}
export async function savePlanJob(store: ProviderLedgerStore, job: PlanJob) {
  await store.setJSON(planJobKey(job.ownerId, job.jobId), job);
}
/** The same durable mutex covers API restart and Agent execution across workers.
 * 20 minutes exceeds the platform's 1000s hard lifetime. Immutable claims plus
 * conditional creation avoid delete/release races with a later lock owner. */
export async function lockPlanJob(
  store: ProviderLedgerStore,
  owner: string,
  job: string,
  now = Date.now(),
  ttlMs = 1_200_000,
) {
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 1_200_000)
    throw Error("INVALID_LOCK_TTL");
  const prefix = `plan-locks/${owner}/${job}/`;
  if (store.acquireLock) return store.acquireLock(prefix, ttlMs);
  const { blobs } = await store.list({ prefix, consistency: "strong" });
  const keys = blobs
    .map((b) => b.key)
    .filter((k) => /\/\d{10}\.json$/.test(k))
    .sort();
  const last = keys.at(-1);
  if (last) {
    const claim = (await store.get(last, options)) as { until: number } | null;
    if (!claim) throw Error("PLAN_LOCK_UNAVAILABLE");
    if (claim.until > now && !(await store.get(last + ".released", options)))
      throw Error("PLAN_BUSY");
  }
  const version = last ? Number(last.slice(prefix.length, -5)) + 1 : 1;
  const key = prefix + String(version).padStart(10, "0") + ".json";
  try {
    await store.setJSON(
      key,
      { until: now + ttlMs, token: crypto.randomUUID() },
      { onlyIfNew: true },
    );
  } catch {
    throw Error("PLAN_BUSY");
  }
  return async () => {
    await store.setJSON(key + ".released", { at: Date.now() }, { onlyIfNew: true });
  };
}
/** A paid session gets an initial execution and at most two checkpoint resumes.
 * A new conversation requires the quota-charged restart endpoint. */
export async function claimPlanExecution(store: ProviderLedgerStore, job: PlanJob) {
  const prefix = `plan-session-runs/${job.ownerId}/${job.conversationId}/`;
  const { blobs } = await store.list({ prefix, consistency: "strong" });
  const n = blobs.filter((b) => /\/\d+\.json$/.test(b.key)).length + 1;
  if (n > 3) throw Error("PLAN_RESUME_LIMIT");
  await store.setJSON(
    `${prefix}${n}.json`,
    { jobId: job.jobId, at: Date.now() },
    { onlyIfNew: true },
  );
  return n;
}
export async function completePlanJob(store: ProviderLedgerStore, job: PlanJob, content: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  const digest = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
  const key = `plan-completions/${job.ownerId}/${job.conversationId}.json`;
  const old = (await store.get(key, options)) as { digest: string } | null;
  if (old && old.digest !== digest) throw Error("PLAN_RESULT_CONFLICT");
  if (!old)
    await store.setJSON(
      key,
      { jobId: job.jobId, inputHash: job.inputHash, digest, at: Date.now() },
      { onlyIfNew: true },
    );
  await savePlanJob(store, {
    ...job,
    status: "completed",
    updatedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
  });
}

export async function restartPaidPlanJob<Q extends { allowed: boolean; reason?: string }>(
  store: ProviderLedgerStore,
  owner: string,
  jobId: string,
  inputHash: string,
  charge: () => Promise<Q>,
  refund: (quota: Q) => Promise<void>,
  sign: (job: PlanJob) => Promise<string>,
) {
  const release = await lockPlanJob(store, owner, jobId);
  try {
    const existing = await readPlanJob(store, owner, jobId);
    if (!existing || existing.inputHash !== inputHash || existing.status === "completed")
      throw Error("PLAN_NOT_RESTARTABLE");
    const quota = await charge();
    if (!quota.allowed) throw Error(quota.reason || "PLAN_QUOTA_EXHAUSTED");
    const job: PlanJob = {
      ...existing,
      conversationId: "plan_" + crypto.randomUUID().replace(/-/g, "").slice(0, 24),
      status: "pending",
      restarts: (existing.restarts || 0) + 1,
      updatedAt: new Date().toISOString(),
      completedAt: undefined,
    };
    let token: string;
    try {
      token = await sign(job);
    } catch (error) {
      await refund(quota);
      throw error;
    }
    // Do not refund an ambiguous durable write: its session may already exist.
    await savePlanJob(store, job);
    return { job, token };
  } finally {
    await release();
  }
}

/** Retries of a client intent share the execution lock and the original reservation. */
export async function createPaidPlanJob<Q extends { allowed: boolean; reason?: string }>(
  store: ProviderLedgerStore,
  job: PlanJob,
  charge: () => Promise<Q>,
  sign: (job: PlanJob) => Promise<string>,
) {
  const { ownerId, jobId, inputHash } = job;
  const release = await lockPlanJob(store, ownerId, jobId);
  const key = `plan-intents/${ownerId}/${jobId}.json`;
  try {
    const existing = await readPlanJob(store, ownerId, jobId);
    if (existing) {
      if (existing.inputHash !== inputHash) throw Error("PLAN_INPUT_CHANGED");
      return { job: existing, token: await sign(existing), resumed: true };
    }
    const intent = (await store.get(key, options)) as {
      inputHash: string;
      stage: string;
      job: PlanJob;
    } | null;
    if (intent && intent.inputHash !== inputHash) throw Error("PLAN_INPUT_CHANGED");
    if (intent?.stage === "charging") throw Error("PLAN_USAGE_UNKNOWN");
    const next = intent?.job ?? job;
    const token = await sign(next);
    if (intent?.stage !== "reserved") {
      const mark = { inputHash, job: next };
      await store.setJSON(key, { ...mark, stage: "charging" });
      const quota = await charge();
      if (!quota.allowed) {
        await store.setJSON(key, { ...mark, stage: "denied" });
        throw Error(quota.reason || "PLAN_QUOTA_EXHAUSTED");
      }
      await store.setJSON(key, { ...mark, stage: "reserved" });
    }
    await savePlanJob(store, next);
    return { job: next, token, resumed: false };
  } finally {
    await release();
  }
}
