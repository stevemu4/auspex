import { checkRegistry } from "../uplift/register.ts";
import { readStorePosition } from "./events-model.ts";
import { metricUnits, windows, coverages, qualifiers } from "./metrics.ts";
import { safeId, type ObjectStore } from "../archive/repository.ts";
import type { MerchAccess } from "../merch/scope.ts";
export const groups = [
  "motives",
  "events",
  "stores",
  "partners",
  "results",
  "venues",
  "campaigns",
  "ipEvents",
  "signals",
  "items",
] as const;
export type Group = (typeof groups)[number];
export type Fields = Record<string, string>;
export type Entry = { id: string; version: number; fields: Fields };
export type Access = MerchAccess & { ownerId: string };
export function isGroup(value: string): value is Group {
  return groups.some((g) => g === value);
}
export const teamReadable = (ctx: Access) => ctx.canEdit || ctx.policy?.selection === "all";
const schema: Record<Group, { required: string[]; optional: string[] }> = {
  venues: {
    required: ["name", "city", "kind", "sourceTitle", "sourceUrl"],
    optional: ["district", "aliases", "capacity"],
  },
  campaigns: {
    required: ["name", "level", "launchDate", "scope"],
    optional: [
      "endDate",
      "mechanics",
      "ip",
      "merch",
      "targets",
      "targetBasis",
      "skuGmv7",
      "skuGmv30",
      "skuGmv90",
      "skuGmvScope",
      "skuGmvSource",
      "note",
      "product",
      "contactDate",
    ],
  },
  ipEvents: {
    required: ["ip", "kind", "eventDate", "confirmed", "sourceTitle", "sourceUrl", "level"],
    optional: ["negotiationWeeks", "productionWeeks", "leadDays", "contactDate"],
  },
  signals: { required: ["itemId", "price", "observedDate", "sourceUrl"], optional: ["note"] },
  items: {
    required: ["name", "campaignId", "acquireCost"],
    optional: [
      "method",
      "threshold",
      "sku",
      "skuUnits",
      "sellingDays",
      "unitCost",
      "quantity",
      "plannedDays",
      "rate",
      "margin",
      "buffer",
      "selloutRatio",
      "highPremium",
      "lowPremium",
    ],
  },
  motives: {
    required: [
      "title",
      "topic",
      "status",
      "brand",
      "fact",
      "interpretation",
      "sourceTitle",
      "sourceUrl",
      "sourceDate",
    ],
    optional: ["caseId", "campaignId"],
  },
  events: {
    required: [
      "title",
      "city",
      "kind",
      "startDate",
      "endDate",
      "venue",
      "audience",
      "sourceTitle",
      "sourceUrl",
    ],
    optional: ["districts", "time", "route", "venueId", "performer", "confirmed", "showDates"],
  },
  stores: {
    required: ["name", "city", "address", "sourceTitle", "sourceUrl"],
    optional: ["district", "longitude", "latitude", "precision", "coordinateSourceUrl"],
  },
  partners: {
    required: ["name", "type", "sourceTitle", "sourceUrl"],
    optional: [
      "organization",
      "aliases",
      "scope",
      "contactLabel",
      "contactUrl",
      "latestCooperation",
      "cooperationSource",
      "rightsToConfirm",
      "scheduleToConfirm",
      "verifiedOn",
    ],
  },
  results: {
    required: [
      "title",
      "brand",
      "period",
      "subject",
      "metric",
      "qualifier",
      "value",
      "window",
      "coverage",
      "scope",
      "discloser",
      "sourceTitle",
      "sourceUrl",
      "sourceDate",
    ],
    optional: ["baseline", "note"],
  },
};
const oneOf = (value: string, options: readonly string[]) => options.includes(value);
function validate(group: Group, input: unknown): Fields {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("INVALID_FIELDS:提交的数据格式无效，请刷新页面后重试");
  const definition = schema[group],
    allowed = [...definition.required, ...definition.optional];
  const fields: Fields = {};
  for (const [k, v] of Object.entries(input)) {
    const limit =
      k === "sourceUrl" ||
      k === "coordinateSourceUrl" ||
      k === "contactUrl" ||
      k === "cooperationSource"
        ? 2048
        : 1500;
    if (!allowed.includes(k) || typeof v !== "string" || v.length > limit)
      throw Error(`INVALID_FIELDS:字段「${k}」无效或超过 ${limit} 字上限`);
    const s = v.trim();
    if (!s) continue;
    if (["sourceUrl", "contactUrl", "cooperationSource"].includes(k)) {
      let url: URL;
      try {
        url = new URL(s);
      } catch {
        throw Error("INVALID_URL");
      }
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
        throw Error("INVALID_URL");
    }
    if (k.endsWith("Date") || k === "verifiedOn") {
      const t = Date.parse(s + "T00:00:00Z");
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
        !Number.isFinite(t) ||
        new Date(t).toISOString().slice(0, 10) !== s
      )
        throw Error("INVALID_FIELDS:日期格式无效，请使用 YYYY-MM-DD（如 2026-05-01）");
    }
    fields[k] = s;
  }
  if (group === "events" && !fields.endDate) fields.endDate = fields.startDate;
  const missing = definition.required.filter((k) => !fields[k]);
  if (missing.length) throw Error(`INVALID_FIELDS:请补全必填字段（缺少：${missing.join("、")}）`);
  checkRegistry(group, fields);
  if (group === "stores") {
    try {
      readStorePosition(fields);
    } catch {
      throw Error(
        "INVALID_FIELDS:门店坐标需同时完整填写经度、纬度、定位精度与坐标来源链接（或全部留空）",
      );
    }
  }
  if (group === "events" && fields.endDate < fields.startDate)
    throw Error("INVALID_FIELDS:结束日期不能早于开始日期");
  if (
    group === "motives" &&
    (!oneOf(fields.topic, ["主动换鸭", "晒收藏", "跨店", "盲抽", "缺货与错发"]) ||
      !oneOf(fields.status, ["行为观察", "复访意愿", "活动规则", "参与阻力"]))
  )
    throw Error("INVALID_FIELDS:请选择有效的主题分类与观察类型");
  if (
    group === "partners" &&
    Boolean(fields.latestCooperation) !== Boolean(fields.cooperationSource)
  )
    throw Error("INVALID_FIELDS:「最近合作记录」与「合作来源网页」需要成对填写或同时留空");
  if (group === "results" && fields.metric.startsWith("GMV") && !fields.baseline)
    throw Error("INVALID_FIELDS:GMV 环比/同比指标必须填写对比基准");
  if (
    group === "results" &&
    fields.metric === "首日销售杯量占比" &&
    (Number(fields.value) < 0 || Number(fields.value) > 100)
  )
    throw Error("INVALID_FIELDS:「首日销售杯量占比」需在 0 到 100 之间");
  if (group === "partners" && !oneOf(fields.type, ["IP", "授权代理", "场地", "主办方"]))
    throw Error("INVALID_FIELDS:请选择有效的合作方类型");
  if (group === "results") {
    if (
      !Object.hasOwn(metricUnits, fields.metric) ||
      !oneOf(fields.qualifier, qualifiers) ||
      !oneOf(fields.window, windows) ||
      !oneOf(fields.coverage, coverages)
    )
      throw Error("INVALID_FIELDS:请检查指标类型、统计口径、窗口与覆盖范围是否为有效选项");
    if (!/^[-+]?\d{1,12}(\.\d{1,5})?$/.test(fields.value))
      throw Error("INVALID_FIELDS:指标数值格式无效，最多支持 5 位小数且不含单位");
    if (Number(fields.value) < 0 && !fields.metric.startsWith("GMV"))
      throw Error("INVALID_FIELDS:非 GMV 增长类指标的数值不能为负数");
  }
  return fields;
}
const root = (ctx: Access, group: Group) =>
  `collection-v1/_control/opportunities/${safeId(ctx.ownerId)}/${group}/`;
