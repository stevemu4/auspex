import type { CaseRecord } from "./domain.ts";

export function caseEvidenceFingerprint(c: CaseRecord) {
  // Stable source comparison excludes plan links, verdicts and other metadata.
  return JSON.stringify({
    brand: c.brandName,
    title: c.title,
    facts: c.facts
      .filter((f) => f.confirmedBy)
      .map((f) => ({ id: f.id, key: f.key, value: f.value, evidenceIds: f.evidenceIds })),
    evidence: c.evidence.map((e) => ({
      id: e.id,
      source: e.source,
      observedAt: e.observedAt,
      url: e.url,
      verbatim: e.verbatim,
    })),
  });
}
const fields: Record<string, string> = {
  start: "timeline",
  end: "timeline",
  ip: "campaign",
  title: "campaign",
  mechanic: "mechanism",
  threshold: "mechanism",
  merch: "visual",
  platforms: "channels",
  kolNote: "kol",
  周期: "timeline",
  "联名 IP": "campaign",
  营销机制: "mechanism",
  "营销机制／权益": "mechanism",
  参与门槛: "mechanism",
  项目概况: "campaign",
  活动时间线: "timeline",
  主推产品: "campaign",
  核心主题: "campaign",
  门槛与权益: "mechanism",
  地区与渠道: "channels",
  "杯材 / 包装": "visual",
  "周边 / 物料": "visual",
  产品: "campaign",
  核心产品: "campaign",
  "杯材／包装": "visual",
  传播与渠道: "channels",
  适用地区: "channels",
  机制: "mechanism",
  门槛: "mechanism",
  开始日期: "timeline",
  结束日期: "timeline",
  联名对象: "campaign",
  活动机制: "mechanism",
  购买门槛: "mechanism",
  周边: "visual",
  平台: "channels",
  达人: "kol",
};
export function caseToBriefForm(
  c: CaseRecord,
): Record<string, string> & { brand: string; project: string } {
  const form: Record<string, string> & { brand: string; project: string } = {
    brand: c.brandName,
    project: c.title,
  };
  for (const f of c.facts.filter((f) => f.confirmedBy)) {
    const key = Object.hasOwn(fields, f.key) ? fields[f.key] : "extra";
    const sources = c.evidence
      .filter((e) => f.evidenceIds.includes(e.id))
      .map((e) => `${e.id} · ${e.source} · 观察于 ${e.observedAt}${e.url ? " · " + e.url : ""}`)
      .join("；");
    const excerpt = c.evidence
      .filter((e) => f.evidenceIds.includes(e.id))
      .map(
        (e) =>
          e.verbatim.find((v) => v.includes(f.value)) || (e.text?.includes(f.value) ? f.value : ""),
      )
      .find(Boolean);
    const line = `[事实 ${f.id}] ${f.key}：${f.value}\n来源：${sources || "未记录来源，需补证"}${excerpt ? "\n原文：" + excerpt.slice(0, 500) : ""}`;
    form[key] = [form[key], line].filter(Boolean).join("\n\n");
  }
  return form;
}

// Called only after readableCase. A saved plan contains no trusted link targets.
export function referenceContext(c: CaseRecord) {
  return {
    caseId: c.id,
    version: c.version,
    facts: c.facts.flatMap((f) => {
      if (!f.confirmedBy || f.caseId !== c.id || !f.value.trim() || /\r|\n/.test(f.value))
        return [];
      const evidence = c.evidence.filter((e) => f.evidenceIds.includes(e.id));
      if (!evidence.length || new Set(f.evidenceIds).size !== evidence.length) return [];
      const source = evidence
        .map((e) => `${e.id} · ${e.source} · 观察于 ${e.observedAt}${e.url ? " · " + e.url : ""}`)
        .join("；");
      const ids = evidence
        .filter((e) => e.text?.includes(f.value) || e.verbatim?.some((v) => v.includes(f.value)))
        .map((e) => e.id);
      return ids.length && source.length <= 200
        ? [{ factId: f.id, value: f.value, source, ids }]
        : [];
    }),
  };
}
