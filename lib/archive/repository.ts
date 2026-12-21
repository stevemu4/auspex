import { inactiveBrand } from "../collection/config.ts";
import { createHash } from "node:crypto";
import { projectActivity } from "./activity-view.ts";
import { deriveStage, summary } from "./domain.ts";
import type { Brand, CaseRecord, CaseSummary, IngestJob, Evidence } from "./domain.ts";

export type DirectoryRow = Pick<CaseSummary, "id" | "brandId" | "brandName"> & { key: string };

export interface ObjectStore {
  readonly companyNamespace?: string;
  quotaSlot?(root: string, requestId: string, limit: number, refund?: boolean): Promise<boolean>;
  directoryRows?(prefix: string): Promise<DirectoryRow[]>;
  brandCases?(prefix: string, brandId: string): Promise<CaseSummary[]>;
  latest?<T>(prefix: string): Promise<T | null>;
  latestMany?<T>(prefix: string): Promise<T[]>;
  evidence?(
    prefix: string,
    evidenceId: string,
  ): Promise<{ version: number; evidence: Evidence } | null>;
  /** Lists enumerate all immutable version keys; consumers may select the latest listed snapshot. */
  completeListings?: boolean;
  /** Separates derived-image caches between local folders and cloud stores. */
  cacheNamespace?: string;
  get<T>(key: string): Promise<T | null>;
  getMany?<T>(keys: string[]): Promise<(T | null)[]>;
  put(key: string, value: unknown, onlyIfNew?: boolean): Promise<void>;
  list(prefix: string): Promise<string[]>;
  binaryGet(key: string): Promise<ArrayBuffer | null>;
  binaryPut(key: string, value: ArrayBuffer): Promise<void>;
}

export const digest = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");

export function safeId(s: string) {
  if (typeof s !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(s)) throw new Error("INVALID_ID");
  return s;
}

export interface CaseRepository {
  list(): Promise<CaseSummary[]>;
  get(id: string): Promise<CaseRecord | null>;
  save(record: CaseRecord, expectedVersion: number, requestId: string): Promise<CaseRecord>;
  brands(): Promise<Brand[]>;
  putBrand(brand: Brand): Promise<void>;
  job(id: string): Promise<IngestJob | null>;
  putJob(job: IngestJob): Promise<void>;
}

// Immutable numbered snapshots use onlyIfNew as compare-and-swap. There is no mutable
// pointer to lose an update. Index rows are independent disposable caches per case.
type Catalog = { cases: CaseSummary[]; brands: Brand[] };
type DirectorySnapshot = { rows: DirectoryRow[]; brands: Brand[] };
type CacheEntry<T> = { expires: number; value: Promise<T> };

const catalogs = new Map<string, CacheEntry<Catalog>>();
const directories = new Map<string, CacheEntry<DirectorySnapshot>>();
const brandCaches = new Map<string, CacheEntry<CaseSummary[]>>();

const cacheMetrics = {
  catalogHits: 0,
  catalogMisses: 0,
  directoryHits: 0,
  directoryMisses: 0,
  brandHits: 0,
  brandMisses: 0,
};

export function getCatalogTtlMs(env: Record<string, string | undefined> = process.env): number {
  const raw = Number(env.AUSPEX_CATALOG_TTL_MS);
  if (Number.isFinite(raw) && raw >= 1_000 && raw <= 600_000) return Math.floor(raw);
  return 60_000;
}

export function archiveCacheStats() {
  return {
    ...cacheMetrics,
    catalogEntries: catalogs.size,
    directoryEntries: directories.size,
    brandEntries: brandCaches.size,
    ttlMs: getCatalogTtlMs(),
  };
}

export function clearArchiveCaches() {
  catalogs.clear();
  directories.clear();
  brandCaches.clear();
}

