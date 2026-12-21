import { createHash } from "node:crypto";
import { safeId, type ObjectStore } from "../archive/repository.ts";
import { listEntries, type Entry, type Access, type Fields } from "../opportunities/entries.ts";
import { cityKey, teamEvents, shanghaiDate, validDay } from "../opportunities/events-model.ts";
import { publicEvents } from "../opportunities/events-data.ts";
import { registeredEvents, venueSeeds } from "./catalog.ts";
import { mergeEntries, showDates } from "./register.ts";
import { catchment, forecast } from "./forecast.ts";
import { head, latest, readScores, rootFor, allLatest, type Receipt } from "./sales-store.ts";
import { plusDays, type Scored, type Show, type Forecast } from "./types.ts";
import { holidays, algorithmVersion } from "./params.ts";
type Context = Access & { store: ObjectStore; user: { id: string } };
export const entryHash = (...parts: string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 40);
export async function schedule(ctx: Context) {
  const [entries, custom] = await Promise.all([
    listEntries(ctx.store, ctx, "events"),
    listEntries(ctx.store, ctx, "venues"),
  ]);
  const venues = mergeEntries(venueSeeds, custom);
  const events = [...registeredEvents, ...publicEvents, ...teamEvents(entries)];
  const shows: Show[] = events.flatMap((e) => {
    const venue = venues.find(
      (v) => v.id === e.venueId && cityKey(v.fields.city) === cityKey(e.city),
    );
    if (!venue || e.confirmed !== "已确认") return [];
    return [
      {
        id: e.id,
        title: e.title,
        venueId: venue.id,
        sourceUrl: e.sourceUrl,
        sourceTitle: e.sourceTitle,
        dates: showDates({
          startDate: e.startDate,
          endDate: e.endDate,
          showDates: e.showDates || "",
        }),
      },
    ];
  });
  return { venues, shows };
}
export function venueModel(
  venues: Entry[],
  shows: Show[],
  rows: Scored[],
  today: string,
  through: string,
) {
  const output = venues.map((v) => {
    const events = shows.filter((s) => s.venueId === v.id);
    const dates = [...new Set(events.flatMap((s) => s.dates))].sort();
    const past = dates.filter((d) => d < today && d <= through);
    const basin = catchment(rows, v.fields.city, past);
    return { id: v.id, fields: v.fields, events, past, basin };
  });
  return output;
}
export function forecastCards(
  venues: ReturnType<typeof venueModel>,
  rows: Scored[],
  today: string,
  event?: string,
) {
  return venues
    .flatMap((v) =>
      v.events
        .filter((e) => !event || e.id === event)
        .flatMap((e) =>
          e.dates
            .filter((date) => date >= today && date <= plusDays(today, 20))
            .flatMap((date) => {
              const base = {
                scheduleHash: entryHash(JSON.stringify(v.fields), JSON.stringify(v.events), today),
                event: e.id,
                venue: v.id,
                venueName: v.fields.name,
                title: e.title,
                date,
                sourceUrl: e.sourceUrl,
                capacity: v.fields.capacity || "",
                measured: v.basin.measured,
                state: v.basin.state,
              };
              if (!v.basin.stores.length)
                return [
                  {
                    ...base,
                    id: entryHash(e.id, date),
                    store: "",
                    prediction: null as Forecast | null,
                  },
                ];
              return v.basin.stores.map((s) => ({
                ...base,
                id: entryHash(e.id, s.store, date),
                store: s.store,
                prediction: forecast(
                  rows,
                  s.store,
                  v.events.flatMap((ev) => ev.dates),
                  date,
                ),
              }));
            }),
        ),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.venueName.localeCompare(b.venueName));
}
type Card = ReturnType<typeof forecastCards>[number];
export function withFrozenCards(
  cards: Card[],
  saved: Snapshot[],
  today: string,
  event?: string,
): Card[] {
  const current = saved.filter(
    (s) => s.date >= today && s.date <= plusDays(today, 20) && (!event || s.event === event),
  );
  const frozenDays = new Set(current.map((s) => s.event + "|" + s.date));
  const found = new Map(
    cards.filter((c) => c.store || !frozenDays.has(c.event + "|" + c.date)).map((c) => [c.id, c]),
  );
  for (const snapshot of current) found.set(snapshot.id, snapshot);
  return [...found.values()].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.venueName.localeCompare(b.venueName) ||
      a.store.localeCompare(b.store),
  );
}
export type Snapshot = Omit<Card, "prediction"> & {
  prediction: Forecast;
  salesHash: string;
  preview?: string;
  algorithm: string;
  frozenAt: string;
  version: number;
};
export type Note = { id: string; version: number; fields: Fields; at: string };
type Bucket = "labels" | "reviews" | "stock";
export const notes = (ctx: Context, bucket: Bucket) =>
  allLatest<Note>(ctx.store, rootFor(ctx.user.id) + bucket + "/");
export const snapshots = (ctx: Context) =>
  allLatest<Snapshot>(ctx.store, rootFor(ctx.user.id) + "forecasts/");
