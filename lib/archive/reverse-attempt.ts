import { reviewDate, phaseEnd } from "./corrections.ts";
import {
  checkQuotes,
  gradeNewInference,
  type CaseRecord,
  type Inference,
  type Run,
} from "./domain.ts";
import type { BlobCaseRepository } from "./repository.ts";

type Attempt = {
  caseId: string;
  requestId: string;
  inputVersion: number;
  startedAt?: number;
  status: "unknown" | "running" | "result" | "failed";
  run?: Run;
};

/** Persist paid output before merging it. Retrying an already generated attempt
 * only retries the save, never the provider call or account charge. */
export async function recoverableReverse<Q extends { allowed: boolean; reason?: string }>(
  repo: BlobCaseRepository,
  snapshot: CaseRecord,
  requestId: string,
  expectedVersion: number,
  dependencies: {
    model: string;
    generate: (record: CaseRecord) => Promise<Inference[]>;
    charge: () => Promise<Q>;
    refund: (quota: Q) => Promise<void>;
  },
) {
  const key = repo.root + `reverse-attempts/${requestId}.json`;
  let attempt = await repo.store.get<Attempt>(key);
  if (attempt && attempt.caseId !== snapshot.id) throw Error("REQUEST_CONFLICT");
  if (snapshot.runs.some((run) => run.id === requestId)) return snapshot;
  const recoveryKey = repo.root + `reverse-results/${requestId}.json`;
  if (attempt?.status === "running") {
    const backup = await repo.store.get<Attempt>(recoveryKey);
    if (
      backup?.run &&
      backup.caseId === snapshot.id &&
      backup.inputVersion === attempt.inputVersion
    ) {
      await repo.store.put(key, backup);
      attempt = backup;
    } else if (!attempt.startedAt || Date.now() - attempt.startedAt > 20 * 60_000) {
      // A stale marker is not evidence that the provider never billed the request.
      throw Error("REVERSE_RESULT_UNKNOWN");
    }
  }
  if (!attempt) {
    if (snapshot.version !== expectedVersion) throw Error("VERSION_CONFLICT");
    if (snapshot.evidence.length < 3 || !snapshot.facts.some((f) => f.confirmedBy))
      throw Error("REVERSE_NOT_READY");
    const quota = await dependencies.charge();
    if (!quota.allowed) throw Error(quota.reason || "QUOTA_EXCEEDED");
    attempt = {
      caseId: snapshot.id,
      requestId,
      inputVersion: snapshot.version,
      startedAt: Date.now(),
      status: "running",
    };
    try {
      await repo.store.put(key, attempt, true);
    } catch {
      await dependencies.refund(quota);
      throw Error("REVERSE_IN_PROGRESS");
    }
    let run: Run;
    try {
      const inferences = gradeNewInference(
        await dependencies.generate(snapshot),
        snapshot.facts,
        snapshot.evidence,
      );
      run = {
        id: requestId,
        createdAt: new Date().toISOString(),
        model: dependencies.model,
        promptVersion: "archive-five-questions-v1",
        input: snapshot.facts.filter((f) => f.confirmedBy),
        status: "success",
        inferences,
      };
    } catch (error) {
      await repo.store.put(key, { ...attempt, status: "failed" }).catch(() => {});
      await dependencies.refund(quota);
      throw new Error("REVERSE_ATTEMPT_FAILED", { cause: error });
    }
    attempt = { ...attempt, status: "result", run };
    // Separate immutable output from the mutable job receipt. Either write can recover the other.
    await repo.store.put(recoveryKey, attempt, true).catch(() => {});

    try {
      await repo.store.put(key, attempt);
    } catch (error) {
      const saved = await repo.store.get<Attempt>(key);
      if (!saved?.run) {
        const backup = await repo.store.get<Attempt>(recoveryKey);
        if (backup?.run) throw error;
        await repo.store
          .put(key, { ...attempt, run: undefined, status: "unknown" })
          .catch(() => {});
        throw Error("REVERSE_RESULT_UNKNOWN");
      }
      attempt = saved;
    }
  }
  if (attempt.status === "unknown") throw Error("REVERSE_RESULT_UNKNOWN");
  if (!attempt.run)
    throw Error(attempt.status === "failed" ? "REVERSE_ATTEMPT_FAILED" : "REVERSE_IN_PROGRESS");
  for (let retry = 0; retry < 4; retry++) {
    const current = await repo.get(snapshot.id);
    if (!current || current.withdrawnAt) throw Error("NOT_FOUND");
    if (current.runs.some((run) => run.id === requestId)) return current;
    // Keep the original input snapshot, but recheck references against current
    // evidence. Concurrent edits are preserved rather than overwritten.
    current.runs.push({
      ...attempt.run,
      inferences: checkQuotes(attempt.run.inferences, current.facts, current.evidence),
    });
    current.signal ??= { reportPublished: false };
    delete current.signal.reviewedAt;
    current.signal.reviewDueAt = reviewDate(
      current.end || phaseEnd(current.campaign?.events ?? [], current.start),
    );
    try {
      return await repo.save(current, current.version, requestId);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "VERSION_CONFLICT") throw error;
    }
  }
  throw Error("REVERSE_SAVE_PENDING");
}
