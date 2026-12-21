import type { Brand, CaseRecord, CaseSummary } from "./domain.ts";
import type {
  Dossier,
  MarketingCase,
  VerificationStatus,
} from "../../app/archive-ui/archive-room/types.ts";

import { brandColor } from "./brand-colors.ts";
import { activityTimeKey } from "./activity-view.ts";
export function roomCase(c: CaseSummary, record?: CaseRecord): MarketingCase {
  const facts = record?.facts.filter((f) => f.confirmedBy) ?? [];
  const sources = record?.evidence ?? [];
  const run = record?.runs.at(-1);
  const judgments = run?.inferences ?? [];
  const checked = judgments.filter((i) => i.verdict && !i.needsReview);
  const status: VerificationStatus = !checked.length
    ? "pending"
    : checked.length < judgments.length
      ? "partial"
      : checked.every((i) => i.verdict === "无从得知")
        ? "unverifiable"
        : "verified";
  return {
    record,
    importedRecord: record?.imported
      ? {
          id: record.id,
          imported: record.imported,
          material: record.material,
          evidence: record.evidence,
        }
      : undefined,
    tableStatus: c.imported?.status,
    dateLabel:
      c.imported && !c.start
        ? c.imported.year
          ? `${c.imported.year}${c.imported.month ? "." + String(c.imported.month).padStart(2, "0") : ""} · 首日未核实`
          : "日期待核实"
        : undefined,
    id: c.id,
    title: c.title,
    date: c.start,
    endDate: c.end,
    activityType: c.type,
    summary: `日期依据：${c.dateBasis}。${c.mechanic ? `登记机制：${c.mechanic}` : "具体动作与判断以卷内已确认材料为准。"}`,
    loadState: record ? "ready" : "loading",
    sourceCount: record?.evidence.length ?? c.evidenceCount,
    materialStatus: c.stage === 0 ? "thin" : "sufficient",
    actions: facts.map((f) => ({
      id: f.id,
      date: "",
      text: `${f.key}：${f.value}`,
      sourceIds: f.evidenceIds.filter((id) => sources.some((s) => s.id === id)),
    })),
    sources: sources.map((e) => ({
      id: e.id,
      label: e.sourceLabel,
      kind: e.kind === "image" ? "图片材料" : e.kind === "link" ? "链接材料" : "文字材料",
      title: e.source || "未注明来源",
      publisher: "观察日期",
      date: e.observedAt.slice(0, 10),
      note: e.text,
      url: /^https?:\/\//i.test(e.url ?? "") ? e.url : undefined,
    })),
    inferences: judgments.map((i) => ({
      id: i.id,
      level: i.tier === 1 ? "presumed" : i.tier === 2 ? "speculative" : "conjecture",
      text: `${i.question}：${i.answer}`,
      basis:
        i.factIds
          .map((id) => {
            const f = run?.input.find((f) => f.id === id);
            return f ? `「${f.value}」` : `${id}（原始依据缺失）`;
          })
          .join("；") || "未记录依据",
      sourceIds: [
        ...new Set(
          (run?.input ?? []).filter((f) => i.factIds.includes(f.id)).flatMap((f) => f.evidenceIds),
        ),
      ].filter((id) => sources.some((s) => s.id === id)),
      verification: i.verdict
        ? `${i.needsReview ? "依据已变更，需复核 · 原回验 " : ""}${i.verdict}${i.verdictNote ? ` · ${i.verdictNote}` : ""}`
        : "待回验",
      citationWarning: i.quoteChecks.some((q) => !q.matched)
        ? "存在未匹配的引文，请打开完整案卷核对。"
        : undefined,
    })),
    verification: {
      status,
      note: judgments.length
        ? `${judgments.length} 条判断中，${checked.length} 条已记录回验；证实 ${checked.filter((i) => i.verdict === "证实").length} 条，证伪 ${checked.filter((i) => i.verdict === "证伪").length} 条，无从得知 ${checked.filter((i) => i.verdict === "无从得知").length} 条。已回验不等于判断被证实。`
        : "尚无已保存的反推判断。",
    },
  };
}
export function roomDossiers(
  brands: Brand[],
  cases: CaseSummary[],
  records: Record<string, CaseRecord>,
  preview: boolean,
  counts?: Record<string, number>,
): Dossier[] {
  return brands
    .map((b, i) => ({
      id: b.id,
      brand: b.name,
      caseCount: counts?.[b.id],
      category: "茶饮",
      tint: brandColor(b.name),
      tabOffset: (i * 0.31) % 0.8,
      fictional: preview,
      cases: cases
        .filter((c) => c.brandId === b.id)
        .sort((a, b) => activityTimeKey(b).localeCompare(activityTimeKey(a)))
        .map((c) => roomCase(c, records[c.id]?.version >= c.version ? records[c.id] : undefined)),
    }))
    .filter((d) => (d.caseCount ?? d.cases.length) > 0);
}
