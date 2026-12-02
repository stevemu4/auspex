import type { CaseSummary } from "./domain.ts";
import { campaignEvents, eventInMonth } from "./campaign-view.ts";
export interface AuditLead {
  brandId: string;
  brand: string;
  month: string;
  title: string;
  reason: string;
  source: { url: string; name: string };
  status: string;
}
export function monthCoverage(
  cases: CaseSummary[],
  month: string,
  brandId = "",
  leads: AuditLead[] = [],
) {
  const scoped = cases.filter((c) => !brandId || c.brandId === brandId);
  const recorded = scoped.filter((c) =>
    campaignEvents(c).some(
      (e) => e.kind !== "报道" && e.status === "recorded" && eventInMonth(e, month),
    ),
  );
  const planned = scoped.filter(
    (c) =>
      !recorded.some((r) => r.id === c.id) &&
      campaignEvents(c).some(
        (e) => e.kind !== "报道" && e.status === "planned" && eventInMonth(e, month),
      ),
  );
  const uncertain = scoped.filter((c) =>
    campaignEvents(c).some(
      (e) => e.kind !== "报道" && e.status === "unverified" && eventInMonth(e, month),
    ),
  );
  return {
    recorded,
    planned,
    uncertain,
    leads: leads.filter((l) => l.month === month && (!brandId || l.brandId === brandId)),
  };
}
export function coverageMessage({
  month,
  count,
  filtered,
  audited,
  pending,
}: {
  month: string;
  count: number;
  filtered: boolean;
  audited: boolean;
  pending: number;
}) {
  if (filtered && count === 0)
    return {
      title: "当前筛选未匹配已收录活动",
      text: "可清除关键词或活动类型再查看。筛选结果不代表品牌没有活动。",
    };
  if (!audited)
    return {
      title: count ? "当前月份的已收录资料" : "本月尚未收录活动",
      text: "本月不在本轮逐月核查范围内；空白不代表没有发生。",
    };
  if (count === 0)
    return {
      title: "本月尚未收录可归档的活动",
      text: pending
        ? `仍有 ${pending} 条线索待核实，可在下方查看来源。未收录不代表品牌没有活动。`
        : "已检索公开来源，本轮仍缺足够证据；不代表品牌没有活动。",
    };
  return {
    title: month === "2026-10" ? "本月已收录资料 · 历史核查至 10 月 21 日" : "本月已收录资料",
    text: "来源记载、仅预告与待核分别保留。已收录数量不代表品牌实际活动总量。",
  };
}
