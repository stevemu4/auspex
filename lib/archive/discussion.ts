import type { CaseRecord, CaseSummary } from "./domain.ts";
import { activityDate } from "./activity-view.ts";
export const roles = ["待核", "支持", "反例", "背景"] as const;
export type Citation = { record: CaseRecord; source: number; role: (typeof roles)[number] };
export function discussionKey(rows: CaseSummary[]) {
  return JSON.stringify(rows.map((c) => [c.id, c.version]));
}
export function discussionText(
  rows: CaseSummary[],
  citations: Citation[],
  notes: string[],
  origin: string,
) {
  if (
    rows.length < 2 ||
    rows.length !== citations.length ||
    discussionKey(rows) !== discussionKey(citations.map((c) => c.record))
  )
    throw Error("案卷版本已变化，请刷新后核对。");
  const lines = [
    "AUSPEX · 研究摘录",
    "研究问题",
    notes[0].trim() || "未填写",
    "",
    "案卷与来源（角色由整理人指定）",
  ];
  citations.forEach(({ record: r, role, source }, i) => {
    const e = r.evidence[source];
    if ((e && e.caseId !== r.id) || (!e && (r.evidence.length || role !== "待核")))
      throw Error("材料不可用，请重新核对。");
    lines.push(
      "",
      String(i + 1) + ". " + r.brandName + " · " + r.title + " · v" + r.version + " [" + role + "]",
      activityDate(r),
      "机制　" + (r.mechanic || "待核"),
      "门槛　" + (r.threshold || "待核"),
      origin + "/c/" + encodeURIComponent(r.id) + "/research",
    );
    if (e)
      lines.push(
        "材料 " + (source + 1) + "　" + e.source + " · " + e.observedAt + " · " + e.id,
        "原文节选　" + excerpt(r, source),
      );
    else lines.push("尚无原始材料");
  });
  return [
    ...lines,
    "",
    "研究判断（待验证）",
    notes[1].trim() || "未填写",
    "",
    "适用条件与反例",
    notes[2].trim() || "未填写",
    "",
    "下一步验证",
    notes[3].trim() || "未填写",
  ].join("\n");
}
export function excerpt(r: CaseRecord, index: number) {
  const e = r.evidence[index];
  const text = e?.text || e?.verbatim.join(" ") || "无文字节选，请回案卷查看原始附件。";
  let result = "",
    length = 0;
  for (const char of text) {
    if (length++ === 320) return result + "…";
    result += char;
  }
  return result;
}
