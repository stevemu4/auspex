import { getCurrentUser } from "../../../app-auth";
import { isAdminEmail } from "../../../admin-auth";
import { baseArchiveStore } from "../../../../lib/archive/store";
import { readOpsAlerts } from "../../../../lib/ops/alerts";
export const dynamic = "force-dynamic";
export async function GET() {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
  const user = await getCurrentUser();
  if (!user) return reply({ error: "请先登录" }, 401);
  if (!(await isAdminEmail(user.email))) return reply({ error: "需要管理员权限" }, 403);
  try {
    return reply(await readOpsAlerts(baseArchiveStore()));
  } catch {
    return reply({ error: "告警状态暂时无法读取，不能据此认定系统正常" }, 503);
  }
}
