import type { CaseRecord, Evidence } from "./domain.ts";
import { conflicts } from "./corrections.ts";
import { exactDate } from "./calendar-view.ts";

export interface ActivityField {
  label: string;
  text: string;
  evidenceIds: string[];
  confirmed: boolean;
}
export const sourceUrl = (url?: string) => (/^https?:\/\//i.test(url ?? "") ? url : undefined);
export function activityTimeKey(c: Pick<CaseRecord, "start" | "imported">) {
  return exactDate(c.start)
    ? c.start
    : c.imported?.year
      ? `${c.imported.year}-${String(c.imported.month || 0).padStart(2, "0")}`
      : "";
}
export function displayValue(value?: string) {
  const text = (value ?? "").replace(/\s*\[[SO]\d{3}(?:\s*[/、,，]\s*[SO]\d{3})*\]/g, "").trim();
  return /^(?:未知|未提供|未记录|未收录|暂无|待补充|来源未明确|范围待核|无|不详|[-—/])(?:[。.]?)$/.test(
    text,
  )
    ? ""
    : text;
}
export function activityDate(c: Pick<CaseRecord, "start" | "end" | "imported">) {
  if (exactDate(c.start))
    return (
      c.start.replaceAll("-", ".") +
      (exactDate(c.end) && c.end !== c.start ? ` — ${c.end.replaceAll("-", ".")}` : "")
    );
  if (c.imported?.year && c.imported.month)
    return `${c.imported.year}.${String(c.imported.month).padStart(2, "0")} · 具体日期待核`;
  if (c.imported?.year) return `${c.imported.year} · 月份待核`;
  return "日期待核";
}
export function activityField(
  record: CaseRecord,
  label: string,
  aliases: string[] = [],
  fallback?: string,
): ActivityField {
  const keys = [label, ...aliases];
  const confirmed = record.facts.find(
    (f) => keys.includes(f.key) && f.confirmedBy && displayValue(f.value),
  );
  if (confirmed && conflicts(record.facts, confirmed))
    return { label, text: "", confirmed: false, evidenceIds: [] };
  const material = keys
    .map((key) => record.material?.find((f) => f.label === key && displayValue(f.value)))
    .find(Boolean);
  const candidate = record.facts.find((f) => keys.includes(f.key) && displayValue(f.value));
  const value = confirmed?.value ?? material?.value ?? candidate?.value ?? fallback ?? "";
  const labels = [...value.matchAll(/\[([SO]\d{3}(?:\s*[/、,，]\s*[SO]\d{3})*)\]/g)].flatMap(
    (m) => m[1].match(/[SO]\d{3}/g) ?? [],
  );
  const referenced = [
    ...new Set(
      labels
        .map((label) => record.evidence.find((e) => e.sourceLabel === label)?.id)
        .filter((id): id is string => !!id),
    ),
  ];
  const ids =
    confirmed?.evidenceIds ??
    (referenced.length ? referenced : material ? [] : (candidate?.evidenceIds ?? []));
  return {
    label,
    text: displayValue(value),
    evidenceIds: ids.filter((id) => record.evidence.some((e) => e.id === id)),
    confirmed: !!confirmed,
  };
}
export function activityContent(record: CaseRecord) {
  const f = (label: string, aliases: string[] = [], fallback?: string) =>
    activityField(record, label, aliases, fallback);
  const overview = f("项目概况", ["活动内容", "事件描述", "overview"]);
  const theme = f("核心主题", ["活动主题", "主题", "传播话题／文案"]);
  const product = f("产品", ["核心产品", "产品名称", "新品", "主推产品"]);
  const packaging = f("杯材／包装", [
    "杯材",
    "杯材／包材",
    "杯材/包材",
    "包材",
    "杯套",
    "包装",
    "杯材 / 包装",
  ]);
  const merch = f("周边", ["周边产品", "周边 / 物料"], record.merch?.join("、"));
  const mixedMaterials = f("已记录物料", ["周边／物料"]);
  const mechanic = f(
    "营销机制",
    ["营销机制／权益", "机制", "mechanic", "门槛与权益"],
    record.mechanic,
  );
  // Unstructured source notes stay combined rather than being assigned to a made-up product/package field.
  const materialNote =
    !mixedMaterials.text &&
    !packaging.text &&
    !merch.text &&
    /杯套|杯身|纸袋|包材|周边|徽章|挂件|冰箱贴|香卡/.test(mechanic.text)
      ? mechanic
      : mixedMaterials;
  const timeline = f("活动时间线", ["时间线"]);
  const channels = f(
    "传播与渠道",
    ["渠道／线下动作", "传播渠道", "平台"],
    record.platforms?.join("、"),
  );
  const scope = f("适用地区", ["适用地区／渠道", "活动范围", "地区与渠道", "地区"]);
  const images = record.evidence.filter((e) => e.kind === "image" && e.blobKey);
  const unknown = f("待核实信息", ["信息边界"]);
  // Keep the imported note intact; present the current attachment state.
  if (images.length)
    unknown.text = unknown.text.replace(
      "未取得可嵌入的真实活动图片文件；图链仅供追溯。",
      "已收录图片；来源与复核边界见各图说明。",
    );
  return {
    overview,
    theme,
    product,
    packaging,
    merch,
    materialNote,
    mechanic,
    threshold: f("门槛", ["参与门槛", "购买门槛", "threshold"], record.threshold),
    timeline,
    channels,
    scope: scope.text === channels.text ? { ...scope, text: "" } : scope,
    elements: f("产品元素"),
    partner: f("联名对象", ["联名 IP", "ip"], record.ip?.name),
    visual: f("视觉表达"),
    dateBasis: f("日期依据", ["活动时间依据"]),
    unknown,
    results: f("公开效果数据"),
    images,
    sources: record.evidence.filter((e) => e.kind !== "image" && !!sourceUrl(e.url)),
    raw: record.evidence.filter((e) => !sourceUrl(e.url) && e.kind !== "image"),
  };
}
export function sourcePublication(e: Evidence) {
  return e.text?.match(/(?:发布时间|发布日期)[：:]\s*([^\n]+)/)?.[1]?.trim() || "";
}

/** One projection for versioned writes, index rebuilds and current comparisons.
 * Never mutate the material, historical runs, or the caller's snapshot. */
export function projectActivity(record: CaseRecord): CaseRecord {
  const clean = { ...record };
  for (const field of record.factDerived || []) {
    if (field === "merch" || field === "platforms") clean[field] = [];
    else delete clean[field];
  }
  const content = activityContent(clean);
  const derived: NonNullable<CaseRecord["factDerived"]> = [];
  for (const [field, item] of [
    ["mechanic", content.mechanic],
    ["threshold", content.threshold],
    ["ip", content.partner],
    ["merch", content.merch],
    ["platforms", content.channels],
  ] as const)
    if (item.confirmed) derived.push(field);
  for (const f of record.facts) {
    if (!f.confirmedBy || !conflicts(record.facts, f)) continue;
    if (["门槛", "参与门槛", "购买门槛", "threshold"].includes(f.key)) delete clean.threshold;
    if (["营销机制", "营销机制／权益", "机制", "mechanic", "门槛与权益"].includes(f.key))
      delete clean.mechanic;
    if (["联名对象", "联名 IP", "ip"].includes(f.key)) delete clean.ip;
    if (["周边", "周边产品", "周边 / 物料"].includes(f.key)) clean.merch = [];
    if (["平台", "传播与渠道", "渠道／线下动作", "传播渠道"].includes(f.key)) clean.platforms = [];
  }
  if (derived.length) clean.factDerived = derived;
  else delete clean.factDerived;
  // Do not turn a remaining unconfirmed candidate into an authoritative summary.
  const indexed = (field: ActivityField, aliases: string[]) =>
    field.confirmed || !record.facts.some((f) => aliases.includes(f.key));

  const split = (s: string) =>
    s
      .split(/[、,，]/)
      .map((x) => x.trim())
      .filter(Boolean);
  const kind = activityField(record, "IP 类别", [], record.ip?.kind);
  return {
    ...clean,
    ...(indexed(content.mechanic, [
      "营销机制",
      "营销机制／权益",
      "机制",
      "mechanic",
      "门槛与权益",
    ]) && content.mechanic.text
      ? { mechanic: content.mechanic.text }
      : {}),
    ...(indexed(content.threshold, ["门槛", "参与门槛", "购买门槛", "threshold"]) &&
    content.threshold.text
      ? { threshold: content.threshold.text }
      : {}),
    ...(indexed(content.partner, ["联名对象", "联名 IP", "ip"]) && content.partner.text
      ? { ip: { name: content.partner.text, kind: kind.text || "其他" } }
      : {}),
    ...(content.merch.confirmed ? { merch: split(content.merch.text) } : {}),
    ...(content.channels.confirmed ? { platforms: split(content.channels.text) } : {}),
  };
}
