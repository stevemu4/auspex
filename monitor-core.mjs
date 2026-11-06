import { createHmac } from "node:crypto";
export function inspectStatus(status, now = Date.now()) {
  const issues = [],
    today = new Date(now + 28800000).toISOString().slice(0, 10),
    c = status?.collection,
    b = status?.backup,
    q = status?.quota;
  if (!c || c.date !== today) issues.push("今日采集未留下执行记录");
  else if (c.state !== "done" || !c.finishedAt || c.failures)
    issues.push(
      "今日采集未完整完成：" +
        (["paused", "partial", "running", "queued"].includes(c.state) ? c.state : "unknown"),
    );
  if (
    !b ||
    b.state !== "ok" ||
    !Number.isFinite(Date.parse(b.at)) ||
    now - Date.parse(b.at) > 26 * 3600000
  )
    issues.push("备份失败或超过 26 小时未更新");
  if (!q || !Number.isFinite(Date.parse(q.at)) || now - Date.parse(q.at) > 72 * 3600000)
    issues.push("CloudBase 额度数据未接入或已过期");
  else if (Number.isFinite(q.used) && Number.isFinite(q.limit) && q.limit > 0) {
    const pct = (q.used / q.limit) * 100;
    if (pct >= 80) issues.push("CloudBase 额度已达 80%");
    else if (pct >= 50) issues.push("CloudBase 额度已达 50%");
  } else issues.push("CloudBase 额度数据无效");
  if (status?.xhs?.date !== today || status.xhs.state !== "received")
    issues.push("今日未收到小红书投递（不能据此判定 Mac 离线）");
  return issues;
}
export async function notify(text, env = process.env, fetchImpl = fetch) {
  if (!env.FEISHU_WEBHOOK) return { state: "unconfigured" };
  const url = new URL(env.FEISHU_WEBHOOK);
  if (
    url.origin !== "https://open.feishu.cn" ||
    !url.pathname.startsWith("/open-apis/bot/v2/hook/") ||
    url.search
  )
    throw Error("INVALID_NOTIFICATION_DESTINATION");
  const body = { msg_type: "text", content: { text: "AUSPEX 运维\n" + text } };
  if (env.FEISHU_SIGN_SECRET) {
    body.timestamp = String(Math.floor(Date.now() / 1000));
    body.sign = createHmac("sha256", body.timestamp + "\n" + env.FEISHU_SIGN_SECRET)
      .update("")
      .digest("base64");
  }
  const r = await fetchImpl(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error("NOTIFICATION_FAILED");
  const result = await r.json();
  if (result.code !== 0 && result.StatusCode !== 0) throw Error("NOTIFICATION_FAILED");
  return { state: "sent" };
}
