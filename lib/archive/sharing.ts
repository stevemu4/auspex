import { inactiveBrand } from "../collection/config.ts";
import { BlobCaseRepository, safeId, type ObjectStore } from "./repository.ts";
import { projectActivity } from "./activity-view.ts";
import { summary } from "./domain.ts";
import type { Brand, CaseRecord, CaseSummary } from "./domain.ts";

// New revisions use the existing PostgreSQL-backed namespace. Legacy Blob is read-only.
const prefix = "collection-v1/_control/sharing/versions/";
const legacyPrefix = "archive-access-v1/versions/";
export interface SharingPolicy {
  version: number;
  ownerId: string;
  audience: "members";
  selection: "all" | "selected";
  caseIds: string[];
  editorIds: string[];
  updatedBy: string;
  updatedAt: string;
}
export async function readSharingPolicy(store: ObjectStore) {
  if (store.latest) {
    const current = await store.latest<SharingPolicy>(prefix);
    if (current) return current;
  } else {
    const keys = (await store.list(prefix)).sort();
    if (keys.length) return store.get<SharingPolicy>(keys.at(-1)!);
  }
  const legacy = (await store.list(legacyPrefix)).sort();
  return legacy.length ? store.get<SharingPolicy>(legacy.at(-1)!) : null;
}
export async function saveSharingPolicy(
  store: ObjectStore,
  actor: { id: string; admin: boolean },
  input: Omit<SharingPolicy, "version" | "updatedBy" | "updatedAt" | "audience">,
  expectedVersion: number,
) {
  if (!actor.admin) throw new Error("FORBIDDEN");
  safeId(input.ownerId);
  if (
    !["all", "selected"].includes(input.selection) ||
    !Array.isArray(input.editorIds) ||
    !Array.isArray(input.caseIds) ||
    input.editorIds.length > 200 ||
    input.caseIds.length > 10000
  )
    throw new Error("INVALID_FIELDS");
  input.editorIds.forEach(safeId);
  input.caseIds.forEach(safeId);
  const old = await readSharingPolicy(store);
  if ((old?.version || 0) !== expectedVersion) throw new Error("VERSION_CONFLICT");
  // Ownership is fixed after activation; switching it could expose another private archive.
  if (old && old.ownerId !== input.ownerId) throw new Error("FORBIDDEN");
  if (!old && input.ownerId !== actor.id) throw new Error("FORBIDDEN");
  const next: SharingPolicy = {
    ...input,
    audience: "members",
    editorIds: [...new Set(input.editorIds)],
    caseIds: [...new Set(input.caseIds)],
    version: expectedVersion + 1,
    updatedBy: actor.id,
    updatedAt: new Date().toISOString(),
  };
  try {
    await store.put(prefix + String(next.version).padStart(10, "0") + ".json", next, true);
  } catch (e) {
    if (await store.get(prefix + String(next.version).padStart(10, "0") + ".json"))
      throw new Error("VERSION_CONFLICT");
    throw e;
  }
  return next;
}
export function sharingRights(userId: string, admin: boolean, policy: SharingPolicy | null) {
  return {
    canEdit: admin || !!policy?.editorIds.includes(userId),
    ownerId: policy?.ownerId || (admin ? userId : "shared-unconfigured"),
  };
}
export function requireArchiveEditor(context: { canEdit: boolean }) {
  if (!context.canEdit) throw new Error("ARCHIVE_READ_ONLY");
}
export function visiblePlanLinks<T extends CaseRecord | CaseSummary>(
  record: T,
  viewerId: string,
): T {
  return {
    ...record,
    briefs: record.briefs?.filter((p) => (p.ownerId || record.ownerId) === viewerId),
  };
}

/** Content is shared, while comparison selections and plans remain account-scoped. */
export class SharedArchiveRepository extends BlobCaseRepository {
  readonly ownerId: string;
  readonly viewerId: string;
  readonly canEdit: boolean;
  readonly policy: SharingPolicy | null;
  private readonly allowedCaseIds: Set<string> | null;

  constructor(
    store: ObjectStore,
    ownerId: string,
    viewerId: string,
    canEdit: boolean,
    policy: SharingPolicy | null,
  ) {
    super(store, ownerId);
    this.ownerId = ownerId;
    this.viewerId = viewerId;
    this.canEdit = canEdit;
    this.policy = policy;
    this.allowedCaseIds =
      canEdit || policy?.selection === "all" ? null : new Set(policy?.caseIds ?? []);
  }

  private allowed(id: string) {
    return this.allowedCaseIds === null || this.allowedCaseIds.has(id);
  }

  private visibleCases<T extends Pick<CaseSummary, "id" | "brandName">>(cases: T[]) {
    return cases.filter(
      (c) =>
        this.allowed(c.id) &&
        !inactiveBrand(c.brandName) &&
        !(c as { withdrawnAt?: string }).withdrawnAt,
    );
  }

  override async list() {
    return this.visibleCases(await super.list());
  }

  async cabinetDirectory() {
    const [snapshot, preference] = await Promise.all([this.rawDirectory(), this.readPreference()]);
    const hasWithdrawals = await this.store.get(this.root + "has-withdrawals.json");
    const visible = hasWithdrawals ? await this.list() : this.visibleCases(snapshot.rows);
    const counts: Record<string, number> = Object.create(null);
    for (const row of visible) counts[row.brandId] = (counts[row.brandId] ?? 0) + 1;
    const brands = snapshot.brands
      .filter((b) => !inactiveBrand(b.name) && counts[b.id] > 0)
      .map((b) => structuredClone(b));
    return {
      brands,
      counts: Object.fromEntries(brands.map((b) => [b.id, counts[b.id]])),
      updatedAt: Date.now(),
      preferences: this.visiblePreferences(preference, visible),
    };
  }

