import { baseArchiveStore } from "../../../../lib/archive/store";
import {
  validMonitor,
  collectionKey,
  OPS_ROOT,
  credentialExpiries,
} from "../../../../lib/ops/status";
import { dayKey } from "../../../../lib/collection/config";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const reply = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
  if (!validMonitor(request.headers.get("authorization")))
    return reply({ error: "UNAUTHORIZED" }, 401);
  try {
    const store = baseArchiveStore();
    const date = dayKey();
    const [collection, attempt, backup, quota, xhs, xhsCheck] = await Promise.all([
      store.get(collectionKey(date)),
      store.get(OPS_ROOT + "attempt.json"),
      store.get(OPS_ROOT + "backup.json"),
      store.get(OPS_ROOT + "quota.json"),
      store.get(OPS_ROOT + "xhs.json"),
      store.get(OPS_ROOT + "xhs-check.json"),
    ]);
    const history = await Promise.all(
      Array.from({ length: 7 }, (_, i) =>
        store.get(collectionKey(dayKey(new Date(Date.now() - i * 86400000)))),
      ),
    );
    return reply({
      date,
      collection,
      attempt,
      backup,
      quota,
      xhs,
      xhsCheck,
      history,
      credentials: credentialExpiries(),
    });
  } catch {
    return reply({ error: "STATUS_UNAVAILABLE" }, 503);
  }
}
