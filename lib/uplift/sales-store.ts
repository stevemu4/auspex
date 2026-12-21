import { check, textField, validateMonth } from "./aggregate-file.ts";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { safeId, type ObjectStore } from "../archive/repository.ts";
import { validDay } from "../opportunities/events-model.ts";
import { algorithmVersion } from "./params.ts";
import { scoreDays } from "./baseline.ts";
import {
  groupBy,
  pack,
  unpack,
  type Month,
  type Scored,
  type ImportSummary,
  type Daily,
} from "./types.ts";
const hash = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
export const rootFor = (id: string) => "collection-v1/_control/uplift/" + safeId(id) + "/";
const versionKey = (v: number) => String(v).padStart(10, "0") + ".json";
export async function latest<T>(store: ObjectStore, prefix: string) {
  if (store.latest) return store.latest<T>(prefix);
  const key = (await store.list(prefix)).sort().at(-1);
  return key ? store.get<T>(key) : null;
}
export async function allLatest<T>(store: ObjectStore, prefix: string): Promise<T[]> {
  if (store.latestMany) return store.latestMany<T>(prefix);
  const heads = new Map<string, string>();
  for (const k of (await store.list(prefix)).sort()) heads.set(k.slice(0, k.lastIndexOf("/")), k);
  return (await Promise.all([...heads.values()].map((k) => store.get<T>(k)))).filter(
    (v): v is Awaited<T> => v !== null,
  );
}
export type Part = {
  month: string;
  file: string;
  stores: number;
  days: number;
  total: number;
  first: string;
  last: string;
};
export type Receipt = {
  id: string;
  version: number;
  at: string;
  summary: ImportSummary;
  salesHash: string;
  parts: Part[];
  mode?: "merge" | "replace";
  removedDays?: number;
  derived: Record<string, string>;
};
export const head = (s: ObjectStore, id: string) => latest<Receipt>(s, rootFor(id) + "imports/");
export async function receipts(s: ObjectStore, id: string) {
  const keys = (await s.list(rootFor(id) + "imports/")).sort().reverse().slice(0, 30);
  const items = s.getMany
    ? await s.getMany<Receipt>(keys)
    : await Promise.all(keys.map((k) => s.get<Receipt>(k)));
  return items.flatMap((r) =>
    r ? [{ id: r.id, version: r.version, at: r.at, summary: r.summary }] : [],
  );
}
async function blobWrite(s: ObjectStore, prefix: string, data: unknown) {
  const json = JSON.stringify(data),
    ref = hash(json);
  const bytes = gzipSync(json, { level: 3 });
  await s.binaryPut(prefix + ref + ".gz", Uint8Array.from(bytes).buffer);
  return ref;
}
async function blobRead<T>(s: ObjectStore, prefix: string, ref: string): Promise<T> {
  check(/^[0-9a-f]{64}$/.test(ref), "无效的版本引用");
  const raw = await s.binaryGet(prefix + ref + ".gz");
  check(raw, "数据分区尚未写入");
  return JSON.parse(gunzipSync(Buffer.from(raw)).toString()) as T;
}
export async function stageMonth(s: ObjectStore, user: string, id: string, m: Month) {
  const root = rootFor(user),
    meta = validateMonth(m);
  const clean = { schema: m.schema, month: m.month, stores: m.stores, rows: m.rows };
  safeId(id);
  const file = await blobWrite(s, root + "sales/" + m.month + "/", clean);
  const p = { ...meta, file },
    key = root + "pending/" + safeId(id) + "/" + m.month + ".json";
  try {
    await s.put(key, p, true);
  } catch (e) {
    if ((await s.get<Part>(key))?.file !== file) throw e;
  }
  return p;
}
type Metrics = [
  number | null,
  number | null,
  number,
  number | null,
  number | null,
  boolean,
  boolean,
  boolean,
  Scored["kind"],
  number,
];
const metrics = (r: Scored): Metrics => [
  r.base,
  r.baseOrders,
  r.cityIndex,
  r.lift,
  r.excess,
  r.anomaly,
  r.firstAnomaly,
  r.ramp,
  r.kind,
  r.dineNorm,
];
function rejoin(d: Daily, m: Metrics): Scored {
  const [base, baseOrders, cityIndex, lift, excess, anomaly, firstAnomaly, ramp, kind, dineNorm] =
    m;
  return {
    ...d,
    base,
    baseOrders,
    cityIndex,
    lift,
    excess,
    anomaly,
    firstAnomaly,
    ramp,
    kind,
    dineNorm,
  };
}
const rawMonth = (s: ObjectStore, root: string, p: Part) =>
  blobRead<Month>(s, root + "sales/" + p.month + "/", p.file);
