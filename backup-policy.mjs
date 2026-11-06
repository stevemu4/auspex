export const shanghaiDay = (now) => new Date(now + 8 * 3600000).toISOString().slice(0, 10);
// Leave room for a 45-minute backup before the first 09:40 collection slot.
export function backupGate(now, collection) {
  const local = new Date(now + 8 * 3600000),
    minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (minute >= 8 * 60 + 45 && minute < 11 * 60 + 35) return "COLLECTION_WINDOW";
  if (["queued", "running"].includes(collection?.state)) return "COLLECTION_ACTIVE";
  return null;
}
export function completedToday(status, now) {
  return (
    status?.state === "ok" &&
    Number.isFinite(Date.parse(status.at)) &&
    shanghaiDay(Date.parse(status.at)) === shanghaiDay(now)
  );
}
export async function retrySourceChanges(
  attempt,
  { wait = (ms) => new Promise((r) => setTimeout(r, ms)), onRetry = () => {} } = {},
) {
  for (let n = 1; n <= 3; n++)
    try {
      return await attempt(n);
    } catch (error) {
      if (
        !["SOURCE_CHANGED", "DATABASE_OBJECT_MISSING", "OBJECT_MISSING"].includes(error?.message) ||
        n === 3
      )
        throw error;
      onRetry(n, error.message);
      await wait(n * 60000);
    }
}
