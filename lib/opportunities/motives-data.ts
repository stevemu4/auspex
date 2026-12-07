export const motiveTopics = ["主动换鸭", "晒收藏", "跨店", "盲抽", "缺货与错发"] as const;
export const motiveStatuses = ["行为观察", "复访意愿", "活动规则", "参与阻力"] as const;
export type MotiveFields = {
  title: string;
  topic: string;
  status: string;
  brand: string;
  fact: string;
  interpretation: string;
  sourceTitle: string;
  sourceUrl: string;
  sourceDate: string;
  caseId?: string;
  campaignId?: string;
};
export type VisibleMotiveCase = {
  id: string;
  title: string;
  href?: string;
  referenceId?: string;
  imported?: { externalId?: string; datasetId?: string } | null;
};
export type MotiveEntry = {
  id: string;
  fields: MotiveFields;
  linkedCase?: { id: string; title: string; href: string };
  team: boolean;
};

const requiredLengths = {
  title: 100,
  brand: 80,
  fact: 1000,
  interpretation: 800,
  sourceTitle: 160,
  sourceUrl: 2048,
  sourceDate: 10,
} as const;
export function motiveValidationError(fields: Record<string, string>): string {
  if (
    !motiveTopics.some((x) => x === fields.topic) ||
    !motiveStatuses.some((x) => x === fields.status)
  )
    return "请选择动机和证据类型。";
  for (const [key, limit] of Object.entries(requiredLengths)) {
    if (!fields[key]?.trim() || fields[key].trim().length > limit)
      return "请补齐必填字段，并核对文字长度。";
  }
  if ((fields.caseId?.length ?? 0) > 160) return "请选择有效的关联案卷。";
  try {
    const url = new URL(fields.sourceUrl);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      /[\s\\]/u.test(fields.sourceUrl.trim())
    )
      return "请填写完整的公开 HTTP 或 HTTPS 来源网址。";
  } catch {
    return "请填写完整的公开 HTTP 或 HTTPS 来源网址。";
  }
  const date = fields.sourceDate.trim();
  const timestamp = Date.parse(date + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== date
  )
    return "请核对来源的发布日期。";
  return "";
}

export function linkMotiveCase(item: VisibleMotiveCase | undefined) {
  if (!item) return undefined;
  return { id: item.id, title: item.title, href: `/c/${encodeURIComponent(item.id)}` };
}
export function getMotiveEntries(
  published: readonly MotiveEntry[],
  shared: readonly { id: string; fields: Record<string, string> }[],
  cases: readonly VisibleMotiveCase[],
): MotiveEntry[] {
  const byId = new Map(cases.map((item) => [item.id, item]));
  const visible = new Map(published.map((record) => [record.id, record]));
  for (const record of shared) {
    if (motiveValidationError(record.fields)) continue;
    const fields = record.fields as MotiveFields;
    const linkedCase = linkMotiveCase(fields.caseId ? byId.get(fields.caseId) : undefined);
    if (fields.caseId && !linkedCase) continue;
    visible.set(record.id, { id: record.id, fields, linkedCase, team: true });
  }
  return [...visible.values()];
}

export function filterMotiveEntries(
  entries: readonly MotiveEntry[],
  topic: string,
  status: string,
  query: string,
) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(({ fields, linkedCase }) => {
    if ((topic && fields.topic !== topic) || (status && fields.status !== status)) return false;
    const text = [
      fields.title,
      fields.brand,
      fields.topic,
      fields.status,
      fields.fact,
      fields.interpretation,
      fields.sourceTitle,
      linkedCase?.title,
    ]
      .join(" ")
      .toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}