async function latest(store: ObjectStore, prefix: string) {
  if (store.latest) return store.latest<Entry>(prefix);
  const key = (await store.list(prefix)).sort().at(-1);
  return key ? store.get<Entry>(key) : null;
}
export async function listEntries(store: ObjectStore, ctx: Access, group: Group): Promise<Entry[]> {
  if (!teamReadable(ctx)) return [];
  const prefix = root(ctx, group);
  if (store.latestMany) return store.latestMany<Entry>(prefix);
  const heads = new Map<string, string>();
  for (const key of (await store.list(prefix)).sort())
    heads.set(key.slice(0, key.lastIndexOf("/")), key);
  const rows = await Promise.all([...heads.values()].map((k) => store.get<Entry>(k)));
  return rows.filter((r): r is Entry => r !== null);
}
const equalFields = (a: Fields, b: Fields) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);
export async function saveEntry(
  store: ObjectStore,
  ctx: Access,
  group: Group,
  id: string,
  input: unknown,
  expected: number,
) {
  if (!ctx.canEdit) throw Error("ARCHIVE_READ_ONLY");
  safeId(id);
  if (!Number.isSafeInteger(expected) || expected < 0 || expected >= 9999999999)
    throw Error("INVALID_FIELDS");
  const fields = validate(group, input);
  const prefix = root(ctx, group) + id + "/";
  const current = await latest(store, prefix);
  if (
    current &&
    equalFields(current.fields, fields) &&
    (current.version === expected || current.version === expected + 1)
  )
    return current;
  if ((current?.version ?? 0) !== expected) throw Error("VERSION_CONFLICT");
  const next: Entry = { id, version: expected + 1, fields };
  const key = prefix + String(next.version).padStart(10, "0") + ".json";
  try {
    await store.put(key, next, true);
  } catch (error) {
    const winner = await store.get<Entry>(key);
    if (!winner) throw error;
    if (equalFields(winner.fields, fields)) return winner;
    throw Error("VERSION_CONFLICT");
  }
  return next;
}
