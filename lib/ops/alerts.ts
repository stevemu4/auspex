import type { ObjectStore } from "../archive/repository";
import { dayKey } from "../collection/config.ts";
import { collectionKey, OPS_ROOT } from "./status.ts";
export type OpsAlert = { id: string; level: "error" | "warning"; message: string; href: string };
type Snapshot = {
  accountsChecked?: number;
  totalAccounts?: number;
  pending?: number;
  code?: string;
  at?: string;
  date?: string;
  state?: string;
  finishedAt?: string;
  failures?: number;
  unresolvedFailures?: number | null;
  images?: number;
  used?: number;
  limit?: number;
};
export function deriveAlerts(
  data: {
    collection: Snapshot | null;
    backup: Snapshot | null;
    quota: Snapshot | null;
    xhs: Snapshot | null;
    attempt?: Snapshot | null;
    xhsCheck?: Snapshot | null;
    xhsLastOk?: Snapshot | null;
  },
  now = Date.now(),
): OpsAlert[] {
  const out: OpsAlert[] = [],
    today = dayKey(new Date(now)),
    local = new Date(now + 28800000),
    afterCollection = local.getUTCHours() * 60 + local.getUTCMinutes() >= 11 * 60 + 30;
  const add = (
    id: string,
    message: string,
    level: "error" | "warning" = "warning",
    href = "/admin/collection",
  ) => out.push({ id, message, level, href });
  const failed = data.attempt;
  if (failed?.date === today && failed.state === "error") {
    const code =
      failed.code && /^[A-Z0-9_]{1,70}$/.test(failed.code) ? failed.code : "COLLECTION_FAILED";
    add(
      "collection-error",
      `最近一次采集步骤失败（${code}），已完成进度保留；请检查后继续运行`,
      "error",
    );
  }
  const c = data.collection;
  if ((!c || c.date !== today) && afterCollection)
    add("collection-missing", "今日采集尚无执行记录", "error");
  else if (c?.date === today) {
    if (["partial", "paused"].includes(c.state || ""))
      add(
        "collection-incomplete",
        `今日采集未完整完成；累计 ${c.failures || 0} 次异常，${c.unresolvedFailures == null ? "尚待核对未解决项" : `${c.unresolvedFailures} 项尚未解决`}`,
        "error",
      );
    else if (c.state === "budget_reached")
      add("budget", "今日模型预算已到上限，付费步骤暂停；已保存资料可继续查看");
    else if (afterCollection && ["queued", "running"].includes(c.state || ""))
      add("collection-running", "今日采集仍未结束，请查看运行进度");
    if (c.finishedAt && c.images === 0)
      add("images-empty", "今日自动采集尚未归档图片，手动补录不计入此数");
  }
  // Scheduled cloud backups and CloudBase quota snapshots were retired with the legacy cloud ops repo.
  // Only alert when a live quota snapshot explicitly reports >= 80% utilization.
  const q = data.quota;
  if (
    q &&
    q.at &&
    now - Date.parse(q.at) >= 0 &&
    now - Date.parse(q.at) <= 72 * 3600000 &&
    q.limit &&
    typeof q.used === "number" &&
    q.used / q.limit >= 0.8
  )
    add("quota-high", "云资源额度已达到 80%，请检查用量", "error", "/admin?tab=ops");
  const check = data.xhsCheck?.date === today ? data.xhsCheck : null;
  // Only a recorded complete check is described; with no record the gap is unknown, not zero.
  const okAt = Date.parse(data.xhsLastOk?.finishedAt || data.xhsLastOk?.at || "");
  const okDays = Number.isFinite(okAt) ? Math.floor((now - okAt) / 86400000) : null;
  const lastOk =
    okDays === null
      ? ""
      : `；上次完整检查 ${new Date(okAt + 28800000).toISOString().slice(5, 16).replace("T", " ")}（北京时间）`;
  const xhsCodeLabel: Record<string, string> = {
    OPENCLI_LOGIN_REQUIRED: "小红书需要重新登录",
    OPENCLI_SECURITY_CHECK: "触发小红书安全验证",
    OPENCLI_TIMEOUT: "页面读取超时",
    OPENCLI_NOT_FOUND: "未检测到采集进程",
    DAILY_DETAIL_LIMIT_REACHED: "今日详情查看已达上限",
    AUSPEX_PUSH_FAILED: "回传结果到站点失败",
  };
  if (okDays !== null && okDays >= 2 && check?.state !== "checked")
    add(
      "xhs-stale",
      `小红书已 ${okDays} 天没有完整检查${lastOk}；请检查采集服务运行与登录状态`,
      "error",
    );
  if (check?.state === "error") {
    const reason =
      check.code && /^[A-Z_]{1,70}$/.test(check.code)
        ? `（${xhsCodeLabel[check.code] || check.code}）`
        : "";
    add("xhs-error", `小红书检查未完成${reason}；已保存正文会独立重推${lastOk}`, "error");
  } else if (afterCollection && check?.state === "partial")
    add(
      "xhs-partial",
      `小红书已检查 ${check.accountsChecked || 0}/${check.totalAccounts || 0} 个品牌，待投递 ${check.pending || 0} 条${lastOk}`,
    );
  else if (afterCollection && !check && (data.xhs?.date !== today || data.xhs.state !== "received"))
    add("xhs-missing", "今日尚无小红书检查或投递记录；请前往采集看板查看状态" + lastOk);
  return out;
}
export async function readOpsAlerts(store: ObjectStore, now = Date.now()) {
  const [collection, backup, quota, xhs, attempt, xhsCheck, xhsLastOk] = await Promise.all(
    [
      collectionKey(dayKey(new Date(now))),
      OPS_ROOT + "backup.json",
      OPS_ROOT + "quota.json",
      OPS_ROOT + "xhs.json",
      OPS_ROOT + "attempt.json",
      OPS_ROOT + "xhs-check.json",
      OPS_ROOT + "xhs-last-ok.json",
    ].map((k) => store.get<Snapshot>(k)),
  );
  return {
    checkedAt: new Date(now).toISOString(),
    alerts: deriveAlerts({ collection, backup, quota, xhs, attempt, xhsCheck, xhsLastOk }, now),
  };
}
