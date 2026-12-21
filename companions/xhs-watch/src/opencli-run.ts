import {verifiedBatch} from "./source-check.ts";
import { ManualQueue, collectorDisabled } from "./manual-queue.ts";
import { execFile } from "node:child_process";
import { cliFailureCode } from "./opencli-errors.ts";
import { scheduledSkip, canRetryDelivery } from "./opencli-schedule.ts";
import { collectCycle } from "./opencli-cycle.ts";
import { shanghaiDate } from "./time.ts";
import { promisify } from "node:util";
import { mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadConfig } from "./config.ts";
import { Store } from "./store.ts";
import { pushNotes } from "./push.ts";
import { writeReport } from "./report.ts";
const execute = promisify(execFile),
  cfg = loadConfig(),
  args = process.argv.slice(2),
  only = args.includes("--account")
    ? args[args.indexOf("--account") + 1]
    : null;
const executable =
  process.env.XHS_OPENCLI_PATH ||
  "/usr/local/bin/opencli";
async function cli(...args: string[]) {
  try {
    const r = await execute(
      process.execPath,
      [executable, "xiaohongshu", ...args, "-f", "json"],
      { timeout: 60000, maxBuffer: 2_000_000, env: process.env },
    );
    return JSON.parse(r.stdout);
  } catch (e) {
    const code = cliFailureCode(e);
    console.error(
      JSON.stringify({ at: new Date().toISOString(), stage: args[0], code }),
    );
    throw Error(code);
  }
}
async function main() {
  if (collectorDisabled(args.includes("--poll-manual"))) return;
  if (
    cfg.ingestTarget !== "auspex" ||
    new URL(cfg.ingestUrl).origin !== "http://127.0.0.1:39763" ||
    !cfg.ingestToken
  )
    throw Error("AUSPEX_CONFIG_REQUIRED");
  const manual = args.includes("--poll-manual") ? new ManualQueue(cfg) : null;
  const hasReceipt = manual?.hasReceipt();
  let requested = manual && !hasReceipt ? await manual.pollWhenDue() : null;
  if (manual && !requested && !hasReceipt) {
    return;
  }
  await mkdir(cfg.dataDir, { recursive: true });
  const lock = join(cfg.dataDir, "opencli.lock");
  try {
    await mkdir(lock);
  } catch {
    try {
      const pid = Number(await readFile(join(lock, "pid"), "utf8"));
      process.kill(pid, 0);
      throw Error("COLLECTOR_BUSY");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH")
        throw Error("COLLECTOR_BUSY");
      await rm(lock, { recursive: true });
      await mkdir(lock);
    }
  }
  await writeFile(join(lock, "pid"), String(process.pid), { mode: 0o600 });
  try {
    if (manual && hasReceipt) {
      await manual.flush();
      requested = await manual.pollWhenDue();
    }
    const receipt = manual && requested ? await manual.claim(requested) : null;
    if (manual && !receipt) return;
    const store = new Store(join(cfg.dataDir, "xhs.db"));
    const runs = store.runs(40),
      skip = args.includes("--scheduled") ? scheduledSkip(runs) : null;
    const deliveryOnly =
      !!skip &&
      skip !== "BEFORE_WINDOW" &&
      skip !== "RETRY_COOLDOWN" &&
      store.toPush().length > 0 &&
      canRetryDelivery(runs);
    if (skip && !deliveryOnly) {
      store.close();
      console.log(
        JSON.stringify({
          at: new Date().toISOString(),
          backend: "Agent Reach / OpenCLI",
          skipped: skip,
        }),
      );
      return;
    }
    const run = store.startRun(
      manual
        ? "manual-xhs"
        : deliveryOnly
          ? "opencli-delivery"
          : only
            ? "opencli-account"
            : "opencli-full",
      new Date().toISOString(),
    );
    let result: Awaited<ReturnType<typeof collectCycle>> | undefined,
      error: string | null = null;
    try {
      const allowed=async()=>{
          const response = await fetch(cfg.ingestUrl + "/accounts", {
            redirect: "error",
            headers: { Authorization: "Bearer " + cfg.ingestToken },
            signal: AbortSignal.timeout(30000),
          });
          if (!response.ok) throw Error("ACCOUNT_ALLOWLIST_UNAVAILABLE");
          const data = await response.json();
          return data.accounts;
      };
      result = await collectCycle({
        requireProfile:true,
        store,
        capture: !deliveryOnly,
        maxDetails: Math.min(cfg.maxDetailPerDay, 26),
        cli,
        log: (value) => console.log(JSON.stringify(value)),
        push: async (notes) => {const verified=verifiedBatch(store.db,notes,await allowed()); if(!verified.length)return [];return pushNotes(verified, {
            target: "auspex",
            url: cfg.ingestUrl,
            token: cfg.ingestToken,
            log: () => {},
          })},
        loadAccounts: async () => {
          const data={accounts:await allowed()};
          return data.accounts.filter(
            (a: { entityId: string }) =>
              !only || only.split(",").includes(a.entityId),
          );
        },
      });
      error = result.error;
      // Partial manual checks and outbox-only delivery do not claim a full platform check.
      const checked = deliveryOnly
        ? runs.find(
            (r) =>
              r.mode === "opencli-checked" &&
              shanghaiDate(Date.parse(r.startedAt)) ===
                shanghaiDate(Date.now()),
          )
        : undefined;
      if (!only && (!deliveryOnly || checked)) {
        const payload = {
          runId: "opencli-" + run,
          finishedAt: new Date().toISOString(),
          accountsChecked: checked?.accountsOk ?? result.accountsOk,
          totalAccounts: checked?.accountsOk ?? result.totalAccounts,
          newNotes: checked?.newNotes ?? result.newNotes,
          pushed: (checked?.pushed || 0) + result.pushed,
          pending: result.pending,
          error,
        };
        let reported = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(cfg.ingestUrl + "/status", {
              method: "POST",
              redirect: "error",
              headers: {
                Authorization: "Bearer " + cfg.ingestToken,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(payload),
              signal: AbortSignal.timeout(15000),
            });
            await r.arrayBuffer();
            if (r.ok) {
              reported = true;
              break;
            }
            if ([400, 401, 403].includes(r.status)) break;
          } catch {}
          if (attempt < 2) await new Promise((r) => setTimeout(r, 1000));
        }
        if (!reported) error = error || "STATUS_REPORT_FAILED";
        else if (result.complete && !only && !manual)
          store.markRunMode(run, "opencli-checked");
      }
    } finally {
      store.finishRun(run, {
        finishedAt: new Date().toISOString(),
        accountsOk: result?.accountsOk || 0,
        accountsFailed: (result?.skippedNotes || 0) + (error ? 1 : 0),
        newNotes: result?.newNotes || 0,
        pushed: result?.pushed || 0,
        error: error || (!result ? "COLLECTOR_FAILED" : null),
      });
      writeReport(cfg, store);
      store.close();
      if (manual && receipt) {
        const stats = {
          accountsChecked: result?.accountsOk ?? 0,
          totalAccounts: result?.totalAccounts ?? 0,
          newNotes: result?.newNotes ?? 0,
          pushed: result?.pushed ?? 0,
          pending: result?.pending ?? 0,
          detailsLimited: result?.detailsLimited ?? false,
          error: error || (!result ? "COLLECTOR_FAILED" : null),
        };
        await manual.persist({ ...receipt, result: stats });
        await manual.flush();
      }
    }
    console.log(
      JSON.stringify({ backend: "Agent Reach / OpenCLI", ...result, error }),
    );
    if (error) process.exitCode = 1;
  } finally {
    await rm(lock, { recursive: true });
  }
}
main().catch(() => {
  console.error("OPENCLI_COLLECTOR_FAILED");
  process.exitCode = 1;
});
