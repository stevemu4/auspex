import { randomUUID } from "node:crypto";
import { digest, safeId, type ObjectStore } from "../archive/repository.ts";
import { defaultSettings, type Settings } from "./config.ts";
import type { CampaignEvent } from "../archive/domain.ts";
export type Proposal = {
  brand: string;
  title: string;
  category: string;
  theme: string;
  product: string;
  mechanic: string;
  packaging: string;
  merch: string;
  scope: string;
  ip: string;
  quotes: { title: string; date: string; detail: string };
  events: Omit<CampaignEvent, "id" | "evidenceIds">[];
  reason: string;
  calendar: boolean;
};
export type Verification = {
  state: "queued" | "applying" | "waiting" | "conflict" | "passed";
  attempts: number;
  evidence?: import("./review-evidence.ts").ReviewEvidence;
  // Model suggestions are watch subscriptions, never evidence on their own.
  watchedCaseIds?: string[];
  watchedSources?: string[];
  technicalRetryDate?: string;
  technicalRetries?: number;
  formatRetryDate?: string;
  formatRetries?: number;
  applyFailures?: number;
  checkedAt?: string;
  nextAt?: string;
  result?: import("./review.ts").ReviewResult;
  caseIds?: string[];
  alternativeAt?: string;
  alternativeUrls?: string[];
};
export type NewsItem = {
  sourceObservedAt?: string;
  freeFetchDate?: string;
  targetCaseId?: string;
  gaps?: string[];
  imageAttempts?: number;
  imageNextAt?: string;
  sourcePublishedAt?: string;
  activityParentId?: string;
  parentId?: string;
  verification?: Verification;
  id: string;
  version: number;
  url: string;
  title: string;
  body: string;
  images: string[];
  brand: string;
  sourceId: string;
  sourceName: string;
  publishedAt: string | null;
  capturedAt: string;
  status: "queued" | "review" | "imported" | "excluded" | "industry" | "error";
  reason: string;
  proposal?: Proposal;
  caseId?: string;
  attempts: number;
  fullText: boolean;
  reviewer?: string;
  reviewedAt?: string;
  imageState?: string;
  imageCursor?: number;
  imageResults?: { url: string; status: string; reason: string }[];
  nextRetry?: string;
};
export type SourceStatus = {
  id: string;
  name: string;
  kind: string;
  state: string;
  lastAttempt?: string;
  lastSuccess?: string;
  count?: number;
  message?: string;
};
export type Run = {
  unresolvedFailures?: number;
  budgetBlock?: string;
  sourceRetries?: { id: string; attempts: number; nextAt: string }[];
  searchRetries?: number;
  cooldownUntil?: string;
  applies?: number;
  fetchFailures?: number;
  backfillAt?: string;
  repairSearches?: number;
  id: string;
  date: string;
  startedAt: string;
  finishedAt?: string;
  status: "queued" | "running" | "done" | "partial" | "paused" | "budget_reached";
  brandIds: string[];
  cursor: number;
  searches: number;
  analyses: number;
  cachedAnalyses?: number;
  images: number;
  failures: number;
  message: string;
  settings: Settings;
};
/** Key-order independent JSON, for comparing a stored document with the one we tried to write. */
export function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, x[k]]),
        )
      : x,
  );
}
export class CollectionStore {
  readonly root: string;
  readonly store: ObjectStore;
  constructor(store: ObjectStore, owner: string) {
    this.store = store;
    this.root = `collection-v1/${safeId(owner)}/`;
  }
  private at(key: string, v: number) {
    return this.root + key + "/" + String(v).padStart(10, "0") + ".json";
  }
  /** Immutable versions stay the source of truth. head.json is only a hint: we probe forward from it,
   * so a stale or lost hint costs extra GETs, never a wrong answer. Without a hint, fall back to listing. */
  async read<T>(key: string): Promise<(T & { version: number }) | null> {
    const head = await this.store
      .get<{ version: number }>(this.root + key + "/head.json")
      .catch(() => null);
    if (head && Number.isSafeInteger(head.version) && head.version > 0) {
      let v = head.version,
        doc = await this.store.get<T & { version: number }>(this.at(key, v));
      if (doc) {
        for (;;) {
          const next = await this.store.get<T & { version: number }>(this.at(key, v + 1));
          if (!next) break;
          doc = next;
          v++;
        }
        return doc;
      }
    }
    const keys = (await this.store.list(this.root + key + "/"))
      .filter((k) => /\/\d{10}\.json$/.test(k))
      .sort();
    return keys.length ? this.store.get<T & { version: number }>(keys.at(-1)!) : null;
  }
  /** Conditional create of the next version. Only a version that already exists is a conflict; if it holds exactly
   * our content (first attempt landed, response lost) the save succeeded. Storage/network errors propagate. */
  async save<T extends object>(key: string, data: T, version = 0) {
    const next = { ...data, version: version + 1 };
    const at = this.at(key, next.version);
    try {
      await this.store.put(at, next, true);
    } catch (e) {
      const back = await this.store.get<unknown>(at).catch(() => null);
      if (back == null) throw e;
      if (canonical(back) !== canonical(next)) throw Error("VERSION_CONFLICT");
    }
    await this.store.put(this.root + key + "/head.json", { version: next.version }).catch(() => {});
    return next;
  }
  async list<T>(kind: string) {
    const prefix = this.root + kind + "/",
      keys = await this.store.list(prefix);
    if (this.store.completeListings) {
      // Complete immutable listings already identify the latest snapshot: avoid
      // fetching a head, its version, and a missing next version for every item.
      const latest = new Map<string, string>();
      for (const key of keys) {
        const match = /^([^/]+)\/(\d{10})\.json$/.exec(key.slice(prefix.length));
        if (match && (!latest.has(match[1]) || key > latest.get(match[1])!))
          latest.set(match[1], key);
      }
      const snapshotKeys = [...latest.values()];
      const records = this.store.getMany
        ? await this.store.getMany<T & { version: number }>(snapshotKeys)
        : await Promise.all(
            snapshotKeys.map((key) => this.store.get<T & { version: number }>(key)),
          );
      if (records.some((v) => v === null)) throw Error("DATABASE_RESPONSE_INVALID");
      return records as (T & { version: number })[];
    }
    const groups = [...new Set(keys.map((k) => k.slice(prefix.length).split("/")[0]))];
    return (await Promise.all(groups.map((id) => this.read<T>(kind + "/" + id)))).filter(
      (v) => v !== null,
    ) as (T & { version: number })[];
  }
  async settings() {
    return { ...defaultSettings, version: 0, ...(await this.read<Settings>("settings")) };
  }
  async receive(input: Omit<NewsItem, "id" | "version" | "status" | "reason" | "attempts">) {
    const id = digest(input.url).slice(0, 32),
      old = await this.read<NewsItem>("items/" + id);
    if (old) {
      // Only a newer full capture may replace a waiting item's original. Discovery snippets never erase it.
      if (
        ["review", "error", "queued"].includes(old.status) &&
        !old.reviewer &&
        !["applying", "conflict"].includes(old.verification?.state || "") &&
        input.fullText &&
        input.body.trim() &&
        Date.parse(input.capturedAt) > Date.parse(old.sourceObservedAt || old.capturedAt) &&
        (!old.fullText ||
          input.body !== old.body ||
          (input.title && input.title !== old.title) ||
          (input.sourcePublishedAt && input.sourcePublishedAt !== old.sourcePublishedAt))
      ) {
        const updated = await this.save(
          "items/" + id,
          {
            ...old,
            title: input.title || old.title,
            body: input.body,
            fullText: true,
            sourcePublishedAt: input.sourcePublishedAt || old.sourcePublishedAt,
            sourceObservedAt: input.capturedAt,
            images: [...new Set([...old.images, ...input.images])].slice(0, 16),
          },
          old.version,
        );
        return { item: updated, duplicate: true };
      }
      return { item: old, duplicate: true };
    }
    const item = {
      ...input,
      id,
      version: 0,
      status: "queued" as const,
      reason: "等待提取与核对",
      attempts: 0,
    };
    try {
      return { item: await this.save("items/" + id, item), duplicate: false };
    } catch (e) {
      const back = await this.read<NewsItem>("items/" + id);
      if (back) return { item: back, duplicate: true };
      throw e;
    }
  }
  async lease(purpose = "mutation") {
    const old = await this.read<{ token: string; until: number }>("lease");
    if (old && old.until > Date.now()) return null;
    try {
      return await this.save(
        "lease",
        { token: randomUUID(), until: Date.now() + 300000, purpose },
        old?.version || 0,
      );
    } catch {
      return null;
    }
  }
  async assertLease(token: string) {
    const l = await this.read<{ token: string; until: number }>("lease");
    if (l?.token !== token || l.until <= Date.now()) throw Error("LEASE_EXPIRED");
  }
  async release(token: string) {
    const l = await this.read<{ token: string; until: number }>("lease");
    if (l?.token === token) await this.save("lease", { token, until: 0 }, l.version);
  }
}
