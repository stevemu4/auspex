import { validDay } from "../opportunities/events-model.ts";
import type { ImportSummary, Month } from "./types.ts";
export function check(v: unknown, reason: string): asserts v {
  if (!v) throw Error(reason);
}
export const textField = (v: unknown, n = 120) => typeof v === "string" && v.length <= n;
export function validateMonth(m: Month) {
  check(
    m?.schema === "auspex-uplift-sales-v1" &&
      Object.keys(m).every((k) => ["schema", "month", "stores", "rows"].includes(k)) &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(m.month),
    "月份分区格式有误",
  );
  check(
    Array.isArray(m.stores) &&
      m.stores.length > 0 &&
      m.stores.length <= 10000 &&
      Array.isArray(m.rows) &&
      m.rows.length > 0 &&
      m.rows.length <= 175000,
    "分区为空或过大",
  );
  const shops = new Set<string>();
  for (const s of m.stores) {
    check(
      s &&
        Object.keys(s).every((k) => ["key", "city", "opened", "closed", "district"].includes(k)) &&
        textField(s.key) &&
        s.key.trim().length &&
        textField(s.city) &&
        s.city.trim().length &&
        typeof s.closed === "boolean" &&
        (s.opened === "" || validDay(s.opened)) &&
        (!s.district || textField(s.district)) &&
        !shops.has(s.key),
      "门店元数据有误",
    );
    shops.add(s.key);
  }
  const seen = new Set<string>();
  let total = 0,
    first = "9999",
    last = "";
  for (const r of m.rows) {
    check(
      Array.isArray(r) &&
        r.length === 8 &&
        Number.isSafeInteger(r[0]) &&
        m.stores[r[0]] &&
        validDay(r[1]) &&
        r[1].slice(0, 7) === m.month,
      "门店行或日期有误",
    );
    check(
      r.slice(2).every((v) => Number.isSafeInteger(v) && Math.abs(Number(v)) < 1e12) &&
        r[2] === r[4] + r[5] + r[6],
      "金额须为分且与三个渠道合计一致",
    );
    const key = r[0] + "/" + r[1];
    check(!seen.has(key), "门店日重复");
    seen.add(key);
    total += r[2];
    if (r[1] < first) first = r[1];
    if (r[1] > last) last = r[1];
  }
  return { month: m.month, stores: shops.size, days: m.rows.length, total, first, last };
}

export const aggregateSchema = "auspex-store-days-v1";
export type AggregateFile = {
  schema: typeof aggregateSchema;
  summary: ImportSummary;
  months: Month[];
};
/** A narrow interchange boundary shared by the offline preparer, browser and import API. */
export function verifyAggregate(input: unknown): AggregateFile {
  const f = input as AggregateFile;
  check(
    f &&
      f.schema === aggregateSchema &&
      Object.keys(f).every((k) => ["schema", "summary", "months"].includes(k)) &&
      Array.isArray(f.months) &&
      f.months.length > 0 &&
      f.months.length <= 36,
    "汇总文件格式有误",
  );
  const s = f.summary;
  check(
    s &&
      Object.keys(s).every((k) =>
        [
          "start",
          "end",
          "region",
          "total",
          "channelTotal",
          "biTotal",
          "stores",
          "days",
          "months",
        ].includes(k),
      ) &&
      validDay(s.start) &&
      validDay(s.end) &&
      s.start <= s.end &&
      textField(s.region) &&
      Array.isArray(s.months),
    "汇总回执格式有误",
  );
  let total = 0,
    days = 0;
  const shops = new Set<string>(),
    months = new Set<string>();
  for (const m of f.months) {
    const p = validateMonth(m);
    check(!months.has(m.month) && p.first >= s.start && p.last <= s.end, "月份重复或超出汇总日期");
    months.add(m.month);
    for (const row of m.rows) shops.add(m.stores[row[0]].key);
    days += p.days;
    total += p.total;
  }
  check(
    s.months.length === months.size &&
      [...months].sort().join("|") === [...s.months].sort().join("|") &&
      s.stores === shops.size &&
      s.days === days &&
      total === s.total &&
      total === s.channelTotal &&
      (s.biTotal === null || s.biTotal === total),
    "门店、日期或金额与汇总回执不一致",
  );
  return f;
}
export async function readAggregate(file: Blob): Promise<AggregateFile> {
  const limit = 128 * 1024 * 1024;
  check(file.size > 0 && file.size <= limit, "汇总文件过大或为空");
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const stream =
    magic[0] === 31 && magic[1] === 139
      ? file.stream().pipeThrough(new DecompressionStream("gzip"))
      : file.stream();
  const reader = stream.getReader(),
    decoder = new TextDecoder(),
    chunks: string[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      check(size <= limit, "汇总文件解压后过大");
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return verifyAggregate(JSON.parse(chunks.join("")));
  } finally {
    await reader.cancel().catch(() => {});
  }
}
