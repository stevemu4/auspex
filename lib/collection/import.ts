import { phaseEnd } from "../archive/corrections.ts";
import { literalCandidate } from "../archive/candidates.ts";
import { resolveCabinet } from "../archive/domain.ts";
import { digest, type CaseRepository } from "../archive/repository.ts";
import type {
  CaseRecord,
  Evidence,
  Campaign,
  PendingPhase,
  CampaignEvent,
} from "../archive/domain.ts";
import { brandFor, categoryNames, dayKey } from "./config.ts";
import { validDate } from "./analysis.ts";
import type { NewsItem, Proposal } from "./state.ts";
import { executionProof, contradicts, sentenceOf } from "./semantics.ts";
export { executionProof };
const exactDate = (v?: string) => !!v && validDate(v);
/** Journal entry written before every automatic archive write; see revert.ts. */
export type WriteEntry = {
  requestId: string;
  caseId: string;
  itemId: string;
  sourceUrl: string;
  reviewer: string;
  created: boolean;
  fromVersion: number;
  toVersion: number;
  addedEventIds: string[];
  addedEvidenceIds: string[];
  evidenceId?: string;
  openedPendingIds: string[];
  resolvedPendingIds: string[];
  updatedEvents?: {
    id: string;
    claim?: CampaignEvent["status"];
    before: { status: CampaignEvent["status"]; evidenceIds: string[]; note: string };
    after: { status: CampaignEvent["status"]; evidenceIds: string[]; note: string };
  }[];
  filledStart?: { start: string; dateBasis: CaseRecord["dateBasis"] };
  at: string;
};
type Phase = { kind: string; date?: string; end?: string; month?: string };
const phaseKey = (e: Phase) => [e.kind, e.date || "", e.end || "", e.month || ""].join("|");
export const pendingId = (e: { kind: string; date?: string; month?: string }) =>
  digest([e.kind, e.date || "", e.month || ""].join("|")).slice(0, 12);
const GAP_PREFIX = "待核阶段 · ";
const gapText = (g: PendingPhase) =>
  `${GAP_PREFIX}${g.kind}${g.date ? " " + g.date : g.month ? " " + g.month : ""}「${g.label}」：${g.reason}`;
/** Read structured gaps, migrating free-text lines written by the first patch revision. */
export function openPending(c: Pick<CaseRecord, "campaign">): PendingPhase[] {
  const list = [...(c.campaign?.pendingPhases || [])];
  for (const line of c.campaign?.gaps || []) {
    const m = line.match(/^待核阶段 · (\S+?)(?: (\d{4}-\d{2}(?:-\d{2})?))?(?:「(.*?)」)?：(.*)$/);
    if (!m) continue;
    const date = m[2]?.length === 10 ? m[2] : undefined,
      month = m[2]?.length === 7 ? m[2] : undefined;
    const id = pendingId({ kind: m[1], date, month });
    if (!list.some((g) => g.id === id))
      list.push({
        id,
        kind: m[1] as CampaignEvent["kind"],
        date,
        month,
        label: m[3] || "",
        reason: m[4],
        openedAt: "",
        status: "open",
      });
  }
  return list;
}
/** A new phase closes the gap for the same kind and the same day (or month). */
const closes = (g: PendingPhase, e: Phase) =>
  g.kind === e.kind &&
  (g.date
    ? e.date === g.date
    : g.month
      ? e.month === g.month || e.date?.slice(0, 7) === g.month
      : false);
/** Only this explicit path writes archive records; raw search output never does.
 * Merges only append evidence snapshots, phases and gap states. Title, theme, material, images and an
 * existing start date are never overwritten. */
