import { archiveContext, json, failure } from "../../../../lib/archive/access";
import { SharedArchiveRepository, readSharingPolicy } from "../../../../lib/archive/sharing";
import { companyHealth, storageHealth } from "../../../../lib/archive/storage-health";
import { CloudbaseObjectStore, cloudbaseConfig } from "../../../../lib/archive/cloudbase-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const c = await archiveContext();
    if (!c.admin) throw Error("FORBIDDEN");
    if (new URL(request.url).searchParams.get("probe") === "cloudbase") {
      // Old admin clients still request this URL after the company cutover.
      if (process.env.AUSPEX_DATABASE_BACKEND === "company-postgres") {
        try {
          return json({
            probe: "company-postgres",
            reachable: true,
            ...(await companyHealth(c.store)),
          });
        } catch {
          return json(
            { probe: "company-postgres", reachable: false, code: "DATABASE_PROBE_FAILED" },
            502,
          );
        }
      }
      try {
        const cfg = cloudbaseConfig({ ...process.env, AUSPEX_DATABASE_BACKEND: "cloudbase" });
        if (!cfg) throw Error("DATABASE_CONFIG_INCOMPLETE");
        const db = new CloudbaseObjectStore(c.store, cfg);
        await db.get(`collection-v1/${c.ownerId}/heartbeat.json`);
        const keys = await db.list(`archive-v1/${c.ownerId}/index/`);
        if (keys.length) await db.get(keys[0]);
        const policy = await readSharingPolicy(db);
        const repo = new SharedArchiveRepository(db, c.ownerId, c.user.id, c.canEdit, policy);
        const [cases, brands, preferences, drafts] = await Promise.all([
          repo.list(),
          repo.brands(),
          repo.preferences(),
          repo.pendingJobs(),
        ]);
        return json({
          probe: "cloudbase",
          reachable: true,
          indexEntries: keys.length,
          cases: cases.length,
          brands: brands.length,
          preferences: preferences.compare.length,
          drafts: drafts.length,
          checkedAt: new Date().toISOString(),
        });
      } catch (e) {
        const text = e instanceof Error ? e.message : "";
        return json(
          {
            probe: "cloudbase",
            reachable: false,
            code: /^[A-Z][A-Z_0-9]{1,80}$/.test(text) ? text : "DATABASE_PROBE_FAILED",
            kind: e instanceof Error ? e.name : "Error",
          },
          502,
        );
      }
    }
    const health = storageHealth();
    await c.store.get(`collection-v1/${c.ownerId}/heartbeat.json`);
    return json({ ...health, reachable: true, checkedAt: new Date().toISOString() });
  } catch (e) {
    return failure(e);
  }
}

import { getCurrentUser } from "../../../app-auth";
import { isAdminEmail } from "../../../admin-auth";
import { refreshStoredStorageUsage } from "../../../platform-storage";
import { sameOrigin } from "../../../../lib/archive/access";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
    if (!(await isAdminEmail(user.email)))
      return Response.json({ error: "需要管理员权限" }, { status: 403 });
    const value = await refreshStoredStorageUsage();
    return Response.json(value, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "容量统计暂未完成，请稍后重试" }, { status: 503 });
  }
}
