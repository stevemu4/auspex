// Application service. No coding agent or interactive session is needed.
import fs from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const envFile = process.env.AUSPEX_COLLECTION_ENV || ".env.image-worker";
try {
  process.loadEnvFile(resolve(envFile));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const local = process.argv.includes("--local");
const once = process.argv.includes("--once");
if (!local && (!process.env.AUSPEX_COLLECTION_URL || !process.env.AUSPEX_COLLECTION_TOKEN))
  throw Error("Set collection URL and scoped worker token, or use --local");
// Remote service only needs Node's built-in fetch; no website dependencies on the host.
const FileObjectStore = local ? (await import("../lib/archive/store.ts")).FileObjectStore : null;
const tick = local ? (await import("../lib/collection/engine.ts")).tick : null;
const store = local ? new FileObjectStore(resolve(".archive-preview")) : null;
let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => (stopping = true));
let lock;
if (local) {
  await fs.mkdir(".local-runtime", { recursive: true });
  try {
    lock = await fs.open(".local-runtime/collection.lock", "wx", 0o600);
    await lock.writeFile(String(process.pid));
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    const pid = Number(await fs.readFile(".local-runtime/collection.lock", "utf8"));
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch (err) {
      if (err.code === "ESRCH") alive = false;
      else throw err;
    }
    if (alive) throw Error("COLLECTOR_ALREADY_RUNNING");
    await fs.unlink(".local-runtime/collection.lock");
    lock = await fs.open(".local-runtime/collection.lock", "wx", 0o600);
    await lock.writeFile(String(process.pid));
  }
}
async function remote() {
  const u = new URL(process.env.AUSPEX_COLLECTION_URL);
  if (u.protocol !== "https:") throw Error("HTTPS_REQUIRED");
  const r = await fetch(u, {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + process.env.AUSPEX_COLLECTION_TOKEN },
    signal: AbortSignal.timeout(115000),
  });
  if (!r.ok) throw Error("WORKER_HTTP_" + r.status);
  return r.json();
}
try {
  do {
    let idle = false;
    try {
      const result = local ? await tick(store, "local-preview") : await remote();
      idle = ["idle", "paused", "cooldown", "waiting"].includes(result.state);
      if (!idle || once) console.log(JSON.stringify({ at: new Date().toISOString(), ...result }));
    } catch (e) {
      console.log(
        JSON.stringify({
          at: new Date().toISOString(),
          state: "error",
          code: /^[A-Z0-9_]+$/.test(e.message) ? e.message : "WORKER_FAILURE",
        }),
      );
      if (once) process.exitCode = 1;
    }
    if (once) break;
    for (let i = 0; i < (idle ? 12 : 1) && !stopping; i++)
      await new Promise((r) => setTimeout(r, 5000));
  } while (!stopping);
} finally {
  if (lock) {
    await lock.close();
    await fs.unlink(".local-runtime/collection.lock").catch(() => {});
  }
}
