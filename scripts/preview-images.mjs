import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
await fs.mkdir(".local-runtime", { recursive: true });
const state = ".local-runtime/service.json";
function isService(pid) {
  try {
    return execFileSync("/bin/ps", ["-p", String(pid), "-o", "command="], {
      encoding: "utf8",
    }).includes("scripts/preview-images.mjs --service");
  } catch {
    return false;
  }
}
if (process.argv.includes("--stop")) {
  try {
    const s = JSON.parse(await fs.readFile(state, "utf8"));
    if (!isService(s.pid)) throw Error("STALE");
    process.kill(s.pid, "SIGTERM");
    console.log("已请求停止本地 AUSPEX 服务");
  } catch {
    console.log("服务未运行");
  }
  process.exit();
}
if (!process.argv.includes("--service")) {
  try {
    const s = JSON.parse(await fs.readFile(state, "utf8"));
    if (!isService(s.pid)) throw Error("STALE");
    process.kill(s.pid, 0);
    console.log("AUSPEX 已运行：http://127.0.0.1:3294/images");
    process.exit();
  } catch {}
  const log = await fs.open(".local-runtime/service.log", "a", 0o600);
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--service"], {
    cwd: process.cwd(),
    detached: true,
    stdio: ["ignore", log.fd, log.fd],
  });
  child.unref();
  await log.close();
  console.log("已启动独立 AUSPEX 服务：http://127.0.0.1:3294/images");
  process.exit();
}
await fs.writeFile(
  state,
  JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
  { mode: 0o600 },
);
let stopping = false;
const children = new Set();
function run(args, name) {
  if (stopping) return;
  const child = spawn(process.execPath, args, {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "development",
      AUSPEX_LOCAL_PREVIEW: "1",
      AUSPEX_PREVIEW_ROLE: "admin",
      WATCHPACK_POLLING: "true",
    },
    stdio: "inherit",
  });
  children.add(child);
  child.on("exit", (code) => {
    children.delete(child);
    console.log(JSON.stringify({ service: name, exitCode: code }));
    if (!stopping) setTimeout(() => run(args, name), 5000);
  });
}
run(
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--webpack",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3294",
  ],
  "web",
);
run(["--experimental-strip-types", "scripts/image-worker.mjs"], "image-worker");
for (const sig of ["SIGTERM", "SIGINT"])
  process.on(sig, () => {
    stopping = true;
    for (const child of children) child.kill("SIGTERM");
    setTimeout(() => {
      for (const child of children) child.kill("SIGKILL");
      process.exit();
    }, 8000);
  });
