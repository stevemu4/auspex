import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
await fs.mkdir(".local-runtime", { recursive: true });
const file = ".local-runtime/collection-service.json";
const isService = (pid) => {
  try {
    return execFileSync("/bin/ps", ["-p", String(pid), "-o", "command="], {
      encoding: "utf8",
    }).includes("scripts/collection-worker.mjs --local");
  } catch {
    return false;
  }
};
const old = JSON.parse(await fs.readFile(file, "utf8").catch(() => "null"));
if (process.argv.includes("--stop")) {
  if (old && isService(old.pid)) {
    process.kill(old.pid, "SIGTERM");
    console.log("已停止独立采集服务");
  } else console.log("服务未运行");
  process.exit();
}
if (old && isService(old.pid)) {
  console.log("独立采集服务已运行");
  process.exit();
}
const log = await fs.open(".local-runtime/collection.log", "a", 0o600);
const p = spawn(
  process.execPath,
  ["--experimental-strip-types", "scripts/collection-worker.mjs", "--local"],
  {
    cwd: process.cwd(),
    detached: true,
    env: { ...process.env, NODE_ENV: "development", AUSPEX_LOCAL_PREVIEW: "1" },
    stdio: ["ignore", log.fd, log.fd],
  },
);
p.unref();
await log.close();
await fs.writeFile(file, JSON.stringify({ pid: p.pid, startedAt: new Date().toISOString() }), {
  mode: 0o600,
});
console.log("已启动独立采集服务；在后台页面开启或暂停每日任务");
