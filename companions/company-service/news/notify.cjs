"use strict";
const { createHmac } = require("node:crypto");
async function notify(message, env = process.env, fetchImpl = globalThis.fetch) {
  if (!env.FEISHU_WEBHOOK) return { state: "unconfigured" };
  const url = new URL(env.FEISHU_WEBHOOK);
  if (
    url.origin !== "https://open.feishu.cn" ||
    !url.pathname.startsWith("/open-apis/bot/v2/hook/") ||
    url.search
  )
    throw Error("INVALID_NOTIFICATION_DESTINATION");
  const body = { msg_type: "text", content: { text: message } };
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
exports.notify = notify;
