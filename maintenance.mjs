/** Fixed origin; never logs configuration or Authorization headers. */
export async function maintain(env = process.env, transport = fetch) {
  const token = env.AUSPEX_COLLECTION_TOKEN;
  if (!token || token.length < 32) throw Error("MAINTENANCE_NOT_CONFIGURED");
  const total = { ok: true, coordinationRemoved: 0, sessionsRemoved: 0, more: false, passes: 0 };
  const deadline = Date.now() + 120_000;
  do {
    const response = await transport("https://auspex-ai.cn/api/ops/maintenance", {
      method: "POST",
      redirect: "error",
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(Math.max(1, Math.min(90_000, deadline - Date.now()))),
    });
    if (!response.ok) throw Error("MAINTENANCE_FAILED_" + response.status);
    const result = await response.json();
    if (result.ok !== true) throw Error("MAINTENANCE_FAILED");
    total.coordinationRemoved += Number(result.coordination?.removed) || 0;
    total.sessionsRemoved += Number(result.sessions?.removed) || 0;
    total.more = result.coordination?.more === true;
    total.passes++;
  } while (total.more && total.passes < 10 && Date.now() < deadline);
  return total;
}
if (import.meta.url === new URL(process.argv[1] || "", `file://${process.cwd()}/`).href) {
  maintain()
    .then((result) => console.log(JSON.stringify(result)))
    .catch(() => {
      console.error("MAINTENANCE_FAILED");
      process.exitCode = 1;
    });
}
