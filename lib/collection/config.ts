/** AUSPEX collection scope. Existing CoCo records are retained, excluded from discovery and browsing. */
export const brands = [
  ["linlee", "林里", ["LINLEE", "林里手打柠檬茶", "林里LINLEE手打柠檬茶", "LINLEE林里手打柠檬茶"]],
  ["yeye", "爷爷不泡茶", []],
  ["chagee", "霸王茶姬", ["CHAGEE"]],
  ["lelecha", "乐乐茶", ["LELECHA"]],
  ["heytea", "喜茶", ["HEYTEA"]],
  ["nayuki", "奈雪的茶", ["奈雪", "Nayuki"]],
  ["mixue", "蜜雪冰城", ["蜜雪", "MIXUE"]],
  ["chabaidao", "茶百道", ["ChaPanda"]],
  ["guming", "古茗", ["GOODME"]],
  ["ningji", "柠季", []],
  ["hushang", "沪上阿姨", ["Auntea Jenny"]],
  ["molly", "茉莉奶白", []],
  ["shuyi", "书亦烧仙草", ["书亦"]],
  [
    "luckin",
    "瑞幸咖啡",
    ["瑞幸", "Luckin Coffee", "luckincoffee", "luckin coffee瑞幸咖啡", "瑞幸咖啡（中国）有限公司"],
  ],
].map(([id, name, aliases]) => ({
  id: id as string,
  name: name as string,
  aliases: aliases as string[],
}));
export function inactiveBrand(name: string) {
  if (typeof name !== "string") return false;
  return /^(?:coco(?:都可)?|都可)$/i.test(name.normalize("NFKC").replace(/\s/g, ""));
}
export function brandFor(value: string) {
  const normalize = (name: string) => name.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  const key = normalize(value);
  return brands.find((b) => [b.id, b.name, ...b.aliases].some((n) => normalize(n) === key));
}
// "林里" is also an ordinary place phrase (竹林里、园林里…). Strip those before matching LINLEE.
export function mentionsBrand(text: string, id: string) {
  const b = brandFor(id);
  if (!b) return false;
  const clean = text.replace(/[森树竹园丛密山雨桃梅枫松柳杏果树茶杉桦椰]林里/g, "");
  return [b.name, ...b.aliases].some((n) => clean.toLowerCase().includes(n.toLowerCase()));
}
/** Brand-owned channels whose post time may anchor 官宣/预热/传播/互动 phases. Media accounts never qualify.
 * Only add a profile after confirming it is the brand's verified account. */
export const officialProfiles: Record<string, RegExp[]> = {
  linlee: [/^https:\/\/(?:www\.)?weibo\.com\/7608120899\//],
  luckin: [
    /^https:\/\/investor\.(?:lkcoffee\.com|luckincoffee\.co(?:m)?)\/news-releases\/news-release-details\//,
  ],
};
export function officialSource(n: { sourceId: string; url: string; brand: string }) {
  return (
    n.sourceId === "xhs-" + n.brand ||
    n.sourceId === "mp-" + n.brand ||
    (officialProfiles[n.brand] || []).some((r) => r.test(n.url))
  );
}
export const newsCategories = [
  "new-products",
  "campaigns",
  "pricing",
  "stores",
  "business",
  "regulation",
  "insight",
] as const;
export const categoryNames: Record<string, string> = {
  "new-products": "新品",
  campaigns: "营销",
  pricing: "价格",
  stores: "门店",
  business: "经营",
  regulation: "食安",
  insight: "洞察",
};
export const defaultSettings = {
  enabled: false,
  autoImport: true,
  hour: 9,
  minute: 40,
  lookbackDays: 7,
  maxSearches: 13,
  maxAnalyses: 26,
  maxImages: 18,
  dailySpendCapCny: 20,
};
export type Settings = typeof defaultSettings;
export function dayKey(now = new Date()) {
  return new Date(now.getTime() + 28800000).toISOString().slice(0, 10);
}
export function due(settings: Settings, now = new Date()) {
  const china = new Date(now.getTime() + 28800000);
  return (
    settings.enabled &&
    china.getUTCHours() * 60 + china.getUTCMinutes() >= settings.hour * 60 + settings.minute
  );
}
export function validateSettings(value: unknown): Settings {
  const v = { ...(value as Settings) };
  v.dailySpendCapCny ??= 20;
  if (!v || typeof v.enabled !== "boolean" || typeof v.autoImport !== "boolean")
    throw Error("INVALID_FIELDS:采集开关设置格式无效");
  const limits = [
    ["hour", 0, 23, "小时"],
    ["minute", 0, 59, "分钟"],
    ["lookbackDays", 1, 30, "回看天数"],
    ["maxSearches", 1, 26, "每日检索上限"],
    ["maxAnalyses", 1, 80, "每日分析上限"],
    ["maxImages", 0, 80, "每日图片上限"],
  ] as const;
  for (const [k, min, max, label] of limits) {
    if (!Number.isInteger(v[k]) || v[k] < min || v[k] > max)
      throw Error(`INVALID_FIELDS:「${label}」需为 ${min} 到 ${max} 之间的整数`);
  }
  if (!Number.isFinite(v.dailySpendCapCny) || v.dailySpendCapCny < 1 || v.dailySpendCapCny > 50)
    throw Error("INVALID_FIELDS:「每日费用上限」需在 1 到 50 元之间");
  return Object.fromEntries(
    Object.keys(defaultSettings).map((k) => [k, v[k as keyof Settings]]),
  ) as Settings;
}
