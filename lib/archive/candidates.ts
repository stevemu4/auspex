import type { CaseRecord } from "./domain.ts";
const mappings = new Map([
  ["主推产品", "产品"],
  ["门槛与权益", "机制"],
  ["地区与渠道", "适用地区"],
  ["杯材 / 包装", "杯材／包装"],
  ["周边 / 物料", "周边"],
  ["联名对象", "联名对象"],
  ["核心主题", "项目概况"],
]);
export function literalCandidate(key: string, value: string | undefined) {
  const text = value?.trim();
  return key &&
    text &&
    text.length >= 2 &&
    text.length <= 500 &&
    !/^(来源未明确|无|不详|未知|待核|范围待核|待核实)$/.test(text)
    ? text
    : "";
}
export function suggestions(c: CaseRecord) {
  const used = new Set(c.facts.map((f) => f.key));
  return (c.material ?? []).flatMap((m) => {
    const key = mappings.get(m.label);
    if (!key || used.has(key)) return [];
    const value = literalCandidate(key, m.value);
    if (!value) return [];
    const evidenceIds = c.evidence
      .filter((e) => e.text?.includes(value) || e.verbatim?.some((t) => t.includes(value)))
      .map((e) => e.id);
    if (!evidenceIds.length) return [];
    used.add(key);
    return [{ caseId: c.id, key, value, evidenceIds, confidence: "low" as const }];
  });
}
