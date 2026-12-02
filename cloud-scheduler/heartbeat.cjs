"use strict";
/** Optional dead-man heartbeat: no credentials, titles, URLs, logs or body data. */
async function heartbeat(result, env = process.env, fetchImpl = fetch, now = Date.now()) {
  const today = new Date(now + 28800000).toISOString().slice(0, 10);
  if (!["done", "partial", "budget_reached"].includes(result?.state) || result.date !== today)
    return { state: "skipped" };
  if (!env.AUSPEX_HEARTBEAT_URL) return { state: "unconfigured" };
  const u = new URL(env.AUSPEX_HEARTBEAT_URL);
  if (
    u.origin !== "https://hc-ping.com" ||
    !/^\/[a-f0-9-]{36}$/.test(u.pathname) ||
    u.search ||
    u.hash
  )
    throw Error("HEARTBEAT_DESTINATION_INVALID");
  const r = await fetchImpl(u, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { "User-Agent": "AUSPEX-heartbeat" },
  });
  await r.body?.cancel();
  if (!r.ok) throw Error("HEARTBEAT_FAILED");
  return { state: "sent" };
}
module.exports = { heartbeat };
