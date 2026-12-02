import type { Run, SourceStatus } from "./state.ts";
import type { Source } from "./sources.ts";
/** Recover sources skipped under an earlier count cap; preserve totals and retries. */
export function resumedSourceRetries(
  run: Run,
  list: (Source & { health?: SourceStatus })[],
  now = Date.now(),
) {
  const retries = [...(run.sourceRetries || [])],
    passed = new Set(run.brandIds.slice(0, run.cursor));
  for (const source of list) {
    if (
      source.enabled &&
      passed.has(source.id) &&
      ["search", "mp_account"].includes(source.kind) &&
      source.health?.state === "budget" &&
      !retries.some((r) => r.id === source.id)
    )
      retries.push({ id: source.id, attempts: 0, nextAt: new Date(now).toISOString() });
  }
  return retries;
}
