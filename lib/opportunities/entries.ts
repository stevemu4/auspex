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
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("INVALID_FIELDS");
  const definition = schema[group],
    allowed = [...definition.required, ...definition.optional];
  const fields: Fields = {};
  for (const [k, v] of Object.entries(input)) {
    if (
      !allowed.includes(k) ||
      typeof v !== "string" ||
      v.length >
        (k === "sourceUrl" ||
        k === "coordinateSourceUrl" ||
        k === "contactUrl" ||
        k === "cooperationSource"
          ? 2048
          : 1500)
    )
      throw Error("INVALID_FIELDS");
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
        throw Error("INVALID_FIELDS");
    }
    fields[k] = s;
  }
  if (group === "events" && !fields.endDate) fields.endDate = fields.startDate;
  if (definition.required.some((k) => !fields[k])) throw Error("INVALID_FIELDS");
  checkRegistry(group, fields);
  if (group === "stores") {
    try {
      readStorePosition(fields);
    } catch {
      throw Error("INVALID_FIELDS");
    }
  }
  if (group === "events" && fields.endDate < fields.startDate) throw Error("INVALID_FIELDS");
  if (
    group === "motives" &&
    (!oneOf(fields.topic, ["主动换鸭", "晒收藏", "跨店", "盲抽", "缺货与错发"]) ||
      !oneOf(fields.status, ["行为观察", "复访意愿", "活动规则", "参与阻力"]))
  )
    throw Error("INVALID_FIELDS");
  if (
    group === "partners" &&
    Boolean(fields.latestCooperation) !== Boolean(fields.cooperationSource)
  )
    throw Error("INVALID_FIELDS");
  if (
    group === "results" &&
    ((fields.metric.startsWith("GMV") && !fields.baseline) ||
      (fields.metric === "首日销售杯量占比" &&
        (Number(fields.value) < 0 || Number(fields.value) > 100)))
  )
    throw Error("INVALID_FIELDS");
  if (group === "partners" && !oneOf(fields.type, ["IP", "授权代理", "场地", "主办方"]))
    throw Error("INVALID_FIELDS");
  if (
    group === "results" &&
    (!Object.hasOwn(metricUnits, fields.metric) ||
      !oneOf(fields.qualifier, qualifiers) ||
      !oneOf(fields.window, windows) ||
      !oneOf(fields.coverage, coverages) ||
      !/^[-+]?\d{1,12}(\.\d{1,5})?$/.test(fields.value) ||
      (Number(fields.value) < 0 && !fields.metric.startsWith("GMV")))
  )
    throw Error("INVALID_FIELDS");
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