export async function importItem(
  repo: CaseRepository,
  owner: string,
  item: NewsItem,
  p: Proposal,
  reviewer: string,
  targetId?: string,
  log?: (e: WriteEntry) => Promise<void>,
) {
  const b = brandFor(p.brand);
  if (
    !p.calendar ||
    ["business", "regulation", "insight"].includes(p.category) ||
    b?.id !== item.brand ||
    !b ||
    !p.title.trim() ||
    !p.events.length ||
    p.events.some((e) => e.date && !validDate(e.date))
  )
    throw Error("INVALID_FIELDS");
  const { known: brand } = resolveCabinet(b.name, await repo.brands());
  if (!brand) throw Error("INVALID_FIELDS");
  const verified = item.verification?.result?.activities || [];
  const excerpts = verified.length
    ? verified.flatMap((a) => [
        a.proposal.quotes.title,
        a.proposal.quotes.detail,
        ...a.eventProofs.flatMap((e) => [e.quote, e.yearQuote || ""]),
        ...Object.values(a.fieldProofs || {}).flat(),
      ])
    : Object.values(p.quotes);
  const now = new Date().toISOString(),
    today = now.slice(0, 10);
  const sha = digest(item.url + "\n" + item.body);
  const id =
    targetId ||
    "news-" +
      digest(
        b.id +
          "\n" +
          p.title +
          "\n" +
          JSON.stringify(p.events.map((e) => [e.date, e.month, e.kind])),
      ).slice(0, 24);
  const old = await repo.get(id);
  if (targetId && !old) throw Error("NOT_FOUND");
  if (old && old.brandId !== brand.id) throw Error("INVALID_FIELDS");
  // URL groups a source; URL + content hash identifies the snapshot that actually supports a phase.
  const snapshot = old?.evidence.find((e) => e.sha256 === sha && (e.url === item.url || !e.url));
  const baseId = "news-" + item.id,
    evId =
      snapshot?.id ||
      (old?.evidence.some((e) => e.id === baseId) ? baseId + "-" + sha.slice(0, 8) : baseId);
  const evidence: Evidence = {
    id: evId,
    caseId: id,
    kind: "link",
    url: item.url,
    text: item.title + "\n\n" + item.body,
    verbatim: [...new Set(excerpts.filter(Boolean))],
    source: item.sourceName,
    sourceLabel: reviewer === "collector" ? "自动核对原文 · 来源记载" : "人工确认入卷",
    observedAt: dayKey(new Date(item.capturedAt)),
    uploadedAt: now,
    uploadedBy: reviewer,
    sha256: sha,
  };
  // The phase's own proof, widened to its full sentence so a trimmed quote cannot hide 取消/尚未 beside it.
  // Without a verified per-phase quote, the sentence that carries the activity date is the proof.
  const proofFor = (e: Phase) => {
    for (const a of verified) {
      const i = a.proposal.events.findIndex((x) => phaseKey(x) === phaseKey(e));
      if (i >= 0) return sentenceOf(item.body, a.eventProofs[i]?.quote || "");
    }
    return p.quotes.date.trim() && item.body.includes(p.quotes.date)
      ? sentenceOf(item.body, p.quotes.date)
      : item.body;
  };
  // Write boundary (every path: new case, new phase, upgrade, post-review): a planned/recorded phase whose own
  // sentence says cancelled/postponed/not launched is never written as such. It becomes an open phase gap instead.
  const reversed = p.events.filter(
    (e) => e.kind !== "报道" && e.status !== "unverified" && contradicts(proofFor(e)),
  );
  const allEvents = p.events.map((e) => ({
    ...e,
    id: evId + "-" + digest(phaseKey(e)).slice(0, 8),
    evidenceIds: [evId],
  }));
  const phaseEvents = allEvents.filter((_, i) => !reversed.includes(p.events[i]));
  if (!allEvents.some((e) => e.kind !== "报道" && (e.date || e.month)))
    throw Error("INVALID_FIELDS");
  // Reversed phases that match an existing phase are attached there (flagged, status unchanged); others become gaps.
  const known = (e: Phase) => !!old?.campaign?.events.some((o) => phaseKey(o) === phaseKey(e));
  const dropped = [
    ...verified.flatMap((a) => a.droppedItems || []),
    ...reversed
      .filter((e) => !known(e))
      .map((e) => ({
        kind: e.kind,
        ...(e.date ? { date: e.date } : {}),
        ...(e.month ? { month: e.month } : {}),
        label: e.label,
        reason: "原文含取消/延期/未执行表述，不按已执行或预告写入",
      })),
  ];
  const pend = (prior: PendingPhase[], fresh: typeof phaseEvents) => {
    const list = prior.map((g) => ({ ...g }));
    const opened: string[] = [],
      resolved: string[] = [];
    for (const g of list)
      if (g.status === "open") {
        const by = fresh.find((e) => closes(g, e));
        if (by) {
          g.status = "resolved";
          g.resolvedAt = now;
          g.resolvedBy = by.id;
          resolved.push(g.id);
        }
      }
    for (const d of dropped) {
      const gid = pendingId(d);
      if (list.some((g) => g.id === gid)) continue;
      if (
        fresh.some((e) =>
          closes(
            { id: gid, ...d, kind: d.kind as CampaignEvent["kind"], openedAt: now, status: "open" },
            e,
          ),
        )
      )
        continue;
      list.push({
        id: gid,
        kind: d.kind as CampaignEvent["kind"],
        ...(d.date ? { date: d.date } : {}),
        ...(d.month ? { month: d.month } : {}),
        label: d.label,
        reason: d.reason,
        sourceUrl: item.url,
        openedAt: now,
        status: "open",
      });
      opened.push(gid);
    }
    return { list, opened, resolved };
  };
  const textGaps = (base: string[], list: PendingPhase[]) => [
    ...base.filter((g) => !g.startsWith(GAP_PREFIX)),
    ...list.filter((g) => g.status === "open").map(gapText),
  ];
  let record: CaseRecord, entry: WriteEntry;
  if (old) {
    const existing = old.campaign?.events || [];
    const fresh = phaseEvents.filter((e) => !existing.some((o) => phaseKey(o) === phaseKey(e)));
    // The same phase from another source: attach that source, and only upgrade planned→recorded on explicit
    // execution wording in this phase's own proof, published no earlier than the phase. Never downgrade.
    const published =
      item.sourcePublishedAt && Number.isFinite(Date.parse(item.sourcePublishedAt))
        ? dayKey(new Date(item.sourcePublishedAt))
        : "";
    const updates: NonNullable<WriteEntry["updatedEvents"]> = [];
    const events = existing.map((o) => {
      const e = allEvents.find((x) => phaseKey(x) === phaseKey(o));
      if (!e) return o;
      const proof = proofFor(e),
        reverse = contradicts(proof);
      // What this source itself supports for the phase; kept in the journal so a later rollback can re-derive status.
      const claim: CampaignEvent["status"] = reverse
        ? "unverified"
        : e.status === "recorded" &&
            executionProof(proof) &&
            (!published || !o.date || published >= o.date)
          ? "recorded"
          : e.status === "planned"
            ? "planned"
            : "unverified";
      const upgrade = o.status === "planned" && claim === "recorded";
      const attach = !o.evidenceIds.includes(evId);
      if (!upgrade && !attach) return o;
      // Reverse evidence never changes status, but the source is kept and flagged on the phase.
      const note = upgrade
        ? `${today} 执行来源确认（原为预告）`
        : reverse
          ? `${today} 另有来源含取消/延期/未执行表述，状态未改，待核`
          : "";
      const next = {
        ...o,
        status: upgrade ? ("recorded" as const) : o.status,
        evidenceIds: attach ? [...o.evidenceIds, evId] : o.evidenceIds,
        ...(note ? { note: [o.note, note].filter(Boolean).join("；") } : {}),
      };
      updates.push({
        id: o.id,
        claim,
        before: { status: o.status, evidenceIds: o.evidenceIds, note: o.note },
        after: { status: next.status, evidenceIds: next.evidenceIds, note: next.note },
      });
      return next;
    });
    const upgraded = events.filter(
      (e, i) => e.status === "recorded" && existing[i].status !== "recorded",
    );
    // Already-known events in the existing phases also close matching open gaps (e.g. a human added them).
    const g = pend(openPending(old), [
      ...fresh,
      ...upgraded.map((e) => ({ ...e, evidenceIds: e.evidenceIds })),
    ] as typeof phaseEvents);
    if (
      reversed.length &&
      !fresh.some((e) => e.kind !== "报道") &&
      !updates.length &&
      !g.opened.length
    )
      throw Error("REVERSE_EVIDENCE");
    if (snapshot && !fresh.length && !updates.length && !g.opened.length && !g.resolved.length)
      return old;
    // Table/manual records may predate the campaign model; create it instead of discarding phases.
    const base: Campaign = old.campaign || {
      version: 1,
      category: "类型待核",
      tags: [],
      context: old.title,
      dateNote: "阶段由自动补证追加；原记录未拆分阶段，原字段保留。",
      reviewedAt: today,
      coverageThrough: today,
      events: [],
      gaps: [],
    };
    const proven = [...fresh, ...upgraded];
    const first =
      proven
        .filter((e) => e.kind !== "报道" && e.date && e.status === "recorded")
        .map((e) => e.date!)
        .sort()[0] || "";
    const fill =
      !exactDate(old.start) && first
        ? {
            start: first,
            end: phaseEnd(phaseEvents, first),
            dateBasis: (proven.find((e) => e.date === first)?.kind === "官宣"
              ? "官宣"
              : "首见") as CaseRecord["dateBasis"],
          }
        : undefined;
    record = {
      ...old,
      ...(fill || {}),
      evidence: snapshot ? old.evidence : [...old.evidence, evidence],
      updatedBy: reviewer,
      campaign: {
        ...base,
        events: [...(old.campaign ? events : []), ...fresh],
        pendingPhases: g.list,
        gaps: textGaps(base.gaps, g.list),
        sourceCheckedAt: today,
        reviewNote: [
          base.reviewNote,
          `${today} 新增来源由${reviewer === "collector" ? "自动核对" : "人工确认"}归入${fresh.length ? "，追加" + fresh.length + "个阶段" : ""}${upgraded.length ? "，" + upgraded.length + "个预告阶段由执行来源确认" : ""}${g.resolved.length ? "，关闭" + g.resolved.length + "个待核阶段" : ""}；原主题与正文保留。`,
        ]
          .filter(Boolean)
          .join("\n"),
      },
    };
    // Content-addressed request id: a retry of the same write is idempotent, a later new phase is not swallowed.
    const requestId =
      "collect-" +
      digest(
        item.id +
          "|" +
          id +
          "|" +
          sha +
          "|" +
          JSON.stringify(fresh.map(phaseKey)) +
          "|" +
          JSON.stringify([g.opened, g.resolved, updates.map((u) => [u.id, u.after])]),
      ).slice(0, 32);
    entry = {
      requestId,
      caseId: id,
      itemId: item.id,
      sourceUrl: item.url,
      reviewer,
      created: false,
      fromVersion: old.version,
      toVersion: old.version + 1,
      addedEventIds: fresh.map((e) => e.id),
      addedEvidenceIds: snapshot ? [] : [evId],
      evidenceId: evId,
      openedPendingIds: g.opened,
      resolvedPendingIds: g.resolved,
      ...(updates.length ? { updatedEvents: updates } : {}),
      ...(fill ? { filledStart: fill } : {}),
      at: now,
    };
    if (log) await log(entry);
    return repo.save(record, old.version, requestId);
  }
  if (!phaseEvents.some((e) => e.kind !== "报道" && (e.date || e.month)))
    throw Error(reversed.length ? "REVERSE_EVIDENCE" : "INVALID_FIELDS");
  const first =
    phaseEvents
      .filter((e) => e.kind !== "报道" && e.date)
      .map((e) => e.date!)
      .sort()[0] || ""; // unchanged for new cases
  const g = pend([], phaseEvents);
  record = {
    id,
    brandId: brand.id,
    brandName: brand.name,
    category: brand.category,
    type: p.ip ? "联名" : p.category === "new-products" ? "新品" : "节点",
    title: brand.name + "｜" + p.title,
    ...(p.ip ? { ip: { name: p.ip, kind: "联名" } } : {}),
    start: first,
    dateBasis: "表格记载",
    merch: p.merch ? [p.merch] : [],
    platforms: [item.sourceName],
    stage: 0,
    evidenceCount: 1,
    ownerId: owner,
    updatedBy: reviewer,
    createdAt: now,
    updatedAt: now,
    version: 0,
    requestId: "",
    evidence: [evidence],
    // Only propose literal passages from the actual source. A collector cannot confirm a fact.
    facts: (
      [
        ["产品", p.product],
        ["机制", p.mechanic],
        ["周边", p.merch],
        ["联名对象", p.ip],
        ["杯材／包装", p.packaging],
        ["适用地区", p.scope],
      ] as const
    ).flatMap(([key, raw]) => {
      const value = literalCandidate(key, raw);
      if (!value || !evidence.text?.includes(value)) return [];
      return [
        {
          id: "candidate-" + digest(evId + "|" + key + "|" + value).slice(0, 24),
          caseId: id,
          key,
          value,
          evidenceIds: [evId],
          confidence: "low" as const,
        },
      ];
    }),
    runs: [],
    signal: { reportPublished: false },
    material: [
      { label: "核心主题", value: p.theme || p.title },
      { label: "主推产品", value: p.product || "来源未明确" },
      { label: "门槛与权益", value: p.mechanic || "来源未明确" },
      { label: "地区与渠道", value: p.scope || "范围待核" },
      { label: "杯材 / 包装", value: p.packaging || "来源未明确" },
      { label: "周边 / 物料", value: p.merch || "来源未明确" },
    ],
    campaign: {
      version: 1,
      category: p.ip
        ? "IP联名"
        : {
            "new-products": "产品上新",
            campaigns: "主题营销",
            pricing: "价格促销",
            stores: "门店活动",
          }[p.category] || "类型待核",
      tags: [categoryNames[p.category]],
      context: p.theme || p.title,
      dateNote: "活动日期来自原文；新闻发布时间独立保留。",
      reviewedAt: today,
      coverageThrough: today,
      sourceCheckedAt: today,
      events: phaseEvents,
      pendingPhases: g.list,
      gaps: textGaps(["销量与市场效果未知；图片另行核对"], g.list),
      reviewNote: p.reason,
    },
  };
  const requestId = "collect-" + digest(item.id + "|" + id).slice(0, 32);
  entry = {
    requestId,
    caseId: id,
    itemId: item.id,
    sourceUrl: item.url,
    reviewer,
    created: true,
    fromVersion: 0,
    toVersion: 1,
    addedEventIds: phaseEvents.map((e) => e.id),
    addedEvidenceIds: [evId],
    evidenceId: evId,
    openedPendingIds: g.opened,
    resolvedPendingIds: [],
    at: now,
  };
  if (log) await log(entry);
  return repo.save(record, 0, requestId);
}
