import { categories, caseTypes, resolveCabinet, normalize } from "./domain.ts";
import type { CaseRecord, Category, CaseType, Brand } from "./domain.ts";
import { digest, safeId, BlobCaseRepository } from "./repository.ts";

export interface PlanSnapshot {
  id: string;
  createdAt: string;
  brand: string;
  campaignName: string;
  overallConfidence: "high" | "medium" | "low";
  form: Record<string, string> & { brand: string; project: string };
  result: Record<string, unknown>;
}
export interface NewCaseInput {
  category: Category;
  type: CaseType;
  start: string;
  dateBasis: CaseRecord["dateBasis"];
}
export function newCaseFromPlan(
  entry: PlanSnapshot,
  input: NewCaseInput,
  ownerId: string,
  planOwnerId = ownerId,
): CaseRecord {
  if (
    !categories.includes(input.category) ||
    !caseTypes.includes(input.type) ||
    !["官宣", "首见", "推算"].includes(input.dateBasis) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.start) ||
    !Number.isFinite(Date.parse(input.start)) ||
    new Date(input.start).toISOString().slice(0, 10) !== input.start
  )
    throw new Error("INVALID_FIELDS");
  const now = new Date().toISOString();
  return {
    id: "plan-" + digest(planOwnerId + ":" + entry.id).slice(0, 24),
    brandId: "b-" + digest(normalize(entry.brand)).slice(0, 20),
    brandName: entry.brand,
    category: input.category,
    type: input.type,
    title: entry.campaignName,
    start: input.start,
    dateBasis: input.dateBasis,
    merch: [],
    platforms: [],
    stage: 0,
    evidenceCount: 0,
    ownerId,
    createdAt: now,
    updatedAt: now,
    version: 0,
    requestId: "new",
    evidence: [],
    facts: [],
    runs: [],
    briefs: [],
    signal: { reportPublished: false },
  };
}
type PrivatePlanSnapshot = { ownerId: string; snapshot: PlanSnapshot };
export const privatePlanKey = (repo: BlobCaseRepository, ownerId: string, id: string) =>
  repo.root + `private-plans-v2/${safeId(ownerId)}/${safeId(id)}.json`;
async function legacyPlanOwners(repo: BlobCaseRepository, archiveOwnerId: string, planId: string) {
  const all = await new BlobCaseRepository(repo.store, archiveOwnerId).list();
  return new Set(
    all.flatMap((row) =>
      (row.briefs || [])
        .filter((p) => p.id === planId && p.snapshotVersion !== 2)
        .map((p) => p.ownerId || row.ownerId),
    ),
  );
}
export async function readCasePlan(
  repo: BlobCaseRepository,
  caseId: string,
  planId: string,
  viewerId: string,
) {
  const c = await repo.readableCase(safeId(caseId));
  const ref = c?.briefs?.find((p) => p.id === planId && (p.ownerId || c.ownerId) === viewerId);
  if (!c || !ref) throw new Error("NOT_FOUND");
  const saved = await repo.store.get<PrivatePlanSnapshot>(privatePlanKey(repo, viewerId, planId));
  if (saved) {
    if (saved.ownerId !== viewerId || saved.snapshot.id !== planId)
      throw Error("PLAN_SNAPSHOT_CONFLICT");
    return saved.snapshot;
  }
  if (ref.snapshotVersion === 2) throw Error("NOT_FOUND");
  // Legacy snapshots had no author in their key. Read only unambiguous references,
  // using the unfiltered repository internally (never return other authors' links).
  const owners = await legacyPlanOwners(repo, c.ownerId, planId);
  if (owners.size !== 1 || !owners.has(viewerId)) throw Error("PLAN_SNAPSHOT_CONFLICT");
  const plan = await repo.store.get<PlanSnapshot>(repo.root + `plans/${safeId(planId)}.json`);
  if (!plan || plan.id !== planId) throw Error("NOT_FOUND");
  return plan;
}
// A separate immutable snapshot survives the old 30-item history retention limit.
// Saving a plan never promotes generated assertions into confirmed case facts.
export async function linkPlan(
  repo: BlobCaseRepository,
  ownerId: string,
  entry: PlanSnapshot,
  options: {
    planOwnerId?: string;
    caseId?: string;
    newCase?: NewCaseInput;
    evidenceFingerprint?: string;
  },
) {
  safeId(entry.id);
  const planOwnerId = safeId(options.planOwnerId || ownerId);
  let c = options.caseId
    ? await repo.readableCase(safeId(options.caseId))
    : options.newCase
      ? newCaseFromPlan(entry, options.newCase, ownerId, planOwnerId)
      : null;
  if (!c || c.ownerId !== ownerId) throw new Error("NOT_FOUND");
  if (!options.caseId) c = (await repo.readableCase(c.id)) || c;
  if (c.briefs?.some((p) => p.id === entry.id && (p.ownerId || c!.ownerId) === planOwnerId))
    return c;
  if (c.briefs && c.briefs.length >= 100) throw new Error("PLAN_LIMIT");
  const key = privatePlanKey(repo, planOwnerId, entry.id);
  const snapshot: PrivatePlanSnapshot = { ownerId: planOwnerId, snapshot: entry };
  if (!(await repo.store.get<PrivatePlanSnapshot>(key))) {
    const legacy = await repo.store.get<PlanSnapshot>(repo.root + `plans/${safeId(entry.id)}.json`);
    if (legacy) {
      const owners = await legacyPlanOwners(repo, ownerId, entry.id);
      if (
        owners.has(planOwnerId) &&
        (owners.size !== 1 || JSON.stringify(legacy) !== JSON.stringify(entry))
      )
        throw Error("PLAN_SNAPSHOT_CONFLICT");
    }
  }
  const fingerprint = options.evidenceFingerprint;
  try {
    await repo.store.put(key, snapshot, true);
  } catch (e) {
    const existing = await repo.store.get<PrivatePlanSnapshot>(key);
    if (!existing || JSON.stringify(existing) !== JSON.stringify(snapshot)) throw e;
  }
  // Reuse the owner's existing brand, including aliases; do not split its cabinet.
  if (!c.version) {
    const brands = await repo.brands();
    const { known, name, aliases } = resolveCabinet(c.brandName, brands);
    if (known) {
      c.brandId = known.id;
      c.brandName = known.name;
      c.category = known.category;
    } else {
      c.brandName = name;
      c.brandId = "b-" + digest(normalize(name)).slice(0, 20);
      const b: Brand = {
        id: c.brandId,
        name: c.brandName,
        aliases,
        category: c.category,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
      await repo.putBrand(b);
    }
  }
  const ref = {
    ownerId: planOwnerId,
    snapshotVersion: 2 as const,
    id: entry.id,
    title: entry.campaignName,
    createdAt: entry.createdAt,
    linkedAt: new Date().toISOString(),
    ...(fingerprint ? { evidenceFingerprint: fingerprint } : {}),
  };
  // Optimistic append; retry on a competing fact/plan save, retaining both edits.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (c.briefs?.some((p) => p.id === entry.id && (p.ownerId || c!.ownerId) === planOwnerId))
      return c;
    try {
      return await repo.save(
        { ...c, briefs: [...(c.briefs || []), ref] },
        c.version,
        "link-" + digest(c.id + ":" + planOwnerId + ":" + entry.id + ":" + c.version).slice(0, 40),
      );
    } catch (e) {
      if (!(e instanceof Error) || e.message !== "VERSION_CONFLICT" || attempt === 2) throw e;
      const latest = await repo.readableCase(c.id);
      if (!latest) throw e;
      c = latest;
    }
  }
  throw new Error("VERSION_CONFLICT");
}