export const coveredThrough = (r: Receipt | null) => r?.parts.at(-1)?.last || "";
export function previewHash(card: Card, salesHash: string) {
  return entryHash(algorithmVersion, salesHash, JSON.stringify(card));
}
export async function freeze(ctx: Context, id: string, version: string, preview?: string) {
  safeId(id);
  const root = rootFor(ctx.user.id) + "forecasts/" + id + "/",
    key = root + "0000000001.json";
  const old = await ctx.store.get<Snapshot>(key);
  if (old) {
    if (preview && old.preview !== preview) throw Error("VERSION_CONFLICT");
    return old;
  }
  const receipt = await head(ctx.store, ctx.user.id);
  if (!receipt || receipt.salesHash !== version) throw Error("VERSION_CONFLICT");
  const [{ venues, shows }, rows] = await Promise.all([
    schedule(ctx),
    readScores(ctx.store, ctx.user.id, receipt),
  ]);
  const today = shanghaiDate();
  const card = forecastCards(
    venueModel(venues, shows, rows, today, coveredThrough(receipt)),
    rows,
    today,
  ).find((c) => c.id === id);
  if (!card || !preview || previewHash(card, version) !== preview) throw Error("VERSION_CONFLICT");
  if (!card.prediction || card.date <= shanghaiDate() || coveredThrough(receipt) >= card.date)
    throw Error("只能在演出日前冻结有足够样本的预判。");
  const snapshot: Snapshot = {
    ...card,
    prediction: card.prediction,
    salesHash: version,
    preview,
    algorithm: algorithmVersion,
    frozenAt: new Date().toISOString(),
    version: 1,
  };
  try {
    await ctx.store.put(key, snapshot, true);
    return snapshot;
  } catch (e) {
    const winner = await ctx.store.get<Snapshot>(key);
    if (winner && winner.preview !== preview) throw Error("VERSION_CONFLICT");
    if (winner) return winner;
    throw e;
  }
}
export const reasons = ["活动", "团单", "节假日", "平台促销", "自家营销", "其他"];
export async function saveNote(
  ctx: Context,
  bucket: Bucket,
  id: string,
  expected: number,
  fields: Fields,
) {
  safeId(id);
  if (!Number.isSafeInteger(expected) || expected < 0 || expected >= 9999999999)
    throw Error("INVALID_FIELDS");
  const controls: Record<Bucket, Record<string, readonly string[]>> = {
    labels: { reason: reasons },
    stock: { reason: ["断货", "停卖", "装修", "其他"] },
    reviews: { stock: ["是", "否", "部分"], queue: ["是", "否"] },
  };
  const rules = controls[bucket];
  if (
    !rules ||
    !fields ||
    typeof fields !== "object" ||
    Object.entries(fields).some(
      ([k, v]) =>
        typeof v !== "string" ||
        v.length > 1000 ||
        !(k === "note" || Object.hasOwn(rules, k) || (bucket === "reviews" && k === "actions")),
    ) ||
    Object.entries(rules).some(([k, opts]) => !opts.includes(fields[k]))
  )
    throw Error("INVALID_FIELDS");
  const actions = fields.actions?.split("、").filter(Boolean) ?? [];
  if (bucket === "reviews") {
    if (!actions.length)
      throw Error("INVALID_FIELDS:请至少勾选一项门店应对措施（或勾选「没有调整」）");
    if (actions.some((a) => !["加人", "延时营业", "加备料", "没有调整"].includes(a)))
      throw Error("INVALID_FIELDS:门店应对措施包含无效选项");
    if (actions.includes("没有调整") && actions.length > 1)
      throw Error("INVALID_FIELDS:「没有调整」不能与其他应对措施同时勾选");
    const snap = await ctx.store.get<Snapshot>(
      rootFor(ctx.user.id) + "forecasts/" + id + "/0000000001.json",
    );
    if (!snap || snap.date > shanghaiDate()) throw Error("演出日后可回填。");
  }
  const prefix = rootFor(ctx.user.id) + bucket + "/" + id + "/";
  const old = await latest<Note>(ctx.store, prefix);
  const same = (o: Note | null) =>
    o &&
    Object.keys(o.fields).length === Object.keys(fields).length &&
    Object.entries(fields).every(([k, v]) => o.fields[k] === v);
  if (old && old.version === expected + 1 && same(old)) return old;
  if ((old?.version ?? 0) !== expected) throw Error("VERSION_CONFLICT");
  const next = { id, version: expected + 1, fields, at: new Date().toISOString() };
  const key = prefix + String(next.version).padStart(10, "0") + ".json";
  try {
    await ctx.store.put(key, next, true);
  } catch (e) {
    const winner = await ctx.store.get<Note>(key);
    if (same(winner)) return winner;
    if (winner) throw Error("VERSION_CONFLICT");
    throw e;
  }
  return next;
}
export function autoReason(r: Scored, venues: ReturnType<typeof venueModel>) {
  if (venues.some((v) => v.past.includes(r.date) && v.basin.stores.some((s) => s.store === r.key)))
    return "活动";
  if (holidays.has(r.date)) return "节假日";
  return r.kind === "POS团单" ? "团单" : "待查";
}
export function reviewRows(snaps: Snapshot[], saved: Note[], rows: Scored[]) {
  const byDay = new Map(rows.map((d) => [d.key + "|" + d.date, d]));
  return snaps
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((s) => {
      const actual = byDay.get(s.store + "|" + s.date),
        p = s.prediction;
      return {
        snap: s,
        actual: actual?.sales ?? null,
        orders: actual?.orders ?? null,
        excess: actual ? actual.sales - p.base : null,
        verdict: !actual
          ? "等待实绩"
          : actual.sales < p.sales[0]
            ? "低于下沿"
            : actual.sales > p.sales[1]
              ? "超上沿"
              : "命中区间",
        feedback: saved.find((n) => n.id === s.id),
      };
    });
}
export function parseDateFilter(v: string | undefined) {
  return v && validDay(v) ? v : "";
}
