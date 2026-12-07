export type Store = {
  key: string;
  city: string;
  opened: string;
  closed: boolean;
  district?: string;
};
export type Daily = Store & {
  date: string;
  sales: number;
  orders: number;
  dine: number;
  delivery: number;
  other: number;
  pos: number;
};
export type Kind = "到店" | "外卖" | "POS团单";
export type Scored = Daily & {
  base: number | null;
  baseOrders: number | null;
  cityIndex: number;
  lift: number | null;
  excess: number | null;
  anomaly: boolean;
  firstAnomaly: boolean;
  ramp: boolean;
  kind: Kind;
  dineNorm: number;
};
export type SalesRow = [number, string, number, number, number, number, number, number];
export type Month = {
  schema: "auspex-uplift-sales-v1";
  month: string;
  stores: Store[];
  rows: SalesRow[];
};
export type ImportSummary = {
  start: string;
  end: string;
  region: string;
  total: number;
  channelTotal: number;
  biTotal: number | null;
  stores: number;
  days: number;
  months: string[];
};
export type Forecast = {
  store: string;
  date: string;
  samples: number;
  confidence: "高" | "中";
  base: number;
  baseOrders: number;
  sales: [number, number];
  orders: [number, number];
  dineShare: number | null;
};
export type Venue = {
  id: string;
  name: string;
  city: string;
  kind: string;
  sourceUrl: string;
  sourceTitle: string;
  capacity?: string;
};
export type Show = {
  id: string;
  venueId: string;
  title: string;
  dates: string[];
  sourceTitle: string;
  sourceUrl: string;
};
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b),
    mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
export function plusDays(date: string, days: number) {
  return new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}
export const weekday = (date: string) => new Date(date + "T00:00:00Z").getUTCDay();
export function groupBy<T>(rows: Iterable<T>, key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const found = groups.get(k);
    if (found) found.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}
export function normalizeStore(raw: string) {
  return raw
    .trim()
    .replace(/\s*[（(]\s*已闭店\s*[)）]\s*$/u, "")
    .trim();
}
export function unpack(m: Month): Daily[] {
  return m.rows.map(([i, date, sales, orders, dine, delivery, other, pos]) => ({
    ...m.stores[i],
    date,
    sales,
    orders,
    dine,
    delivery,
    other,
    pos,
  }));
}
export function pack(month: string, data: Daily[]): Month {
  const stores: Store[] = [],
    indexes = new Map<string, number>(),
    rows: SalesRow[] = [];
  for (const d of data.sort((a, b) => a.key.localeCompare(b.key) || a.date.localeCompare(b.date))) {
    let i = indexes.get(d.key);
    if (i === undefined) {
      i = stores.length;
      indexes.set(d.key, i);
      stores.push({
        key: d.key,
        city: d.city,
        opened: d.opened,
        closed: d.closed,
        ...(d.district ? { district: d.district } : {}),
      });
    } else {
      const shop = stores[i];
      if (d.city !== shop.city) throw Error("同名门店对应多个城市，请核对门店名称");
      shop.closed ||= d.closed;
      if (d.opened && (!shop.opened || d.opened < shop.opened)) shop.opened = d.opened;
    }
    rows.push([i, d.date, d.sales, d.orders, d.dine, d.delivery, d.other, d.pos]);
  }
  return { schema: "auspex-uplift-sales-v1", month, stores, rows };
}
