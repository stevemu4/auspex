import { brandFor } from "../collection/config.ts";
export const categories = ["柠檬茶", "果茶", "奶茶", "咖啡", "其他"] as const;
export const caseTypes = ["联名", "新品", "节点", "渠道"] as const;
export type Category = (typeof categories)[number];
export type CaseType = (typeof caseTypes)[number];
export interface CampaignEvent {
  id: string;
  label: string;
  kind: "预热" | "官宣" | "上新" | "权益" | "第二波" | "线下" | "互动" | "履约" | "传播" | "报道";
  date?: string;
  end?: string;
  month?: string;
  status: "recorded" | "planned" | "unverified";
  /** How the date was grounded: written in the text, year taken from the page's own
   * publication date, the official post's own publication time, or month only. */
  basis?: "text" | "year-from-publication" | "publication" | "month";
  note: string;
  evidenceIds: string[];
}
export interface Campaign {
  version: 1;
  category: string;
  tags: string[];
  context: string;
  searchText?: string;
  dateNote: string;
  reviewedAt: string;
  sourceCheckedAt?: string;
  coverageThrough: string;
  events: CampaignEvent[];
  gaps: string[];
  /** Structured phase gaps with a lifecycle. `gaps` text lines starting with 待核阶段 are derived from the open ones. */
  pendingPhases?: PendingPhase[];
  reviewNote?: string;
}
export interface PendingPhase {
  /** Stable per phase identity (kind + date/month), independent of wording. */
  id: string;
  kind: CampaignEvent["kind"];
  date?: string;
  month?: string;
  label: string;
  reason: string;
  sourceUrl?: string;
  openedAt: string;
  status: "open" | "resolved";
  resolvedAt?: string;
  /** Event that closed this gap. */
  resolvedBy?: string;
}
export type Verdict = "证实" | "证伪" | "无从得知";
export interface Brand {
  id: string;
  name: string;
  aliases: string[];
  category: Category;
  scaleNote?: string;
  scaleAsOf?: string;
  createdAt: string;
  updatedAt: string;
}
export interface Evidence {
  xhs?: {
    noteId: string;
    account: string;
    brand: string;
    url: string;
    title: string;
    body: string;
    tags: string[];
    images: string[];
    publishedAt: string | null;
    publishedRaw: string;
    precision: string | null;
    capturedAt: string;
    likes: number | null;
    collects: number | null;
    comments: number | null;
    contentHash: string;
  };

