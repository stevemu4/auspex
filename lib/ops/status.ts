import { createHash, timingSafeEqual } from "node:crypto";
import type { ObjectStore } from "../archive/repository.ts";
import type { Run } from "../collection/state.ts";
export const OPS_ROOT = "operations-v1/";
export function validMonitor(auth: string | null, env: NodeJS.ProcessEnv = process.env) {
  const token = env.AUSPEX_MONITOR_TOKEN;
  if (!token || token.length < 32 || /\s/.test(token)) return false;
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(auth || ""), hash("Bearer " + token));
}
export function validHealth(auth: string | null, env: NodeJS.ProcessEnv = process.env) {
  const token = env.AUSPEX_HEALTH_TOKEN;
  if (!token || token.length < 24 || /\s/.test(token)) return false;
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(auth || ""), hash("Bearer " + token));
}
export function runSummary(run: Run) {
  return {
    date: run.date,
    state: run.status,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt || null,
    searches: run.searches,
    analyses: run.analyses,
    images: run.images,
    failures: run.failures,
    budgetBlock: run.budgetBlock || null,
    unresolvedFailures: run.unresolvedFailures ?? null,
  };
}
export type CollectionStatus = ReturnType<typeof runSummary> & { at: string };
export const collectionKey = (date: string) => OPS_ROOT + "collection/" + date + ".json";
/** Healthy 24h, failed 15min, interrupted in-progress 2min. Auth is checked before this function. */
export async function deepCheck(
  blob: ObjectStore,
  probe: () => Promise<unknown>,
  now = Date.now(),
  fresh = false,
) {
  const key = OPS_ROOT + "deep.json";
  const old = await blob.get<{ at: string; ok: boolean; code: string }>(key);
  if (
    old &&
    now - Date.parse(old.at) >= 0 &&
    now - Date.parse(old.at) <
      (old.code === "CHECK_IN_PROGRESS" ? 120000 : fresh ? 30000 : old.ok ? 86400000 : 900000)
  )
    return { ...old, cached: true, ageMs: now - Date.parse(old.at) };
  // An in-progress marker is fail-closed after a crash; never returns healthy without a probe.
  await blob.put(key, { at: new Date(now).toISOString(), ok: false, code: "CHECK_IN_PROGRESS" });
  let result;
  try {
    await probe();
    result = { at: new Date(now).toISOString(), ok: true, code: "OK" };
  } catch (e) {
    result = {
      at: new Date(now).toISOString(),
      ok: false,
      code:
        e instanceof Error && e.message === "DATABASE_RESOURCE_ISOLATED"
          ? e.message
          : "DATABASE_UNAVAILABLE",
    };
  }
  await blob.put(key, result);
  return { ...result, cached: false, ageMs: 0 };
}

export function credentialExpiries(env: Record<string, string | undefined> = process.env) {
  return [
    ["cloudbase", "AUSPEX_CLOUDBASE_API_KEY_EXPIRES_AT"],
    ["github-actions", "AUSPEX_GITHUB_ACTIONS_EXPIRES_AT"],
  ].map(([name, key]) => {
    const value = env[key],
      at = Date.parse(value || "");
    return {
      name,
      expiresAt: Number.isFinite(at) ? new Date(at).toISOString() : null,
      nonExpiring: value === "never",
    };
  });
}
