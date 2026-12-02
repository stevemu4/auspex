export const metricUnits = {
  产品销量: "杯",
  门店总出杯: "杯",
  单店日均销量: "杯/店/日",
  内容互动: "次",
  话题曝光: "次",
  "GMV 日环比": "%",
  "GMV 月同比": "%",
  首日销售杯量占比: "%",
} as const;
export const windows = [
  "活动当天",
  "首日",
  "40 小时",
  "3 天",
  "7 天",
  "14 天",
  "截至披露日累计",
  "披露未列明",
] as const;
export const coverages = ["项目汇总", "指定市场门店", "活动门店", "跨平台", "单一平台"] as const;
export const qualifiers = ["等于", "超过", "接近", "约"] as const;

export function formatValue(fields: Record<string, string>) {
  const n = Number(fields.value);
  const units = metricUnits[fields.metric as keyof typeof metricUnits] ?? "";
  const scaled = Math.abs(n) >= 10000 && units !== "%";
  return `${fields.qualifier === "等于" ? "" : fields.qualifier} ${new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 5 }).format(scaled ? n / 10000 : n)}${scaled ? " 万" : ""} ${units}`.trim();
}
export function compareMetrics(a: Record<string, string>, b: Record<string, string>) {
  if (a.metric !== b.metric)
    return `指标不同：左侧记录${a.metric}，右侧记录${b.metric}。两项数据应分别解读。`;
  if (a.window !== b.window)
    return `统计窗口不同（${a.window}、${b.window}）。对照前请先统一观察时长。`;
  if (a.window === "披露未列明") return "两项披露均缺少明确的统计窗口，需先核对时间。";
  if (
    a.coverage !== b.coverage ||
    a.scope !== b.scope ||
    [a.scope, b.scope].some((s) => /未披露|未说明|不详|待核/.test(s))
  )
    return "覆盖范围不同或仍待核实。请核对门店数量、地域和平台，再判断两个数值能否横比。";
  if ((a.baseline ?? "") !== (b.baseline ?? "") || /未披露|未说明|不详|待核/.test(a.baseline ?? ""))
    return "统计基准不同。请核对作为比较依据的日期或对象。";
  if (a.qualifier !== "等于" || b.qualifier !== "等于")
    return "指标、窗口和范围一致。披露中含约数或下限，仅可对照量级。";
  const difference = Number(b.value) - Number(a.value);
  const unit = metricUnits[a.metric as keyof typeof metricUnits];
  return `指标、窗口和范围一致。右侧比左侧${difference >= 0 ? "高" : "低"} ${Math.abs(difference).toLocaleString("zh-CN", { maximumFractionDigits: 5 })} ${unit === "%" ? "个百分点" : unit}。差值只描述两项读数。`;
}
