import { archiveContext, failure, json, sameOrigin } from "../../../../lib/archive/access";
import { previewEnabled } from "../../../../lib/archive/store";
import { CollectionStore } from "../../../../lib/collection/state";
import { enqueue, publicJob, readJob } from "../../../../lib/archive/xhs-manual";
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
  return new CollectionStore(c.store, c.ownerId);
}
function problem(e: unknown) {
  if (e instanceof Error && e.message === "XHS_DISABLED")
    return json({ error: "小红书采集器尚未绑定到当前资料库" }, 503);
  return failure(e);
}
export async function GET() {
  try {
    return json({ job: publicJob(await readJob(await adminStore())) });
  } catch (e) {
    return problem(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const store = await adminStore();
    const body = await request.json().catch(() => null);
    if (!Number.isSafeInteger(body?.version) || body.version < 0) throw Error("INVALID_FIELDS");
    return json({ job: publicJob(await enqueue(store, body.version)) });
  } catch (e) {
    if (e instanceof Error && e.message === "VERSION_CONFLICT")
      return json({ error: "任务状态已更新，请刷新后查看" }, 409);
    return problem(e);
  }
}