  async brandCases(brandId: string) {
    safeId(brandId);
    const rows = await this.rawBrandCases(brandId);
    return this.visibleCases(rows)
      .filter((c) => c.brandId === brandId)
      .map((c) => visiblePlanLinks(c, this.viewerId));
  }

  async comparisonData() {
    const [catalog, preference] = await Promise.all([this.rawCatalog(), this.readPreference()]);
    const visible = this.visibleCases(catalog.cases);
    const preferences = this.visiblePreferences(preference, visible);
    const selected = await Promise.all(preferences.compare.map((id) => this.readableCase(id)));
    return {
      options: visible.map(({ id, title, start, brandName }) => ({ id, title, start, brandName })),
      cases: selected.flatMap((row) =>
        row ? [visiblePlanLinks(summary(projectActivity(row)), this.viewerId)] : [],
      ),
      preferences,
      brands: [],
    };
  }
  async casePreferences() {
    const value = await this.readPreference();
    const ids = [...new Set(value?.compare || [])].slice(0, 3);
    const records = await Promise.all(ids.map((id) => this.readableCase(id)));
    return {
      compare: records.flatMap((row) => (row ? [row.id] : [])),
    };
  }

  async indexData() {
    const [catalog, preference, drafts] = await Promise.all([
      this.rawCatalog(),
      this.readPreference(),
      this.pendingJobs(),
    ]);
    const cases = this.visibleCases(catalog.cases);
    const brands = this.visibleBrands(catalog.brands, cases);
    return {
      cases: cases.map((c) => visiblePlanLinks(c, this.viewerId)),
      brands,
      preferences: this.visiblePreferences(preference, cases),
      drafts,
    };
  }

  async withdrawn() {
    requireArchiveEditor(this);
    return (await super.list())
      .filter((c) => c.withdrawnAt && this.allowed(c.id) && !inactiveBrand(c.brandName))
      .map(({ id, title, version }) => ({ id, title, version }));
  }
  override async readableCase(id: string) {
    const c = await super.readableCase(id);
    return c?.withdrawnAt ? null : c;
  }
  override async get(id: string) {
    safeId(id);
    if (!this.allowed(id)) return null;
    const c = await super.get(id);
    return c?.withdrawnAt && !this.canEdit ? null : c;
  }

  override async evidence(id: string, evidenceId: string) {
    safeId(id);
    safeId(evidenceId);
    // Authorize and select the evidence from the very same immutable case version.
    const record = await this.readableCase(id);
    const evidence = record?.evidence.find((item) => item.id === evidenceId);
    return record && evidence ? { version: record.version, evidence } : null;
  }

  override async brands() {
    return this.visibleBrands(await super.brands(), this.canEdit ? [] : await this.list());
  }

  private visibleBrands(all: Brand[], cases: CaseSummary[]) {
    const brands = all.filter((b) => !inactiveBrand(b.name));
    if (this.canEdit) return brands;
    const ids = new Set(cases.map((c) => c.brandId));
    return brands.filter((b) => ids.has(b.id));
  }

  override async save(...args: Parameters<BlobCaseRepository["save"]>) {
    requireArchiveEditor(this);
    if (args[0].ownerId !== this.ownerId) throw new Error("FORBIDDEN");
    if (args[0].withdrawnAt)
      await this.store.put(this.root + "has-withdrawals.json", { active: true });
    return super.save({ ...args[0], updatedBy: this.viewerId }, args[1], args[2]);
  }

  override async putBrand(...args: Parameters<BlobCaseRepository["putBrand"]>) {
    requireArchiveEditor(this);
    return super.putBrand(...args);
  }

  override async job(id: string) {
    requireArchiveEditor(this);
    return super.job(id);
  }

  override async putJob(...args: Parameters<BlobCaseRepository["putJob"]>) {
    requireArchiveEditor(this);
    return super.putJob(...args);
  }

  override async pendingJobs() {
    return this.canEdit ? super.pendingJobs() : [];
  }

  private preferenceKey() {
    return `archive-preferences-v2/${safeId(this.viewerId)}/${safeId(this.ownerId)}.json`;
  }

  override async preferences() {
    return this.visiblePreferences(await this.readPreference(), await this.list());
  }

  private async readPreference() {
    return (
      (await this.store.get<{ compare: string[] }>(this.preferenceKey())) ||
      (this.viewerId === this.ownerId
        ? await this.store.get<{ compare: string[] }>(this.root + "preferences.json")
        : null)
    );
  }

  private visiblePreferences(
    value: { compare: string[] } | null,
    cases: Pick<CaseSummary, "id">[],
  ) {
    const ids = new Set(cases.map((c) => c.id));
    return { compare: (value?.compare || []).filter((id) => ids.has(id)).slice(0, 3) };
  }

  override async setPreferences(ids: string[]) {
    await this.saveComparison(ids);
  }
  async saveComparison(ids: string[]) {
    if (!Array.isArray(ids) || ids.length > 3) throw new Error("COMPARE_LIMIT");
    const unique = [...new Set(ids)];
    unique.forEach(safeId);
    const records = await Promise.all(unique.map((id) => this.readableCase(id)));
    if (records.some((r) => !r)) throw new Error("NOT_FOUND");
    await this.store.put(this.preferenceKey(), { compare: unique });
    return records.flatMap((row) => (row ? [visiblePlanLinks(summary(row), this.viewerId)] : []));
  }
}
