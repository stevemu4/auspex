import { localUsage, quotaNumber, readUsage, updateLimit } from "../../../../lib/archive/xhs-usage";
import { dayKey } from "../../../../lib/collection/config";
import { archiveContext, failure, json, sameOrigin } from "../../../../lib/archive/access";
import { previewEnabled } from "../../../../lib/archive/store";
import { CollectionStore } from "../../../../lib/collection/state";
import { cancelJob, enqueue, publicJob, readJob } from "../../../../lib/archive/xhs-manual";
export const dynamic = "force-dynamic";
async function adminStore() {
  const c = await archiveContext();
  if (!c.admin) throw Error("FORBIDDEN");
  if (
    !previewEnabled() &&
    (c.ownerId !== process.env.AUSPEX_XHS_OWNER_ID ||
      !process.env.AUSPEX_XHS_INGEST_TOKEN ||
      !process.env.AUSPEX_XHS_ACCOUNTS)
  )
    throw Error("XHS_DISABLED");
  return { store: new CollectionStore(c.store, c.ownerId), owner: c.ownerId };
}
function problem(e: unknown) {
  if (e instanceof Error && e.message === "XHS_DISABLED")
    return json({ error: "小红书采集器尚未绑定到当前资料库" }, 503);
  return failure(e);
}
export async function GET(request: Request) {
  try {
    const { store, owner } = await adminStore();
    const day = new URL(request.url).searchParams.get("day");
    const job = publicJob(await readJob(store));
    const usage =
      process.env.AUSPEX_DATABASE_BACKEND === "company-postgres"
        ? await readUsage(owner, day)
        : null;
    return json({ job, usage });
  } catch (e) {
    return problem(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { store } = await adminStore();
    const body = await request.json().catch(() => null);
    const company = process.env.AUSPEX_DATABASE_BACKEND === "company-postgres";
    if (body?.action === "limit") {
      if (!company) throw Error("XHS_DISABLED");
      updateLimit(body.limit, body.previous);
      return json({ ok: true });
    }
    if (body?.action === "cancel") {
      if (!Number.isSafeInteger(body?.version) || body.version < 0)
        throw Error("INVALID_FIELDS:任务版本号无效");
      return json({ job: publicJob(await cancelJob(store, body.version)) });
    }
    if (!Number.isSafeInteger(body?.version) || body.version < 0) throw Error("INVALID_FIELDS");
    const old = await readJob(store);
    const existing = publicJob(old);
    if (existing?.status === "queued" || existing?.status === "running")
      return json({ job: existing });
    let limit: number | undefined;
    if (company) {
      const today = dayKey();
      const { remaining } = localUsage(today, today);
      limit = body.detailLimit === undefined ? remaining : body.detailLimit;
      if (!quotaNumber(limit) || limit < 1 || limit > remaining)
        return json({ error: "本次数量须在今天剩余的 " + remaining + " 次以内" }, 400);
    }
    return json({ job: publicJob(await enqueue(store, body.version, Date.now(), limit)) });
  } catch (e) {
    if (e instanceof Error && e.message === "VERSION_CONFLICT")
      return json({ error: "任务状态已更新，请刷新后查看" }, 409);
    return problem(e);
  }
}
