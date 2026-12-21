import { randomUUID } from "node:crypto";
import type { CollectionStore } from "../collection/state.ts";
import { validateXhsCheck } from "./xhs-check.ts";

const key = "manual-xhs";
const maxQueueAge = 30 * 60 * 1000;
const maxRunAge = 90 * 60 * 1000;
type Result = Pick<
  ReturnType<typeof validateXhsCheck>,
  "accountsChecked" | "totalAccounts" | "newNotes" | "pushed" | "pending" | "code"
> & { detailsLimited: boolean; dayExhausted?: boolean };
type Job = {
  id: string;
  status: "queued" | "running" | "done" | "partial" | "failed";
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  claim?: string;
  detailLimit?: number;
  result?: Result;
};
type Snapshot = Job & { version: number };
export const readJob = (s: CollectionStore) => s.read<Job>(key);
export function publicJob(job: Snapshot | null, now = Date.now()) {
  if (!job) return null;
  const { id, version, createdAt, startedAt, finishedAt, result } = job;
  const timedOut =
    (job.status === "running" && now - (job.startedAt ?? now) >= maxRunAge) ||
    (job.status === "queued" && now - job.createdAt >= maxQueueAge);
  return {
    id,
    version,
    detailLimit: job.detailLimit,
    createdAt,
    startedAt,
    finishedAt,
    result,
    status: timedOut ? ("unconfirmed" as const) : job.status,
  };
}
export type ManualView = NonNullable<ReturnType<typeof publicJob>>;
export async function enqueue(
  s: CollectionStore,
  version: number,
  now = Date.now(),
  detailLimit?: number,
) {
  const old = await readJob(s);
  const status = publicJob(old, now)?.status;
  if (old && (status === "queued" || status === "running")) return old;
  if ((old?.version ?? 0) !== version) throw Error("VERSION_CONFLICT");
  return s.save<Job>(
    key,
    {
      id: randomUUID(),
      status: "queued",
      createdAt: now,
      ...(detailLimit !== undefined ? { detailLimit } : {}),
    },
    version,
  );
}
export async function cancelJob(s: CollectionStore, version: number, now = Date.now()) {
  const old = await readJob(s);
  if (!old || old.version !== version) throw Error("VERSION_CONFLICT");
  if (old.status !== "queued") throw Error("VERSION_CONFLICT");
  return s.save<Job>(
    key,
    {
      ...old,
      status: "failed",
      finishedAt: now,
      result: {
        accountsChecked: 0,
        totalAccounts: 0,
        newNotes: 0,
        pushed: 0,
        pending: 0,
        code: "CANCELLED_BY_ADMIN",
        detailsLimited: false,
      },
    },
    old.version,
  );
}
export async function claimJob(s: CollectionStore, id: string, claim: string, now = Date.now()) {
  const old = await readJob(s);
  if (!old || old.id !== id) throw Error("VERSION_CONFLICT");
  if (old.status === "running" && old.claim === claim) return old.detailLimit;
  if (publicJob(old, now)?.status !== "queued") throw Error("VERSION_CONFLICT");
  await s.save<Job>(key, { ...old, status: "running", claim, startedAt: now }, old.version);
  return old.detailLimit;
}
export async function completeJob(
  s: CollectionStore,
  id: string,
  claim: string,
  data: unknown,
  now = Date.now(),
) {
  const old = await readJob(s);
  if (!old || old.id !== id || old.claim !== claim) throw Error("VERSION_CONFLICT");
  if (old.status !== "running") return; // A completed receipt can be replayed after a lost response.
  if (
    !data ||
    typeof data !== "object" ||
    !("detailsLimited" in data) ||
    typeof data.detailsLimited !== "boolean"
  )
    throw Error("INVALID_FIELDS");
  const value = validateXhsCheck(
    { ...data, runId: id, finishedAt: new Date(now).toISOString() },
    now,
  );
  const { accountsChecked, totalAccounts, newNotes, pushed, pending, code } = value;
  const status =
    accountsChecked === totalAccounts &&
    totalAccounts > 0 &&
    !code &&
    !pending &&
    !data.detailsLimited
      ? "done"
      : accountsChecked || newNotes || pushed || data.detailsLimited
        ? "partial"
        : "failed";
  await s.save<Job>(
    key,
    {
      ...old,
      status,
      finishedAt: now,
      result: {
        accountsChecked,
        totalAccounts,
        newNotes,
        pushed,
        pending,
        code,
        detailsLimited: data.detailsLimited,
        dayExhausted: value.dayExhausted,
      },
    },
    old.version,
  );
}