  id: string;
  caseId: string;
  kind: "image" | "link" | "text";
  blobKey?: string;
  contentType?: "image/png" | "image/jpeg" | "image/webp";
  caption?: string;
  imageUrl?: string;
  imageGroup?: "包材" | "周边" | "产品" | "主视觉" | "活动机制";
  imageReview?: "machine";
  imageModel?: string;
  imageWidth?: number;
  imageHeight?: number;
  sourceLabel?: string;
  url?: string;
  text: string;
  verbatim: string[];
  source: string;
  observedAt: string;
  uploadedAt: string;
  uploadedBy: string;
  sha256: string;
}
export interface Fact {
  id: string;
  caseId: string;
  key: string;
  value: string;
  evidenceIds: string[];
  confidence: "high" | "mid" | "low";
  confirmedBy?: string;
}
export interface Inference {
  id: string;
  caseId: string;
  runId: string;
  question: string;
  answer: string;
  tier: 1 | 2 | 3;
  factIds: string[];
  quoteChecks: {
    factId: string;
    quote: string;
    matched: boolean;
    origin?: "material" | "fact" | "missing";
  }[];
  needsReview?: boolean;
  verdict?: Verdict;
  verdictAt?: string;
  verdictNote?: string;
}
export interface Run {
  id: string;
  createdAt: string;
  model: string;
  promptVersion: string;
  input: Fact[];
  inferences: Inference[];
  status: "success";
}
export interface CaseRecord {
  withdrawnAt?: string;
  campaign?: Campaign;
  id: string;
  brandId: string;
  brandName: string;
  category: Category;
  type: CaseType;
  title: string;
  ip?: { name: string; kind: string };
  start: string;
  end?: string;
  dateBasis: "官宣" | "首见" | "推算" | "表格记载" | "待核实";
  imported?: {
    datasetId: string;
    externalId: string;
    batchLabel: string;
    fileName: string;
    fileSha256: string;
    payloadSha256: string;
    status: string;
    year: number | null;
    month: number | null;
  };
  material?: { label: string; value: string }[];
  mechanic?: string;
  threshold?: string;
  merch: string[];
  platforms: string[];
  kolNote?: string;
  stage: 0 | 1 | 2 | 3;
  factDerived?: ("mechanic" | "threshold" | "ip" | "merch" | "platforms")[];
  evidenceCount: number;
  ownerId: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  requestId: string;
  evidence: Evidence[];
  facts: Fact[];
  runs: Run[];
  briefs?: BriefLink[];
  signal: {
    reportPublished: boolean;
    reportEvidenceId?: string;
    reviewDueAt?: string;
    reviewedAt?: string;
  };
}
export interface BriefLink {
  snapshotVersion?: 2;
  ownerId?: string;
  id: string;
  title: string;
  createdAt: string;
  linkedAt: string;
  evidenceFingerprint?: string;
}
export type CaseSummary = Omit<CaseRecord, "evidence" | "facts" | "runs" | "material"> & {
  areaHint?: string;
};
export interface Draft {
  brand: string;
  category: Category;
  type: CaseType;
  title: string;
  ip: string;
  ipKind: string;
  start: string;
  end: string;
  observedAt: string;
  dateBasis: "官宣" | "首见" | "推算";
  mechanic: string;
  threshold: string;
  merch: string;
  platforms: string;
  kolNote: string;
  source: string;
  lowFields: string[];
  verbatim: string[];
}
export interface IngestJob {
  recoveryMessage?: string;
  id: string;
  requestId: string;
  ownerId: string;
  createdAt: string;
  status: "ready" | "committed";
  draft: Draft;
  evidence: Omit<Evidence, "caseId">;
  candidates: { id: string; title: string; score: number }[];
  duplicateCaseId?: string;
  caseId?: string;
  mode: "manual" | "model";
}
export function normalize(value: string) {
  return value.normalize("NFKC").replace(/\s/g, "").toLowerCase();
}
export function deriveStage(
  c: Pick<CaseRecord, "facts" | "evidence" | "runs">,
): CaseRecord["stage"] {
  const run = c.runs.at(-1);
  if (run?.inferences.length)
    return run.inferences.every((i) => i.verdict && !i.needsReview) ? 3 : 2;
  return c.facts.filter((f) => f.confirmedBy).length >= 3 && c.evidence.length >= 3 ? 1 : 0;
}
export function summary(c: CaseRecord): CaseSummary {
  const { evidence, facts, runs, material, ...s } = c;
  void evidence;
  void facts;
  void runs;
  const keys = ["适用地区", "地区", "适用地区／渠道", "活动范围", "地区与渠道"];
  const raw =
    facts?.find((f) => f.confirmedBy && keys.includes(f.key))?.value ||
    material?.find((f) => keys.includes(f.label))?.value ||
    "";
  const areaHint = raw
    .trim()
    .match(
      /^(全国|广州|深圳|厦门|上海|北京|成都|武汉|杭州|长沙|南京|福州)(?:市)?(?:指定门店|全市门店|门店|限定)?$/,
    )?.[1];
  return areaHint ? { ...s, areaHint } : s;
}
export function caseHitRate(c: CaseRecord, tier: number) {
  const rows = new Map(
    c.runs
      .flatMap((r) => r.inferences)
      .filter((i) => i.caseId === c.id)
      .map((i) => [i.id, i]),
  );
  return hitRate([...rows.values()], tier);
}
export function hitRate(rows: Inference[], tier: number) {
  const sample = rows.filter(
    (i) => i.tier === tier && !i.needsReview && i.verdict && i.verdict !== "无从得知",
  );
  return {
    count: sample.length,
    rate:
      sample.length < 5 ? null : sample.filter((i) => i.verdict === "证实").length / sample.length,
  };
}
export function checkQuotes(
  rows: Inference[],
  facts: Fact[],
  evidence: Evidence[],
  changedFactId?: string,
): Inference[] {
  return rows.map((row) => {
    const affected =
      !!changedFactId &&
      (row.factIds.includes(changedFactId) ||
        row.quoteChecks.some((q) => q.factId === changedFactId));
    if (changedFactId && !affected) return row;
    const quoteChecks: Inference["quoteChecks"] = row.quoteChecks.map((q) => {
      const f = facts.find((f) => f.id === q.factId && f.confirmedBy);
      const quote = normalize(q.quote);
      const original =
        !!quote &&
        f &&
        evidence.some(
          (e) =>
            f.evidenceIds.includes(e.id) && e.verbatim.some((t) => normalize(t).includes(quote)),
        );
      const rewritten = !!quote && f && normalize(f.value).includes(quote);
      return {
        ...q,
        matched: !!(original || rewritten),
        origin: original ? "material" : rewritten ? "fact" : "missing",
      };
    });
    const valid =
      row.factIds.length > 0 &&
      row.factIds.every(
        (id) =>
          facts.some((f) => f.id === id && f.confirmedBy) &&
          quoteChecks.some((q) => q.factId === id && q.matched),
      ) &&
      quoteChecks.length > 0 &&
      quoteChecks.every((q) => q.matched && row.factIds.includes(q.factId));
    return {
      ...row,
      quoteChecks,
      tier: valid ? row.tier : 3,
      ...(affected && row.verdict ? { needsReview: true } : {}),
    };
  });
}
/** Never merge historical cabinets by similarity. An exact registry entry takes precedence. */
export function resolveCabinet(name: string, brands: Brand[]) {
  const exact = brands.filter((b) =>
    [b.name, ...b.aliases].some((n) => normalize(n) === normalize(name)),
  );
  const configured = brandFor(name);
  const candidates = exact.length
    ? exact
    : configured
      ? brands.filter((b) => [b.name, ...b.aliases].some((n) => brandFor(n)?.id === configured.id))
      : [];
  if (candidates.length > 1) throw Error("AMBIGUOUS_BRAND");
  const known = candidates[0];
  return {
    known,
    name: known?.name ?? configured?.name ?? name,
    aliases: known?.aliases ?? configured?.aliases ?? [],
  };
}
export function matching(d: Draft, rows: CaseSummary[], brands: Brand[]) {
  const { known: brand } = resolveCabinet(d.brand, brands);
  return rows
    .filter(
      (c) =>
        (c.brandId === brand?.id || normalize(c.brandName) === normalize(d.brand)) &&
        c.type === d.type,
    )
    .map((c) => {
      let score = 0;
      if (d.ip && normalize(c.ip?.name || "") === normalize(d.ip)) score += 70;
      const a = normalize(c.title),
        b = normalize(d.title);
      if (a && b && (a.includes(b) || b.includes(a))) score += 50;
      else {
        const grams = (s: string) =>
          new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
        const x = grams(a),
          y = grams(b);
        if ([...x].filter((n) => y.has(n)).length / Math.max(x.size, y.size, 1) > 0.45) score += 40;
      }
      const t = Date.parse(d.observedAt);
      if (t >= Date.parse(c.start) - 864000000 && t <= Date.parse(c.end || c.start) + 864000000)
        score += 25;
      return { id: c.id, title: c.title, score };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}
export function recentMonths(now = new Date()) {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1));
    return d.toISOString().slice(0, 7);
  });
}
export function calendarLanes(rows: CaseSummary[]) {
  const ends: string[] = [];
  return [...rows]
    .filter((c) => validDate(c.start))
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((c) => {
      let lane = ends.findIndex((e) => e < c.start);
      if (lane < 0) lane = ends.length;
      ends[lane] = c.end || c.start;
      return { ...c, lane };
    });
}
export function clashes(a: CaseSummary, b: CaseSummary) {
  return (
    validDate(a.start) &&
    validDate(b.start) &&
    a.brandId !== b.brandId &&
    !!a.ip?.kind &&
    a.ip.kind === b.ip?.kind &&
    a.start <= (b.end || b.start) &&
    b.start <= (a.end || a.start)
  );
}
export function validDate(s: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}
export function validateDraft(raw: unknown): Draft {
  if (!raw || typeof raw !== "object") throw new Error("INVALID_FIELDS");
  const d = raw as Record<string, unknown>;
  const str = (key: string, max = 500) => {
    const x = d[key];
    if (x != null && typeof x !== "string") throw new Error("INVALID_FIELDS");
    return String(x || "")
      .trim()
      .slice(0, max);
  };
  const result = {
    brand: str("brand", 80),
    category: str("category") as Category,
    type: str("type") as CaseType,
    title: str("title", 160),
    ip: str("ip", 120),
    ipKind: str("ipKind", 20),
    start: str("start"),
    end: str("end"),
    observedAt: str("observedAt"),
    dateBasis: str("dateBasis") as Draft["dateBasis"],
    mechanic: str("mechanic"),
    threshold: str("threshold"),
    merch: str("merch"),
    platforms: str("platforms"),
    kolNote: str("kolNote"),
    source: str("source", 80),
    lowFields: [],
    verbatim: [],
  } satisfies Draft;
  if (
    !result.brand ||
    !result.title ||
    !categories.includes(result.category) ||
    !caseTypes.includes(result.type) ||
    !validDate(result.start) ||
    !validDate(result.observedAt) ||
    (result.end && (!validDate(result.end) || result.end < result.start)) ||
    !["官宣", "首见", "推算"].includes(result.dateBasis) ||
    !result.source
  )
    throw new Error("INVALID_FIELDS");
  return result;
}

/** Enforce the evidence ceiling on new output only. Cached historical runs retain their grade. */
export function gradeNewInference(
  rows: Inference[],
  facts: Fact[],
  evidence: Evidence[],
): Inference[] {
  return checkQuotes(rows, facts, evidence).map((row) => {
    if (row.tier !== 1) return row;
    const sources = new Set<string>();
    const grounded = new Set<string>();
    for (const q of row.quoteChecks) {
      const fact = facts.find((f) => f.id === q.factId);
      for (const e of evidence) {
        if (
          !fact?.evidenceIds.includes(e.id) ||
          !e.verbatim.some((t) => normalize(t).includes(normalize(q.quote)))
        )
          continue;
        grounded.add(q.factId);
        sources.add(e.xhs?.account || e.url?.split(/[?#]/)[0] || e.sha256 || e.id);
      }
    }
    return grounded.size < 2 || sources.size < 2 ? { ...row, tier: 2 } : row;
  });
}
