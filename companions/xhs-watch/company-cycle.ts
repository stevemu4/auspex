import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, parseAccounts } from "./src/config.ts";
import { ManualQueue, collectorDisabled } from "./src/manual-queue.ts";
import { confirmedAt, skipSlot, slotLimit, profileDwellMs } from "./src/company-slots.ts";
import { Store } from "./src/store.ts";
import { runOnce } from "./src/run.ts";
import { shanghaiDate } from "./src/time.ts";

function reportCode(message: string | null) {
  if (!message) return null;
  if (message.includes("需要登录")) return "OPENCLI_LOGIN_REQUIRED";
  if (message.includes("安全验证")) return "OPENCLI_PLATFORM_RESTRICTED";
  if (message.includes("BROWSER")) return "OPENCLI_BROWSER_UNAVAILABLE";
  return "COLLECTOR_FAILED";
}

async function main(mode: string) {
  if (!["manual", "scheduled", "check"].includes(mode)) throw Error("UNKNOWN_MODE");
  if (collectorDisabled(mode === "manual")) return;
  const cfg = loadConfig();
  if (cfg.ingestUrl !== "http://127.0.0.1:39763/api/ingest/xhs" || !cfg.ingestToken)
    throw Error("COMPANY_CONFIG_REQUIRED");

  const headers = { Authorization: "Bearer " + cfg.ingestToken, "Content-Type": "application/json" };
  const options = { headers, redirect: "error" as const };
  const queue = new ManualQueue(cfg);
  if (mode === "manual") await queue.flush();
  const id = mode === "manual" ? await queue.pollWhenDue() : null;
  if (mode === "manual" && !id) return;
  const response = await fetch(cfg.ingestUrl + "/accounts", { ...options, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error("ACCOUNT_ALLOWLIST_UNAVAILABLE");
  cfg.accounts = parseAccounts(JSON.stringify((await response.json()).accounts), ["www.xiaohongshu.com"]);
  if (!cfg.accounts.length || cfg.accounts.some(a => !/^https:\/\/www\.xiaohongshu\.com\/user\/profile\/[a-f0-9]{24}$/.test(a.profileUrl)))
    throw Error("INVALID_ACCOUNT_LIST");
  if (mode === "check") {
    console.log("Company worker configuration OK; authorized brand accounts:", cfg.accounts.length);
    return;
  }

  const store = new Store(join(cfg.dataDir, "xhs.db"), cfg.maxDetailPerDay);
  try {
    if (mode === "scheduled") {
      const now = Date.now();
      const since = new Date(shanghaiDate(now) + "T00:00:00+08:00").toISOString();
      let authenticatedAt = confirmedAt(cfg.dataDir, now);
      try {
        const health = JSON.parse(readFileSync(join(cfg.dataDir, "session-health.json"), "utf8"));
        if (health?.state === "authenticated" && health?.manualLogin === true && typeof health.checkedAt === "string") {
          const ts = Date.parse(health.checkedAt);
          if (Number.isFinite(ts) && ts<=now) authenticatedAt = Math.max(ts,authenticatedAt??0);
        }
      } catch {
        /* session health file is optional */
      }
      const reason = skipSlot(store.scheduledSince(since), now, authenticatedAt);
      if (reason) { console.log("Skipping scheduled collection:", reason); return; }
    }
    const receipt = id ? await queue.claim(id) : null;
    if (id && !receipt) return;
    const result = await runOnce({ ...cfg, jitterMinutes: 0 }, { scheduled: mode === "scheduled", headless: false, profileDwellMs, detailLimit: mode === "scheduled" ? slotLimit : receipt?.detailLimit });
    const dayExhausted = store.detailOpens(shanghaiDate(Date.now())) >= store.dailyDetailLimit(cfg.maxDetailPerDay);
    const detailsLimited = result.detailsLimited || dayExhausted;
    const stats = {
      accountsChecked: result.accountsOk, totalAccounts: cfg.accounts.length,
      newNotes: result.newNotes.length, pushed: result.pushed, pending: store.toPush().length,
      detailsLimited, dayExhausted, error: reportCode(result.error) || (result.accountsFailed || detailsLimited ? "INCOMPLETE_NOTES" : null)
    };
    if (receipt) {
      await queue.persist({ ...receipt, result: stats });
      await queue.flush();
    }
    const status = await fetch(cfg.ingestUrl + "/status", { ...options, method: "POST",
      body: JSON.stringify({ ...stats, runId: randomUUID(), finishedAt: new Date().toISOString() }),
      signal: AbortSignal.timeout(15000)
    });
    if (!status.ok) throw Error("STATUS_REPORT_FAILED");
    if (result.aborted || result.error || result.accountsFailed || stats.accountsChecked !== stats.totalAccounts || stats.pending > 0)
      process.exitCode = 1;
  } finally { store.close(); }
}

main(process.argv[2]).catch((err) => {
  console.error("Company XHS worker did not finish:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

