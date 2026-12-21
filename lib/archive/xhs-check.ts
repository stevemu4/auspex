import { withIngestLock } from "./ingest-lock.ts";
import { authenticateXhs } from "./xhs-ingest.ts";
import { dayKey } from "../collection/config.ts";
import type { ObjectStore } from "./repository.ts";
const codes = new Set([
  "OPENCLI_PLATFORM_RESTRICTED",
  "OPENCLI_LOGIN_REQUIRED",
  "OPENCLI_BROWSER_UNAVAILABLE",
  "OPENCLI_TIMEOUT",
  "OPENCLI_FORMAT",
  "OPENCLI_READ_FAILED",
  "INCOMPLETE_NOTES",
  "PUSH_INCOMPLETE",
  "ACCOUNT_ALLOWLIST_UNAVAILABLE",
  "NO_MATCHING_ACCOUNT",
  "COLLECTOR_FAILED",
  "STATUS_REPORT_FAILED",
]);
export function validateXhsCheck(raw: unknown, now = Date.now()) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("INVALID_FIELDS");
  const x = raw as Record<string, unknown>;
  if (typeof x.runId !== "string" || !/^[-a-zA-Z0-9_:T.]{1,100}$/.test(x.runId))
    throw Error("INVALID_FIELDS");
  for (const key of ["accountsChecked", "totalAccounts", "newNotes", "pushed", "pending"])
    if (!Number.isSafeInteger(x[key]) || Number(x[key]) < 0 || Number(x[key]) > 1000)
      throw Error("INVALID_FIELDS");
  const finished = Date.parse(String(x.finishedAt));
  if (
    !Number.isFinite(finished) ||
    finished > now + 300000 ||
    now - finished > 26 * 3600000 ||
    Number(x.accountsChecked) > Number(x.totalAccounts)
  )
    throw Error("INVALID_FIELDS");
  if (x.error !== null && (typeof x.error !== "string" || !codes.has(x.error)))
    throw Error("INVALID_FIELDS");
  const checked =
    Number(x.totalAccounts) > 0 &&
    x.accountsChecked === x.totalAccounts &&
    x.pending === 0 &&
    x.detailsLimited !== true &&
    x.error === null;
  return {
    date: dayKey(new Date(finished)),
    detailsLimited: x.detailsLimited === true,
    dayExhausted: x.dayExhausted === true,
    at: new Date(now).toISOString(),
    finishedAt: new Date(finished).toISOString(),
    runId: x.runId,
    state: checked ? "checked" : x.error && x.error !== "INCOMPLETE_NOTES" ? "error" : "partial",
    accountsChecked: Number(x.accountsChecked),
    totalAccounts: Number(x.totalAccounts),
    newNotes: Number(x.newNotes),
    pushed: Number(x.pushed),
    pending: Number(x.pending),
    code: x.error,
  };
}
export async function recordXhsCheck(
  request: Request,
  store: ObjectStore,
  env: Record<string, string | undefined> = process.env,
  now = Date.now(),
) {
  try {
    authenticateXhs(request, env);
    const raw = await request.text();
    if (raw.length > 8192) throw Error("INVALID_FIELDS");
    const value = validateXhsCheck(JSON.parse(raw), now);
    await withIngestLock(store, "operations-v1/", "xhs-status", async () => {
      async function advance(key: string) {
        const prior = await store.get<typeof value>(key);
        if (!prior || prior.finishedAt < value.finishedAt) await store.put(key, value);
      }
      await advance("operations-v1/xhs-check.json");
      if (value.state === "checked") await advance("operations-v1/xhs-last-ok.json");
    });
    return Response.json({ ok: true, state: value.state });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    const status =
      message === "UNAUTHORIZED"
        ? 401
        : message === "XHS_DISABLED"
          ? 503
          : message === "INVALID_FIELDS" || e instanceof SyntaxError
            ? 400
            : 503;
    return Response.json(
      {
        ok: false,
        code:
          status === 503
            ? "STATUS_REPORT_UNAVAILABLE"
            : status === 401
              ? "UNAUTHORIZED"
              : "INVALID_FIELDS",
      },
      { status },
    );
  }
}
