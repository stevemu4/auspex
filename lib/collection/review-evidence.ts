import { digest, BlobCaseRepository, type ObjectStore } from "../archive/repository.ts";
import type { CaseRecord, Evidence } from "../archive/domain.ts";
import { brandFor } from "./config.ts";
import { CollectionStore, type NewsItem } from "./state.ts";
import { distinctivePieces, reviewDue } from "./review.ts";

export type SourceExcerpt = { url: string; text: string };
export type ReviewEvidence = { original: string; sources: string[] };
type Baseline = { items: Record<string, ReviewEvidence> };
const clean = (s?: string | null) => (s || "").normalize("NFKC").replace(/\s+/g, " ").trim();
export const caseExcerpt = (e: Evidence): SourceExcerpt => ({
  url: clean(e.url || e.imageUrl),
  text: [e.text, ...(e.verbatim || []), e.xhs?.body, e.caption, e.kind === "image" ? e.sha256 : ""]
    .map(clean)
    .filter(Boolean)
    .join("\n"),
});
const hash = (value: unknown) => digest(JSON.stringify(value));
export function snapshot(n: NewsItem, sources: SourceExcerpt[]): ReviewEvidence {
  return {
    original: hash([
      clean(n.url),
      clean(n.title),
      clean(n.body),
      clean(n.sourcePublishedAt || (n.sourceId?.startsWith("xhs-") ? n.publishedAt : "")),
    ]),
    sources: [
      ...new Set(
        sources.filter((s) => s.url || s.text).map((s) => hash([clean(s.url), clean(s.text)])),
      ),
    ].sort(),
  };
}
export function changed(previous: ReviewEvidence, current: ReviewEvidence) {
  return (
    previous.original !== current.original ||
    current.sources.some((s) => !previous.sources.includes(s))
  );
}
const open = (n: NewsItem) =>
  ["review", "error"].includes(n.status) &&
  !n.reviewer &&
  !["applying", "conflict"].includes(n.verification?.state || "");
const baselineKey = "review-evidence-baseline";
export async function evidenceQueue(
  state: CollectionStore,
  repo: BlobCaseRepository,
  inbox: NewsItem[],
) {
  const candidates = inbox.filter((n) => open(n) && n.fullText);
  const cases = candidates.length ? await repo.list() : [];
  const byBrand = new Map<string, typeof cases>();
  for (const c of cases) {
    const brand = brandFor(c.brandName)?.id;
    if (brand) {
      const list = byBrand.get(brand) || [];
      list.push(c);
      byBrand.set(brand, list);
    }
  }
  const markers = new Map(
    cases.map((c) => {
      const pieces = distinctivePieces(c),
        longest = Math.max(0, ...pieces.map((x) => x.length));
      return [c.id, pieces.filter((x) => x.length === longest)];
    }),
  );
  const related = new Map<string, string[]>(),
    needed = new Set<string>();
  for (const n of candidates) {
    const body = clean(n.title + " " + n.body)
      .replace(/\s/g, "")
      .toLowerCase();
    const ids = n.targetCaseId
      ? [n.targetCaseId]
      : (byBrand.get(n.brand) || [])
          .filter(
            (c) =>
              c.id === n.caseId ||
              n.verification?.result?.activities.some((a) => a.targetId === c.id) ||
              markers.get(c.id)?.some((key) => body.includes(key)),
          )
          .map((c) => c.id);
    related.set(n.id, ids);
    ids.forEach((id) => needed.add(id));
  }
  const rows = cases.filter((c) => needed.has(c.id));
  const records = repo.store.getMany
    ? await repo.store.getMany<CaseRecord>(
        rows.map(
          (c) =>
            repo.root +
            "cases/" +
            c.id +
            "/versions/" +
            String(c.version).padStart(10, "0") +
            ".json",
        ),
      )
    : await Promise.all(rows.map((c) => repo.get(c.id)));
  if (records.some((c) => !c)) throw Error("CASE_EVIDENCE_UNAVAILABLE");
  const excerpts = new Map(records.map((c) => [c!.id, c!.evidence.map(caseExcerpt)]));
  const byUrl = new Map(inbox.filter((n) => !n.activityParentId).map((n) => [n.url, n]));
  const children = new Map<string, NewsItem[]>();
  for (const n of inbox)
    if (n.parentId && !n.activityParentId) {
      const list = children.get(n.parentId) || [];
      list.push(n);
      children.set(n.parentId, list);
    }
  // An independently discovered source can corroborate an already identified campaign too.
  const sourceGroups = new Map<string, Set<string>>();
  const groups = (n: NewsItem) => {
    const keys = [];
    if (n.targetCaseId) keys.push("case/" + n.targetCaseId);
    if (n.caseId) keys.push("case/" + n.caseId);
    const title = clean(n.title);
    if (title.length >= 6) keys.push(n.brand + "/" + title);
    return keys;
  };
  for (const n of byUrl.values())
    if (/^https?:/.test(n.url) && n.fullText) {
      for (const key of groups(n)) {
        const urls = sourceGroups.get(key) || new Set();
        urls.add(n.url);
        sourceGroups.set(key, urls);
      }
    }
  const context = (n: NewsItem) => {
    const links = new Set([
      ...(n.verification?.alternativeUrls || []),
      ...(children.get(n.id) || []).map((s) => s.url),
    ]);
    for (const key of [...groups(n), ...(related.get(n.id) || []).map((id) => "case/" + id)])
      for (const url of sourceGroups.get(key) || []) links.add(url);
    links.delete(n.url);
    const supplemental = [...links].sort().map((url) => {
      const s = byUrl.get(url);
      return { url, text: s ? [s.title, s.body].map(clean).filter(Boolean).join("\n") : "" };
    });
    const archive = (related.get(n.id) || []).flatMap((id) => excerpts.get(id) || []);
    return {
      supplemental,
      fingerprint: snapshot(n, [...supplemental, ...archive]),
      related: related.get(n.id) || [],
    };
  };
  let baseline = await state.read<Baseline>(baselineKey);
  if (!baseline) {
    const items: Baseline["items"] = {};
    for (const n of candidates)
      if (
        n.verification?.state === "waiting" &&
        n.verification.checkedAt &&
        !n.verification.evidence
      )
        items[n.id] = context(n).fingerprint;
    baseline = await state.save(baselineKey, { items });
  }
  const previous = (n: NewsItem) => n.verification?.evidence || baseline.items[n.id];
  const eligible = (n: NewsItem) => {
    if (!open(n) || !n.fullText) return false;
    if (n.verification?.technicalRetries && !reviewDue(n)) return false;
    const before = previous(n);
    return before ? changed(before, context(n).fingerprint) : reviewDue(n);
  };
  return { context, eligible, previous, baselineCount: Object.keys(baseline.items).length };
}
export async function prepareReviewEvidence(store: ObjectStore, owner: string) {
  const state = new CollectionStore(store, owner);
  const lease = await state.lease("review-evidence-baseline");
  if (!lease) return { state: "busy" };
  try {
    const inbox = await state.list<NewsItem>("items");
    const q = await evidenceQueue(state, new BlobCaseRepository(store, owner), inbox);
    return { state: "ready", baseline: q.baselineCount, eligible: inbox.filter(q.eligible).length };
  } finally {
    await state.release(lease.token);
  }
}
