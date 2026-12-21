import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { companyDb } from "../../shared/company-postgres.ts";
import { dayKey } from "../collection/config.ts";

const companyFile = () => resolve(process.cwd(), "../jobs/xhs/data/xhs.db");
export function quotaNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
export function usageDay(input: string | null, today: string) {
  const day = input ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today) throw Error("INVALID_FIELDS");
  const parsed = new Date(day + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day)
    throw Error("INVALID_FIELDS");
  return day;
}
export function localUsage(day: string, today: string, file = companyFile()) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=2500; BEGIN");
    const limit = db.prepare("SELECT daily_limit FROM xhs_quota WHERE id=1").get()?.daily_limit;
    if (!quotaNumber(limit)) throw Error("XHS_QUOTA_UNAVAILABLE");
    const count = db.prepare("SELECT count FROM detail_opens WHERE day=?");
    const todayUsed = Number(count.get(today)?.count ?? 0);
    const runs = db
      .prepare(
        `SELECT started_at, finished_at, mode, new_notes, pushed,
      error IS NOT NULL AS failed FROM runs WHERE mode IN ('once','scheduled') AND
      started_at >= ? AND started_at < ? ORDER BY started_at DESC, id DESC`,
      )
      .all(...bounds(day))
      .map((r) => ({
        start: String(r.started_at),
        finish: r.finished_at ? String(r.finished_at) : null,
        manual: r.mode === "once",
        found: Number(r.new_notes),
        pushed: Number(r.pushed),
        failed: Boolean(r.failed),
      }));
    return {
      today,
      day,
      limit,
      todayUsed,
      remaining: Math.max(0, limit - todayUsed),
      used: day === today ? todayUsed : Number(count.get(day)?.count ?? 0),
      runs,
    };
  } finally {
    db.close();
  }
}
function bounds(day: string) {
  const start = Date.parse(day + "T00:00:00+08:00");
  return [new Date(start).toISOString(), new Date(start + 86400000).toISOString()] as const;
}
export async function readUsage(owner: string, input: string | null) {
  const today = dayKey(),
    day = usageDay(input, today);
  const local = localUsage(day, today);
  const [start, end] = bounds(day),
    prefix = "archive-v1/" + owner + "/jobs/xhs-";
  const sql = companyDb();
  const [row] = await sql`SELECT count(*)::int AS n,
    count(*) FILTER (WHERE payload->>'status'='committed' AND payload->>'caseId' IS NOT NULL)::int AS committed FROM auspex_objects
    WHERE namespace='company_stage' AND starts_with(object_key,${prefix})
    AND payload->'evidence'->>'uploadedAt' >= ${start} AND payload->'evidence'->>'uploadedAt' < ${end}`;
  return { ...local, stored: Number(row.n), committed: Number(row.committed) };
}
export type XhsUsage = Awaited<ReturnType<typeof readUsage>>;
export function updateLimit(next: unknown, previous: unknown, file = companyFile()) {
  if (!quotaNumber(next) || !quotaNumber(previous)) throw Error("INVALID_FIELDS");
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout=2500");
    if (
      !db
        .prepare("UPDATE xhs_quota SET daily_limit=? WHERE id=1 AND daily_limit=?")
        .run(next, previous).changes
    )
      throw Error("VERSION_CONFLICT");
  } finally {
    db.close();
  }
}
