import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Config } from "./config.ts";
type Result = {
  accountsChecked: number;
  totalAccounts: number;
  newNotes: number;
  pushed: number;
  pending: number;
  error: string | null;
  detailsLimited: boolean;
};
const interrupted: Result = {
  accountsChecked: 0,
  totalAccounts: 0,
  newNotes: 0,
  pushed: 0,
  pending: 0,
  error: "COLLECTOR_FAILED",
  detailsLimited: false,
};
type Receipt = { id: string; claim: string; result: Result };
const dayMinutes = [1, 2, 4, 5];
const nightMinutes = [1, 2, 4, 8, 15, 30];
export function pollSteps(now: number, hours = process.env.AUSPEX_MANUAL_ACTIVE_HOURS || "08-23") {
  if (hours === "always") return dayMinutes;
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(hours);
  if (!match || +match[1] > 23 || +match[2] > 24 || +match[1] === +match[2]) throw Error("INVALID_ACTIVE_HOURS");
  const hour = (new Date(now).getUTCHours() + 8) % 24;
  const [start, end] = match.slice(1).map(Number);
  const active = start < end ? hour >= start && hour < end : hour >= start || hour < end;
  return active ? dayMinutes : nightMinutes;
}
export function collectorDisabled(manual: boolean, env = process.env) {
  return ["off","disabled","readonly"].includes((env.AUSPEX_CRAWLER_MODE || "").toLowerCase()) ||
    (manual && env.AUSPEX_MANUAL_QUEUE_ENABLED?.toLowerCase() === "false");
}
export class ManualQueue {
  private file: string;
  private schedule: string;
  private url: string;
  private token: string;
  constructor(cfg: Pick<Config, "dataDir" | "ingestUrl" | "ingestToken">) {
    this.schedule = join(cfg.dataDir, "manual-xhs-next-poll.json");
    this.file = join(cfg.dataDir, "manual-xhs-receipt.json");
    this.url = cfg.ingestUrl + "/manual";
    if (this.url !== "http://127.0.0.1:39763/api/ingest/xhs/manual")
      throw Error("AUSPEX_CONFIG_REQUIRED");
    this.token = cfg.ingestToken;
  }
  hasReceipt() {
    return existsSync(this.file);
  }
  async request(body?: object) {
    const response = await fetch(this.url, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + this.token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 409) return null;
    if (!response.ok) throw Error("MANUAL_QUEUE_HTTP_" + response.status);
    return await response.json();
  }
  // launchd starts a new process every minute, so the idle deadline lives on disk.
  async pollWhenDue(now = Date.now()): Promise<string | null> {
    if (collectorDisabled(true)) return null;
    const steps = pollSteps(now).map(minutes => minutes * 60_000);
    let delay = 0;
    try {
      const last = JSON.parse(await readFile(this.schedule, "utf8"));
      if (
        last &&
        [1,2,4,5,8,15,30].includes(last.delay / 60_000) &&
        Number.isFinite(last.at) &&
        last.at <= now
      ) {
        if (now < last.at + Math.min(last.delay, steps.at(-1)!)) return null;
        delay = last.delay;
      }
    } catch (e) {
      if (!(e instanceof SyntaxError) && (e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const saveDelay = async () => {
      await mkdir(dirname(this.schedule), { recursive: true });
      const tmp = this.schedule + "." + randomUUID();
      const nextDelay = steps.find(step => step > delay) ?? steps.at(-1)!;
      await writeFile(tmp, JSON.stringify({ at: now, delay: nextDelay }), { mode: 0o600 });
      await rename(tmp, this.schedule);
    };
    let id;
    try {
      id = await this.pending();
    } catch (e) {
      await saveDelay();
      throw e;
    }
    if (id) {
      await unlink(this.schedule).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
    } else await saveDelay();
    return id;
  }
  async pending(): Promise<string | null> {
    const reply = await this.request();
    if (reply?.id === null) return null;
    if (typeof reply?.id !== "string" || !/^[-a-f0-9]{36}$/.test(reply.id))
      throw Error("INVALID_QUEUE_RESPONSE");
    return reply.id;
  }
  async persist(receipt: Receipt) {
    const tmp = this.file + ".tmp";
    await writeFile(tmp, JSON.stringify(receipt), { mode: 0o600 });
    await rename(tmp, this.file);
  }
  // All receipt operations take place under the collector's existing process lock.
  async flush() {
    if (!this.hasReceipt()) return;
    const saved = JSON.parse(await readFile(this.file, "utf8")) as Receipt;
    await this.request({ action: "finish", ...saved });
    await unlink(this.file); // Success or a superseded job. Transport failures retain the receipt.
  }
  async claim(id: string) {
    const receipt: Receipt = { id, claim: randomUUID(), result: interrupted };
    await this.persist(receipt); // An interrupted worker reports an unsuccessful run on restart.
    const reply = await this.request({ action: "claim", id, claim: receipt.claim });
    if (!reply) {
      await unlink(this.file);
      return null;
    }
    const detailLimit = reply.detailLimit;
    if (detailLimit != null && (!Number.isSafeInteger(detailLimit) || detailLimit < 1)) throw Error("INVALID_MANUAL_LIMIT");
    return { ...receipt, detailLimit: detailLimit ?? undefined };
  }
}
