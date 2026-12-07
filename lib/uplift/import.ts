import { readWorkbook } from "./xlsx.ts";
import { groupBy, normalizeStore, pack, type Daily, type ImportSummary } from "./types.ts";
import { validDay } from "../opportunities/events-model.ts";
type SheetKind = "detail" | "channels" | "summary";
const dayCache = new Map<string, string>();
function excelDay(input: string) {
  if (dayCache.has(input)) return dayCache.get(input)!;
  const s = String(input ?? "").trim();
  let result = s.slice(0, 10);
  if (/^\d+(?:\.0+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000)
    result = new Date((Number(s) - 25569) * 86400000).toISOString().slice(0, 10);
  if (!validDay(result)) throw Error("日期格式无效：" + s);
  dayCache.set(input, result);
  return result;
}
const numeric = (s: string) => {
  if (!s?.trim() || !Number.isFinite(Number(s)))
    throw Error("营业额或订单量缺失，请检查 BI 导出。");
  return Number(s);
};
const cents = (s: string) => Math.round(numeric(s) * 100);
export async function readSales(files: Blob[], progress: (text: string) => void = () => {}) {
  if (files.length < 2 || files.length > 3)
    throw Error("请选择两份明细，可另附一份 BI 营业额总表。");
  const days = new Map<string, Daily>(),
    pos = new Map<string, number>(),
    seen = new Set<SheetKind>(),
    ranges = new Set<string>(),
    regions = new Set<string>();
  let start = "",
    end = "",
    region = "",
    biTotal: number | null = null,
    channelTotal = 0;
  for (const [index, file] of files.entries()) {
    let kind: SheetKind | undefined,
      cols: Record<string, number> = {},
      range = "",
      scope = "",
      fileMin = "",
      fileMax = "",
      headers = false;
    await readWorkbook(file, (r, n) => {
      if (n <= 3) {
        const line = r.join(" ");
        const match = line.match(/(\d{4}-\d{2}-\d{2})\s*[~～至—]\s*(\d{4}-\d{2}-\d{2})/);
        if (match) range = match[1] + "|" + match[2];
        if (r[0]?.trim() === "大区") scope = (r[1] || "").replace(/^包含\s*/, "").trim();
        return;
      }
      if (n === 4) {
        cols = Object.fromEntries(r.map((c, i) => [c.trim(), i]));
        headers = true;
        const has = (...keys: string[]) => keys.every((k) => k in cols);
        if (has("营业日期", "城市", "门店名称", "堂食/外卖", "营业额", "订单量", "首次开业时间"))
          kind = "detail";
        else if (has("门店名称", "营业日期", "渠道", "营业额")) kind = "channels";
        else if (has("营业额") && !has("门店名称")) kind = "summary";
        else throw Error("第 4 行未识别为门店、渠道或 BI 营业额总表。");
        if (seen.has(kind)) throw Error("选择了相同类型的工作表。");
        seen.add(kind);
        return;
      }
      if (!kind || !r.some(Boolean)) return;
      const get = (k: string) => (r[cols[k]] ?? "").trim();
      if (kind === "summary") {
        if (biTotal !== null) throw Error("总表需要只有一行汇总。");
        biTotal = cents(get("营业额"));
        return;
      }
      if (!get("门店名称") || !get("营业日期"))
        throw Error("明细缺少门店或营业日期，第 " + n + " 行。");
      const raw = get("门店名称"),
        key = normalizeStore(raw),
        date = excelDay(get("营业日期")),
        id = key + "|" + date,
        sales = cents(get("营业额") || "0");
      if (!fileMin || date < fileMin) fileMin = date;
      if (!fileMax || date > fileMax) fileMax = date;
      if (n % 50000 === 0)
        progress("第 " + (index + 1) + " 份 · 已解析 " + n.toLocaleString() + " 行");
      if (kind === "channels") {
        channelTotal += sales;
        if (get("渠道") === "POS") pos.set(id, (pos.get(id) ?? 0) + sales);
        return;
      }
      const city = get("城市"),
        opened = get("首次开业时间") ? excelDay(get("首次开业时间")) : "";
      const d = days.get(id) ?? {
        key,
        city,
        opened,
        closed: false,
        date,
        sales: 0,
        orders: 0,
        dine: 0,
        delivery: 0,
        other: 0,
        pos: 0,
      };
      if (city !== d.city || !city || !key) throw Error("门店城市缺失或同名冲突。");
      if (raw !== key) d.closed = true;
      if (opened && (!d.opened || opened < d.opened)) d.opened = opened;
      d.sales += sales;
      const orders = numeric(get("订单量") || "0");
      if (!Number.isSafeInteger(orders)) throw Error("订单量必须为整数。");
      d.orders += orders;
      const channel = get("堂食/外卖");
      if (channel === "堂食") d.dine += sales;
      else if (channel === "外卖") d.delivery += sales;
      else if (channel === "其他") d.other += sales;
      else throw Error("未识别的堂食/外卖类别：" + channel);
      days.set(id, d);
    });
    if (!headers || !kind) throw Error("工作表缺少第 4 行表头。");
    const selected = range || [fileMin, fileMax].join("|");
    const [a, b] = selected.split("|");
    if (!validDay(a) || !validDay(b) || b < a || (fileMin && (fileMin < a || fileMax > b)))
      throw Error("明细日期超出 BI 筛选范围。");
    ranges.add(selected);
    regions.add(scope);
    start = a;
    end = b;
    region = scope;
  }
  if (!seen.has("detail") || !seen.has("channels") || !days.size)
    throw Error("需要同时提供门店明细和渠道明细。");
  if (ranges.size !== 1 || regions.size !== 1)
    throw Error("两份明细的日期范围或大区不一致，请按相同范围重新导出。");
  for (const [id, value] of pos) {
    const row = days.get(id);
    if (!row && value !== 0) throw Error("POS 明细包含未匹配的门店日。");
    if (row) row.pos = value;
  }
  const all = [...days.values()],
    total = all.reduce((a, b) => a + b.sales, 0);
  if (total !== channelTotal || (biTotal !== null && biTotal !== total))
    throw Error(
      "合计核对未通过。门店明细 " +
        (total / 100).toFixed(2) +
        " 元，渠道明细 " +
        (channelTotal / 100).toFixed(2) +
        " 元" +
        (biTotal === null ? "" : "，BI 总表 " + (biTotal / 100).toFixed(2) + " 元") +
        "。",
    );
  const months = [...groupBy(all, (r) => r.date.slice(0, 7))]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([m, rows]) => pack(m, rows));
  const summary: ImportSummary = {
    start,
    end,
    region,
    total,
    channelTotal,
    biTotal,
    stores: new Set(all.map((r) => r.key)).size,
    days: all.length,
    months: months.map((m) => m.month),
  };
  return { months, summary };
}
