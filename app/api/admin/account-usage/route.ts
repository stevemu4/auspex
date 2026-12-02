import { getCurrentUser } from "../../../app-auth";
import { isAdminEmail } from "../../../admin-auth";
import { listStoredUsers } from "../../../platform-storage";
import { readAccountUsage } from "../../../../shared/account-usage";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return reply({ error: "请先登录" }, 401);
  if (!(await isAdminEmail(user.email))) return reply({ error: "需要管理员权限" }, 403);
  const params = new URL(request.url).searchParams;
  const days = params.get("days") || "7";
  const page = params.get("page") || "1";
  const accountId = params.get("accountId") || undefined;
  if (
    !["1", "7", "30", "90"].includes(days) ||
    !/^[1-9]\d{0,3}$/.test(page) ||
    (accountId && !/^[a-zA-Z0-9_-]{1,128}$/.test(accountId))
  )
    return reply({ error: "统计范围或账号参数无效" }, 400);
  try {
    const users = await listStoredUsers();
    if (accountId && !users.some((u) => u.id === accountId))
      return reply({ error: "账号不存在" }, 404);
    return reply(
      await readAccountUsage(
        users.map((u) => u.id),
        // refresh=1 recomputes settled days from the ledger and rewrites their rollup.
        {
          days: Number(days),
          page: Number(page),
          accountId,
          ...(params.get("refresh") === "1" ? { fresh: true } : {}),
        },
      ),
    );
  } catch {
    return reply({ error: "账号用量暂时无法读取，请重试；当前无法确认费用和调用量。" }, 503);
  }
}