function getOrLoadCached<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  maxEntries: number,
  loader: () => Promise<T>,
  onHit: () => void,
  onMiss: () => void,
): Promise<T> {
  const now = Date.now();
  const entry = cache.get(key);
  if (entry && entry.expires > now) {
    onHit();
    return entry.value;
  }
  onMiss();
  if (!entry && cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  const value = loader();
  const pending: CacheEntry<T> = { value, expires: Infinity };
  cache.set(key, pending);
  value.then(
    () => {
      if (cache.get(key) === pending) pending.expires = Date.now() + getCatalogTtlMs();
    },
    () => {
      if (cache.get(key) === pending) cache.delete(key);
    },
  );
  return value;
}

export class BlobCaseRepository implements CaseRepository {
  store: ObjectStore;
  root: string;
  private summaries: Promise<CaseSummary[]> | undefined;

  constructor(store: ObjectStore, ownerId: string) {
    this.store = store;
    this.root = `archive-v1/${safeId(ownerId)}/`;
  }

  async list() {
    // Repository instances belong to a single authorized request. Never cache a
    // user's filtered response or sharing policy across requests.
    if (!this.summaries)
      this.summaries = this.readSummaries().catch((error) => {
        this.summaries = undefined;
        throw error;
      });
    return structuredClone(await this.summaries);
  }

  private async readSummaries() {
    const prefix = this.root + "index/";
    if (this.store.latestMany)
      return (await this.store.latestMany<CaseSummary>(prefix)).sort((a, b) =>
        b.start.localeCompare(a.start),
      );
    const keys = await this.store.list(prefix);
    const latest = new Map<string, { key: string; version: number }>();
    for (const key of keys) {
      const match = /^([a-zA-Z0-9_-]+)\/(\d+)\.json$/.exec(key.slice(prefix.length));
      if (!match) continue;
      const version = Number(match[2]);
      if (!latest.has(match[1]) || version > latest.get(match[1])!.version)
        latest.set(match[1], { key, version });
    }
    const selected = [...latest.values()].map(({ key }) => key);
    if (!selected.length) return [];
    const rows = this.store.getMany
      ? await this.store.getMany<CaseSummary>(selected)
      : await Promise.all(selected.map((key) => this.store.get<CaseSummary>(key)));
    return rows
      .filter((row): row is CaseSummary => !!row)
      .sort((a, b) => b.start.localeCompare(a.start));
  }

  // Only unfiltered catalog data is shared. ACLs and account data are read per request.
  protected async rawCatalog(): Promise<Catalog> {
    const load = async () => {
      const [cases, brands] = await Promise.all([this.readSummaries(), this.readBrands()]);
      return { cases, brands };
    };
    const key = this.catalogKey();
    if (!key) return load();
    const data = await getOrLoadCached(
      catalogs,
      key,
      32,
      load,
      () => {
        cacheMetrics.catalogHits++;
      },
      () => {
        cacheMetrics.catalogMisses++;
      },
    );
    return structuredClone(data);
  }

  // Unfiltered lightweight directory rows + brands shared across `/` and brand-cases requests.
  protected async rawDirectory(): Promise<DirectorySnapshot> {
    const load = async (): Promise<DirectorySnapshot> => {
      const [rows, brands] = await Promise.all([
        this.store.directoryRows
          ? this.store.directoryRows(this.root + "index/")
          : this.readSummaries().then((items) =>
              items.map((item) => ({
                id: item.id,
                brandId: item.brandId,
                brandName: item.brandName,
                key: `${this.root}index/${item.id}/${String(item.version).padStart(10, "0")}.json`,
              })),
            ),
        this.readBrands(),
      ]);
      return { rows, brands };
    };
    const key = this.catalogKey();
    if (!key) return load();
    return getOrLoadCached(
      directories,
      key,
      32,
      load,
      () => {
        cacheMetrics.directoryHits++;
      },
      () => {
        cacheMetrics.directoryMisses++;
      },
    );
  }

  // Unfiltered summaries for a single brand. Callers MUST apply viewer ACL & visiblePlanLinks.
  protected async rawBrandCases(brandId: string): Promise<CaseSummary[]> {
    safeId(brandId);
    const load = async (): Promise<CaseSummary[]> => {
      const prefix = this.root + "index/";
      if (this.store.brandCases) {
        return this.store.brandCases(prefix, brandId);
      }
      if (!this.store.directoryRows || !this.store.getMany) {
        return (await this.readSummaries()).filter((c) => c.brandId === brandId);
      }
      const { rows: dirRows } = await this.rawDirectory();
      const selected = dirRows.filter((row) => row.brandId === brandId);
      if (!selected.length) return [];
      const fetched = await this.store.getMany<CaseSummary>(selected.map((r) => r.key));
      return fetched.flatMap((c, i) =>
        c && c.id === selected[i].id && c.brandId === brandId ? [c] : [],
      );
    };
    const baseKey = this.catalogKey();
    if (!baseKey) return load();
    const cacheKey = `${baseKey}:brand:${brandId}`;
    const data = await getOrLoadCached(
      brandCaches,
      cacheKey,
      64,
      load,
      () => {
        cacheMetrics.brandHits++;
      },
      () => {
        cacheMetrics.brandMisses++;
      },
    );
    return structuredClone(data);
  }

  private catalogKey() {
    return this.store.cacheNamespace && JSON.stringify([this.store.cacheNamespace, this.root]);
  }

  protected invalidateCatalog(brandId?: string) {
    const key = this.catalogKey();
    if (!key) return;
    catalogs.delete(key);
    directories.delete(key);
    if (brandId) {
      brandCaches.delete(`${key}:brand:${brandId}`);
    } else {
      const prefix = `${key}:brand:`;
      for (const k of [...brandCaches.keys()]) {
        if (k.startsWith(prefix)) brandCaches.delete(k);
      }
    }
  }

  async get(id: string) {
    const prefix = this.root + `cases/${safeId(id)}/versions/`;
    if (this.store.latest) return this.store.latest<CaseRecord>(prefix);
    const keys = (await this.store.list(prefix)).sort();
    return keys.length ? this.store.get<CaseRecord>(keys.at(-1)!) : null;
  }

  async readableCase(id: string) {
    const record = await this.get(id);
    return record && !inactiveBrand(record.brandName) ? record : null;
  }

  async evidence(id: string, evidenceId: string) {
    safeId(id);
    safeId(evidenceId);
    if (this.store.evidence)
      return this.store.evidence(this.root + `cases/${id}/versions/`, evidenceId);
    const record = await this.get(id),
      evidence = record?.evidence.find((item) => item.id === evidenceId);
    return record && evidence ? { version: record.version, evidence } : null;
  }

  async save(record: CaseRecord, expectedVersion: number, requestId: string) {
    safeId(requestId);
    const prefix = this.root + `cases/${safeId(record.id)}/versions/`;
    const receipt = await this.store.get<{ version: number }>(
      this.root + `receipts/${requestId}.json`,
    );
    if (receipt) {
      const old = await this.store.get<CaseRecord>(
        prefix + String(receipt.version).padStart(10, "0") + ".json",
      );
      if (!old || old.requestId !== requestId) throw new Error("REQUEST_CONFLICT");
      await this.reindex(record.id);
      return old;
    }
    const prior = await this.store.get<CaseRecord>(
      prefix + String(expectedVersion + 1).padStart(10, "0") + ".json",
    );
    if (prior?.requestId === requestId) {
      await this.reindex(record.id);
      return prior;
    }
    const current = await this.get(record.id);
    if (current?.requestId === requestId) {
      await this.reindex(record.id);
      return current;
    }
    if ((current?.version || 0) !== expectedVersion) throw new Error("VERSION_CONFLICT");
    const next = {
      ...projectActivity(record),
      version: expectedVersion + 1,
      requestId,
      stage: deriveStage(record),
      evidenceCount: record.evidence.length,
      updatedAt: new Date().toISOString(),
    };
    const key = prefix + String(next.version).padStart(10, "0") + ".json";
    try {
      await this.store.put(key, next, true);
    } catch (error) {
      const back = await this.store.get<CaseRecord>(key);
      if (back?.requestId !== requestId) {
        if (back) throw new Error("VERSION_CONFLICT");
        throw error;
      }
    }
    await this.store
      .put(
        this.root + `receipts/${requestId}.json`,
        { version: next.version, caseId: next.id },
        true,
      )
      .catch(async (e) => {
        const back = await this.store.get<{ caseId: string }>(
          this.root + `receipts/${requestId}.json`,
        );
        if (back?.caseId !== next.id) throw e;
      });
    await this.reindex(next.id);
    return next;
  }

  async reindex(id: string) {
    this.summaries = undefined;
    const latest = await this.get(id);
    if (latest)
      await this.store.put(
        this.root + `index/${id}/${String(latest.version).padStart(10, "0")}.json`,
        summary(projectActivity(latest)),
      );
    this.summaries = undefined;
    // Invalidate all brand buckets for this owner in case brandId changed across versions.
    this.invalidateCatalog();
  }

  async rebuild() {
    const keys = await this.store.list(this.root + "cases/");
    const ids = [...new Set(keys.map((k) => k.slice((this.root + "cases/").length).split("/")[0]))];
    for (const id of ids) await this.reindex(id);
    return ids.length;
  }

  async brands() {
    return this.readBrands();
  }

  private async readBrands() {
    const keys = await this.store.list(this.root + "brands/");
    if (!keys.length) return [];
    return (
      this.store.getMany
        ? await this.store.getMany<Brand>(keys)
        : await Promise.all(keys.map((k) => this.store.get<Brand>(k)))
    ).filter((b): b is Brand => !!b);
  }

  async putBrand(brand: Brand) {
    const key = this.root + `brands/${safeId(brand.id)}.json`;
    try {
      await this.store.put(key, brand, true);
    } catch (e) {
      if (!(await this.store.get(key))) throw e;
    }
    this.invalidateCatalog(brand.id);
  }

  async job(id: string) {
    return this.store.get<IngestJob>(this.root + `jobs/${safeId(id)}.json`);
  }

  async putJob(job: IngestJob) {
    await this.store.put(this.root + `jobs/${safeId(job.id)}.json`, job);
  }

  async pendingJobs() {
    const keys = await this.store.list(this.root + "jobs/");
    if (!keys.length) return [];
    const jobs = this.store.getMany
      ? await this.store.getMany<IngestJob>(keys)
      : await Promise.all(keys.map((k) => this.store.get<IngestJob>(k)));
    return jobs
      .filter((j): j is IngestJob => !!j && j.status === "ready")
      .map((j) => ({
        id: j.id,
        title: j.draft.title || "尚未命名的材料",
        createdAt: j.createdAt,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async preferences() {
    return (
      (await this.store.get<{ compare: string[] }>(this.root + "preferences.json")) || {
        compare: [],
      }
    );
  }

  async setPreferences(ids: string[]) {
    const unique = [...new Set(ids)];
    if (ids.length > 3) throw new Error("COMPARE_LIMIT");
    unique.forEach(safeId);
    const records = await Promise.all(unique.map((id) => this.get(id)));
    if (records.some((r) => !r)) throw new Error("NOT_FOUND");
    await this.store.put(this.root + "preferences.json", { compare: unique });
  }
}
