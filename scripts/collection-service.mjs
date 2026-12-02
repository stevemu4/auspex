// macOS application service; independent of Codex and any terminal session.
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const remote = process.argv.includes("--remote");
const label = "cn.auspex.collection." + (remote ? "remote" : "preview");
const file = join(homedir(), "Library/LaunchAgents", label + ".plist");
const domain = "gui/" + process.getuid();
const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const envFile = resolve(
  process.env.AUSPEX_COLLECTION_ENV ||
    join(root, remote ? ".env.collection-remote" : ".env.image-worker"),
);
const log = join(homedir(), "Library/Logs/AUSPEX", label + ".log");
const args = [
  process.execPath,
  "--experimental-strip-types",
  join(root, "scripts/collection-worker.mjs"),
  ...(remote ? [] : ["--local"]),
];
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${args.map((a) => "<string>" + xml(a) + "</string>").join("")}</array>
<key>WorkingDirectory</key><string>${xml(homedir())}</string>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>60</integer>
<key>EnvironmentVariables</key><dict><key>AUSPEX_COLLECTION_ENV</key><string>${xml(envFile)}</string><key>NODE_ENV</key><string>${remote ? "production" : "development"}</string><key>AUSPEX_LOCAL_PREVIEW</key><string>${remote ? "0" : "1"}</string></dict>
<key>StandardOutPath</key><string>${xml(log)}</string>
<key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>`;
if (process.platform !== "darwin") throw Error("Use the documented systemd service on Linux");
if (process.argv.includes("--status")) {
  execFileSync("launchctl", ["print", domain + "/" + label], { stdio: "inherit" });
} else if (process.argv.includes("--remove")) {
  execFileSync("launchctl", ["bootout", domain + "/" + label], { stdio: "inherit" });
  await fs.rename(file, file + ".disabled");
  console.log("已停用服务，配置保留为 .disabled");
} else if (process.argv.includes("--install")) {
  await fs.mkdir(dirname(log), { recursive: true });
  await fs.writeFile(log, "", { flag: "a", mode: 0o600 });
  await fs.mkdir(dirname(file), { recursive: true });
  try {
    await fs.copyFile(file, file + ".backup-" + Date.now());
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  await fs.writeFile(file, plist, { mode: 0o600 });
  try {
    execFileSync("launchctl", ["bootout", domain + "/" + label], { stdio: "ignore" });
  } catch {}
  for (let attempt = 0; ; attempt++) {
    try {
      execFileSync("launchctl", ["bootstrap", domain, file], { stdio: "pipe" });
      break;
    } catch (e) {
      if (attempt >= 9) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  console.log("已安装独立采集服务：" + label);
} else {
  await fs.mkdir(join(root, ".local-runtime"), { recursive: true });
  await fs.writeFile(join(root, ".local-runtime", label + ".plist"), plist, { mode: 0o600 });
  console.log("已生成服务配置；--install 安装，--status 查看，--remove 停用");
}