type Removal = Pick<Daily, "key" | "date">;
export async function previewReplacement(
  s: ObjectStore,
  user: string,
  id: string,
  expected: number,
  summary: ImportSummary,
) {
  const removed: Removal[] = [];
  await prepareImport(s, user, id, expected, summary, removed);
  return removed;
}
export async function commitImport(
  s: ObjectStore,
  user: string,
  id: string,
  expected: number,
  summary: ImportSummary,
  mode: "merge" | "replace" = "merge",
  confirmed?: Removal[],
) {
  check(mode === "merge" || mode === "replace", "未知导入模式");
  const receipt = await prepareImport(
    s,
    user,
    id,
    expected,
    summary,
    mode === "replace" ? [] : undefined,
    confirmed,
    true,
  );
  check(receipt, "未生成导入回执");
  return receipt;
}
async function prepareImport(
  s: ObjectStore,
  user: string,
  id: string,
  expected: number,
  summary: ImportSummary,
  removed?: Removal[],
  confirmed?: Removal[],
  publish = false,
) {
  safeId(id);
  const root = rootFor(user),
    previous = await head(s, user);
  const mode = removed ? "replace" : "merge";
  if (previous?.id === id) {
    if (!publish || (previous.mode ?? "merge") !== mode || previous.version !== expected + 1)
      throw Error("VERSION_CONFLICT");
    return previous;
  }
  if (!Number.isSafeInteger(expected) || expected < 0 || expected !== (previous?.version ?? 0))
    throw Error("VERSION_CONFLICT");
  check(
    summary &&
      validDay(summary.start) &&
      validDay(summary.end) &&
      summary.end >= summary.start &&
      textField(summary.region) &&
      Array.isArray(summary.months) &&
      summary.months.length > 0 &&
      summary.months.length <= 36,
    "导入回执无效",
  );
  const months = [...new Set(summary.months)].sort();
  check(
    months.every((m) => /^\d{4}-\d{2}$/.test(m)) && months.length === summary.months.length,
    "导入月份无效",
  );
  check(
    !previous || previous.summary.region === summary.region,
    "大区筛选范围与已有版本不同，请使用同一份 BI 范围",
  );
  const parts = new Map(previous?.parts.map((p) => [p.month, p]));
  const shops = new Set<string>();
  let total = 0,
    days = 0;
  for (const month of months) {
    const p = await s.get<Part>(root + "pending/" + id + "/" + month + ".json");
    check(p, "缺少月份 " + month);
    check(p.first >= summary.start && p.last <= summary.end, "分区日期超出本次导入范围");
    total += p.total;
    days += p.days;
    const src = await rawMonth(s, root, p);
    for (const r of src.rows) shops.add(src.stores[r[0]].key);
    const old = parts.get(month);
    if (old) {
      const incoming = unpack(src);
      const keys = new Set(incoming.map((r) => r.date + r.key));
      const keep = unpack(await rawMonth(s, root, old)).filter(({ date, key }) => {
        if (keys.has(date + key)) return false;
        if (!removed || date < summary.start || date > summary.end) return true;
        removed.push({ date, key });
        return false;
      });
      if (!publish) continue;
      const merged = pack(month, [...keep, ...incoming]);
      parts.set(month, {
        ...validateMonth(merged),
        file: await blobWrite(s, root + "sales/" + month + "/", merged),
      });
    } else parts.set(month, p);
  }
  check(
    total === summary.total &&
      total === summary.channelTotal &&
      (summary.biTotal === null || summary.biTotal === total) &&
      days === summary.days &&
      shops.size === summary.stores,
    "门店数、行数或营业额与回执不一致",
  );
  if (!publish) return null;
  if (removed)
    check(JSON.stringify(confirmed) === JSON.stringify(removed), "请先核对将移除的门店日明细");
  const sorted = [...parts.values()].sort((a, b) => a.month.localeCompare(b.month));
  const salesHash = hash(algorithmVersion + JSON.stringify(sorted.map((p) => [p.month, p.file])));
  const all = (await Promise.all(sorted.map((p) => rawMonth(s, root, p)))).flatMap(unpack);
  const grouped = groupBy(scoreDays(all), (r) => r.date.slice(0, 7));
  const derived: Record<string, string> = {};
  for (const [month, rows] of grouped)
    derived[month] = await blobWrite(
      s,
      root + "derived/" + salesHash + "/" + month + "/",
      rows.map(metrics),
    );
  const receipt: Receipt = {
    id,
    version: expected + 1,
    mode,
    removedDays: removed?.length ?? 0,
    at: new Date().toISOString(),
    summary: {
      start: summary.start,
      end: summary.end,
      region: summary.region,
      total,
      channelTotal: total,
      biTotal: summary.biTotal,
      stores: shops.size,
      days,
      months,
    },
    salesHash,
    parts: sorted,
    derived,
  };
  const key = root + "imports/" + versionKey(receipt.version);
  try {
    await s.put(key, receipt, true);
  } catch (e) {
    const winner = await s.get<Receipt>(key);
    if (winner?.id === id && winner.mode === mode && winner.salesHash === salesHash) return winner;
    if (winner) throw Error("VERSION_CONFLICT");
    throw e;
  }
  return receipt;
}
let cached: { key: string; rows: Promise<Scored[]> } | null = null;
export async function readScores(
  s: ObjectStore,
  user: string,
  receipt: Receipt | null,
): Promise<Scored[]> {
  if (!receipt) return [];
  const root = rootFor(user),
    key = [s.cacheNamespace, user, receipt.salesHash].join("/");
  if (s.cacheNamespace && cached?.key === key) return cached.rows;
  const rows = Promise.all(
    receipt.parts.map(async (p) => {
      const [raw, ms] = await Promise.all([
        rawMonth(s, root, p),
        blobRead<Metrics[]>(
          s,
          root + "derived/" + receipt.salesHash + "/" + p.month + "/",
          receipt.derived[p.month],
        ),
      ]);
      check(ms.length === raw.rows.length, "计算缓存不完整");
      return unpack(raw).map((d, i) => rejoin(d, ms[i]));
    }),
  ).then((parts) => parts.flat());
  if (s.cacheNamespace) cached = { key, rows };
  try {
    return await rows;
  } catch (e) {
    if (cached?.rows === rows) cached = null;
    throw e;
  }
}
