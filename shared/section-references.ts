export type SectionReference = { line: number; factId?: string; quote: string; source?: string };
/** The signed input is an editable snapshot. Never infer archive permissions, attribution
 * or truth from its text. Model-supplied reference objects are discarded. */
export function linkSectionInputs(sections: unknown[], message: string) {
  const lines = message.split(/\r?\n/);
  const cutoff = lines.findIndex((line) => line.startsWith("## 系统核验"));
  const entries = lines.slice(0, cutoff < 0 ? undefined : cutoff).flatMap((raw, index) => {
    const text = raw.trim();
    if (!text || /^(?:#|【|来源：|原文：)/.test(text)) return [];
    const m = text.match(/^\[事实 ([\w.-]{1,140})\] [^：\n]{1,50}：(.+)$/);
    const source =
      m && lines[index + 1]?.startsWith("来源：") ? lines[index + 1].slice(3, 203) : undefined;
    return [{ line: index + 1, text: m?.[2] ?? text, factId: m?.[1], source }];
  });
  for (const row of sections) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const section = row as { evidence?: unknown; inputReferences?: SectionReference[] };
    const refs = new Map<number, SectionReference>();
    for (const term of Array.isArray(section.evidence) ? section.evidence.slice(0, 12) : []) {
      if (typeof term !== "string" || term.trim().length < 3 || term.length > 80) continue;
      const matches = entries.filter((e) => e.text.includes(term.trim()));
      if (matches.length !== 1) continue;
      const { line, text, factId, source } = matches[0];
      const start = Math.max(0, text.indexOf(term.trim()) - 38);
      refs.set(line, {
        line,
        factId,
        source,
        quote:
          (start ? "…" : "") +
          text.slice(start, start + 160) +
          (text.length > start + 160 ? "…" : ""),
      });
    }
    section.inputReferences = [...refs.values()].slice(0, 4);
  }
}
export function referenceLines(refs?: SectionReference[], context?: ReferenceContext) {
  if (!Array.isArray(refs) || !refs.length) return ["本章未定位到唯一输入段落，依据待核。"];
  return refs
    .filter((r) => r && Number.isInteger(r.line) && typeof r.quote === "string")
    .map(
      (r) =>
        "输入第 " +
        r.line +
        " 行 · " +
        (r.factId ? "事实标记 " + r.factId : "个人补充") +
        " · “" +
        r.quote +
        "”" +
        (r.source ? " · " + r.source : "") +
        (archiveTarget(r, context) ? " · " + archiveTarget(r, context)!.caption : ""),
    );
}
export type ReferenceContext = ReturnType<
  typeof import("../lib/archive/workbench.ts").referenceContext
>;
export function archiveTarget(ref: SectionReference, context?: ReferenceContext) {
  if (!context || !ref?.factId || !ref.source || typeof ref.quote !== "string") return;
  const fact = context.facts.find(
    (f) => f.factId === ref.factId && f.source === ref.source && f.value === ref.quote,
  );
  if (!fact) return;
  return {
    path:
      "/c/" +
      encodeURIComponent(context.caseId) +
      "/research#fact-" +
      encodeURIComponent(fact.factId),
    caption: "本案 v" + context.version + " · 原文匹配 " + fact.ids.join("、"),
  };
}
