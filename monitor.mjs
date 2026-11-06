import { readFile, writeFile } from "node:fs/promises";
import { inspectStatus, notify } from "./monitor-core.mjs";
const env = process.env,
  base = "https://auspex-ai.cn",
  mode = process.argv[2] || "daily";
async function request(path, auth = false) {
  const r = await fetch(base + path, {
    redirect: "error",
    signal: AbortSignal.timeout(45000),
    headers: auth ? { Authorization: "Bearer " + (env.AUSPEX_MONITOR_TOKEN || "") } : {},
  });
  const data = await r.json();
  if (!r.ok) throw Error("CHECK_FAILED");
  return data;
}
const stateFile = env.AUSPEX_MONITOR_STATE || ".monitor-state.json";
let previous = {};
try {
  previous = JSON.parse(await readFile(stateFile, "utf8"));
} catch {}
const issues = [];
let status;
if (mode === "ping") {
  try {
    const data = await request("/api/health/ping");
    if (data.ok !== true || data.service !== "auspex") throw Error();
  } catch {
    issues.push("网站轻量检查失败");
  }
  // Two independent probes per run. No database/auth endpoint in this high-frequency path.
  if (issues.length) {
    await new Promise((r) => setTimeout(r, 10000));
    try {
      const data = await request("/api/health/ping");
      if (data.ok === true && data.service === "auspex") issues.length = 0;
    } catch {}
  }
} else {
  try {
    status = await request("/api/ops/status", true);
    issues.push(...inspectStatus(status));
  } catch {
    issues.push("独立运行状态不可读取");
  }
  try {
    const balance = await request("/api/ops/balance", true);
    if (balance.state === "low") issues.push("DeepSeek 余额不足或低于 10 元，请补充余额");
    else if (balance.state !== "ok") issues.push("DeepSeek 余额检查不可用");
  } catch {
    issues.push("DeepSeek 余额检查失败");
  }
  try {
    const deep = await request("/api/health/deep", true);
    if (deep.ok !== true) throw Error();
  } catch {
    issues.push("云数据库深度检查失败");
  }
}
const signature = JSON.stringify(issues),
  changed = previous.signature !== signature;
let notification = "quiet";
try {
  if (issues.length && (changed || Date.now() - (previous.notifiedAt || 0) > 24 * 3600000))
    notification = (await notify(issues.join("\n"), env)).state;
  else if (!issues.length && previous.signature && previous.signature !== "[]")
    notification = (await notify("服务检查已恢复", env)).state;
  else if (!issues.length && mode === "daily" && new Date(Date.now() + 28800000).getUTCDay() === 1)
    notification = (
      await notify(
        "近七日记录：" +
          (status?.history?.filter((x) => x?.state === "done" && x.finishedAt && !x.failures)
            .length || 0) +
          "/7 日任务完整完成。今日备份及深度检查通过；空缺日期不计成功。",
        env,
      )
    ).state;
} catch {
  notification = "failed";
}
await writeFile(
  stateFile,
  JSON.stringify({
    signature,
    checkedAt: Date.now(),
    notifiedAt: notification === "sent" ? Date.now() : previous.notifiedAt || 0,
  }),
  { mode: 0o600 },
);
console.log(
  JSON.stringify({ mode, state: issues.length ? "attention" : "ok", issues, notification }),
);
if (issues.length || notification === "failed") process.exitCode = 1;
