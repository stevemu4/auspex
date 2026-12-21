import { statSync } from 'node:fs';
import { join } from 'node:path';
import { shanghaiDate } from './time.ts';

// All three company login helpers touch this marker only after check-account succeeds.
export function confirmedAt(dir:string, now:number) {
  try {
    const marker=statSync(join(dir,'company-login-confirmed'));
    if(marker.isFile() && marker.mtimeMs<=now) return marker.mtimeMs;
  } catch { /* No independent confirmation yet. */ }
}
export const slotHours = [10, 15, 19] as const;
export const slotLimit = 30;
export const profileDwellMs = 7_000;

type Run = { startedAt: string; error: string | null };

export function skipSlot(runs: Run[], now: number, authenticatedAt?: number): string | null {
  const day = shanghaiDate(now);
  const localHour = new Date(now + 8 * 3_600_000).getUTCHours();
  const slot = slotHours.findLast(hour => hour <= localHour);
  if (slot === undefined) return 'BEFORE_WINDOW';
  const today = runs.filter(run => shanghaiDate(Date.parse(run.startedAt)) === day);
  const needsAttention = today.some(
    run =>
      run.error?.includes('安全验证') || run.error?.includes('需要登录') &&
      (!authenticatedAt || Date.parse(run.startedAt) > authenticatedAt),
  );
  if (needsAttention) return 'PLATFORM_ATTENTION_REQUIRED';
  const start = Date.parse(day + 'T' + slot + ':00:00+08:00');
  return today.some(run => Date.parse(run.startedAt) >= start) ? 'SLOT_ALREADY_STARTED' : null;
}
