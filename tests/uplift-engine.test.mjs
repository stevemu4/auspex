import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { scoreDays } from "../lib/uplift/baseline.ts";
import { catchment, forecast } from "../lib/uplift/forecast.ts";
import { plusDays, normalizeStore, pack, unpack, groupBy } from "../lib/uplift/types.ts";
import { corrected, salesIndex, stockFlags } from "../lib/uplift/yoy.ts";
import { head, readScores, stageMonth, commitImport } from "../lib/uplift/sales-store.ts";
import {
  withFrozenCards,
  schedule,
  venueModel,
  forecastCards,
  previewHash,
  reviewRows,
  freeze,
  entryHash,
  saveNote,
} from "../lib/uplift/operations.ts";
import { readSales } from "../lib/uplift/import.ts";
import { rhythm, ipRadar, merchEconomics } from "../lib/uplift/planning.ts";
import { showDates } from "../lib/uplift/register.ts";
import { parseTargets } from "../lib/uplift/benchmarks-schema.ts";

const shows = [
  "2025-02-14",
  "2025-02-15",
  "2025-03-07",
  "2025-03-09",
  "2025-04-04",
  "2025-04-06",
  "2025-05-09",
  "2025-05-11",
  "2025-06-06",
  "2025-06-07",
];
function day(shop, date, sales = 250000) {
  return {
    key: "合成店" + shop,
    opened: "2023-01-01",
    closed: false,
    city: "样本市",
    date,
    sales,
    orders: Math.round(sales / 2500),
    dine: sales - 75000,
    delivery: 75000,
    other: 0,
    pos: 1000,
  };
}
function sample() {
  const rows = [];
  for (let i = 0; i < 180; i++)
    for (let shop = 0; shop < 6; shop++) {
      const date = plusDays("2025-01-01", i),
        d = day(shop, date, shop === 0 && shows.includes(date) ? 625000 : 250000);
      if (date === "2025-05-28" && shop === 1) {
        d.sales += 370000;
        d.dine += 370000;
        d.pos += 370000;
      }
      if (shop === 5) {
        d.opened = "2025-05-01";
        if (date < d.opened) continue;
        if (date === "2025-06-06") {
          d.sales += 900000;
          d.dine += 900000;
        }
      }
      if (date === "2025-05-01") {
        d.sales *= 2;
        d.dine = d.sales - d.delivery;
        d.orders *= 2;
      }
      rows.push(d);
    }
  return rows;
}
test("two-pass baselines separate a concert, POS, city holiday and ramp-up", () => {
  const scored = scoreDays(sample(), new Set(["2025-05-01"])),
    get = (n, d) => scored.find((r) => r.key === "合成店" + n && r.date === d);
  for (const date of shows) {
    const r = get(0, date);
    assert.equal(r.anomaly, true);
    assert.equal(r.kind, "到店");
    assert.ok(Math.abs(r.base / 250000 - 1) < 0.05);
  }
  assert.equal(get(1, "2025-05-28").kind, "POS团单");
  assert.equal(get(1, "2025-05-28").anomaly, true);
  assert.equal(get(2, "2025-05-01").anomaly, false);
  assert.equal(get(5, "2025-06-06").anomaly, false);
  assert.deepEqual(
    catchment(scored, "样本", shows).stores.map((s) => s.store),
    ["合成店0"],
  );
  assert.equal(catchment(scored, "样本", shows.slice(0, 2)).state, "样本不足");
  assert.equal(catchment(scored, "其他城市", shows).state, "样本不足");
  assert.equal(
    catchment(scored, "样本", ["2025-03-10", "2025-04-07", "2025-05-12"]).state,
    "空白场馆",
  );
  const p = forecast(scored, "合成店0", shows, "2025-07-04", new Set());
  assert.ok(p && p.sales[0] <= p.sales[1] && p.orders[0] <= p.orders[1]);
  assert.equal(p.samples, 5);
  assert.equal(p.confidence, "高");
  assert.equal(forecast(scored, "合成店0", shows.slice(0, 2), "2025-07-04"), null);
  assert.equal(normalizeStore(" 合成店3（已闭店） "), "合成店3");
});
test("364-day matched-store seasonality recovers a three-week +10% effect", () => {
  const start = "2026-10-12",
    cur = [],
    old = [];
  for (let i = -28; i < 28; i++)
    for (let shop = 0; shop < 3; shop++) {
      const date = plusDays(start, i),
        seasonal = i < 0 ? 300000 : 240000;
      cur.push(day(shop, date, i >= 0 && i < 21 ? seasonal * 1.1 : seasonal));
      old.push(day(shop, plusDays(date, -364), seasonal));
    }
  const idx = salesIndex([...cur, ...old]);
  for (const offset of [0, 7, 14]) {
    const e = corrected(idx, start, offset, 7, "样本市", "样本大区");
    assert.equal(e.cohort, 3);
    assert.ok(Math.abs(e.rates.sales - 0.1) < 0.00001);
  }
  assert.equal(corrected(salesIndex(cur), start, 0, 7, "样本市", "样本大区"), null);
  assert.equal(corrected(idx, start, 21, 7, "样本市", "样本大区").rates.sales, 0);
  assert.equal(corrected(idx, start, 0, 7, "遥远市", "样本大区"), null);
});
test("stock flags require consecutive days and measured normal peers", () => {
  const recent = [0, 1, 2].flatMap((n) =>
    [0, 1, 2, 3, 4, 5].map((i) => ({
      ...day(i, plusDays("2026-03-01", n), i ? 250000 : 120000),
      base: 250000,
      lift: i ? 1 : 0.48,
      ramp: false,
    })),
  );
  assert.deepEqual(
    stockFlags(recent, "2026-03-01", "2026-03-03", "样本市", "范围").map((f) => [f.store, f.days]),
    [["合成店0", 3]],
  );
  assert.equal(
    stockFlags(
      recent.filter((r) => r.key === "合成店0"),
      "2026-03-01",
      "2026-03-03",
      "样本市",
      "范围",
    ).length,
    0,
  );
});
class MemoryStore {
  json = new Map();
  binary = new Map();
  async get(k) {
    return this.json.get(k) ?? null;
  }
  async list(p) {
    return [...this.json.keys()].filter((k) => k.startsWith(p));
  }
  async put(k, v, only) {
    if (only && this.json.has(k)) throw Error("conflict");
    this.json.set(k, structuredClone(v));
  }
  async binaryPut(k, v) {
    this.binary.set(k, v);
  }
  async binaryGet(k) {
    return this.binary.get(k) ?? null;
  }
}
function summary(months) {
  const all = months.flatMap(unpack),
    dates = all.map((r) => r.date).sort(),
    total = all.reduce((a, r) => a + r.sales, 0);
  return {
    start: dates[0],
    end: dates.at(-1),
    region: "样本大区",
    total,
    channelTotal: total,
    biTotal: total,
    days: all.length,
    stores: new Set(all.map((r) => r.key)).size,
    months: months.map((m) => m.month),
  };
}
test("month import is atomic, retryable and preserves the earlier version and uncovered dates", async () => {
  const store = new MemoryStore(),
    user = "synthetic",
    id = "first";
  const m = pack("2025-07", [day(0, "2025-07-01"), day(0, "2025-07-02")]);
  await stageMonth(store, user, id, m);
  assert.equal(await head(store, user), null);
  await assert.rejects(commitImport(store, user, id, 0, { ...summary([m]), total: 10 }));
  const first = await commitImport(store, user, id, 0, summary([m]));
  assert.equal(first.version, 1);
  assert.deepEqual(await commitImport(store, user, id, 0, summary([m])), first);
  const patch = pack("2025-07", [day(0, "2025-07-01", 400000)]);
  await stageMonth(store, user, "second", patch);
  await assert.rejects(
    commitImport(store, user, "second", 0, summary([patch])),
    /VERSION_CONFLICT/,
  );
  const second = await commitImport(store, user, "second", 1, summary([patch]));
  assert.equal(second.version, 2);
  assert.deepEqual(
    (await readScores(store, user, second)).map((r) => r.sales),
    [400000, 250000],
  );
  assert.deepEqual(
    (await readScores(store, user, first)).map((r) => r.sales),
    [250000, 250000],
  );
  assert.equal(await head(store, "someone-else"), null);
  await assert.rejects(
    stageMonth(store, user, "invalid", {
      ...patch,
      stores: [{ ...patch.stores[0], manager: "synthetic" }],
    }),
  );
});
test("forecast freezes before Shanghai midnight and survives later data and catchment changes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2025-06-30T00:00:00Z") });
  const store = new MemoryStore(),
    id = "synthetic",
    ctx = { store, user: { id }, ownerId: id, canEdit: true };
  const rows = sample(),
    months = [...groupBy(rows, (r) => r.date.slice(0, 7))].map(([m, rs]) => pack(m, rs));
  for (const m of months) await stageMonth(store, id, "data", m);
  const rec = await commitImport(store, id, "data", 0, summary(months));
  const opp = "collection-v1/_control/opportunities/" + id + "/";
  const v = {
    id: "test-venue",
    version: 1,
    fields: {
      name: "合成体育场",
      city: "样本市",
      kind: "体育场",
      sourceTitle: "合成",
      sourceUrl: "https://example.org/program",
    },
  };
  await store.put(opp + "venues/test-venue/0000000001.json", v);
  const event = {
    id: "test-show",
    version: 1,
    fields: {
      title: "合成演出",
      venue: "合成场馆",
      audience: "购票观众",
      city: "样本市",
      kind: "音乐演出",
      startDate: shows[0],
      endDate: "2025-07-05",
      showDates: [...shows, "2025-07-04", "2025-07-05"].join(","),
      venueId: v.id,
      confirmed: "已确认",
      sourceTitle: "合成",
      sourceUrl: "https://example.org/program",
    },
  };
  await store.put(opp + "events/test-show/0000000001.json", event);
  const key = entryHash("team-" + event.id, "合成店0", "2025-07-04");
  const sched = await schedule(ctx),
    points = await readScores(store, id, rec);
  const card = forecastCards(
    venueModel(sched.venues, sched.shows, points, "2025-06-30", "2025-06-29"),
    points,
    "2025-06-30",
  ).find((c) => c.id === key);
  const preview = previewHash(card, rec.salesHash);
  await assert.rejects(freeze(ctx, key, rec.salesHash), /VERSION_CONFLICT/);
  await assert.rejects(
    freeze(ctx, key, rec.salesHash, previewHash({ ...card, measured: 999 }, rec.salesHash)),
    /VERSION_CONFLICT/,
  );
  const snap = await freeze(ctx, key, rec.salesHash, preview);
  assert.deepEqual(snap.prediction, card.prediction);
  await assert.rejects(freeze(ctx, key, rec.salesHash, "other-window"), /VERSION_CONFLICT/);
  assert.equal(snap.prediction.confidence, "高");
  await assert.rejects(
    saveNote(ctx, "reviews", key, 0, { stock: "否", queue: "否", actions: "没有调整" }),
  );
  assert.deepEqual(withFrozenCards([], [snap], "2025-07-01")[0].prediction, snap.prediction);
  const active = pack("2025-07", [day(0, "2025-07-04", 600000)]);
  await stageMonth(store, id, "new", active);
  const newRec = await commitImport(store, id, "new", 1, summary([active]));
  assert.equal((await freeze(ctx, key, newRec.salesHash)).salesHash, rec.salesHash);
  const report = reviewRows([snap], [], await readScores(store, id, newRec))[0];
  assert.equal(report.actual, 600000);
  assert.equal(report.excess, 350000);
  t.mock.timers.setTime(new Date("2025-07-04T16:00:00Z").getTime());
  await assert.rejects(
    freeze(ctx, entryHash("team-" + event.id, "合成店0", "2025-07-05"), newRec.salesHash),
  );
  const fields = { stock: "否", queue: "是", actions: "加人" };
  assert.equal((await saveNote(ctx, "reviews", key, 0, fields)).version, 1);
  await assert.rejects(
    saveNote(ctx, "reviews", key, 0, { ...fields, actions: "加备料" }),
    /VERSION_CONFLICT/,
  );
});
async function workbook(header, lines, region = "测试区", end = "2026-04-02") {
  const wb = new ExcelJS.Workbook(),
    ws = wb.addWorksheet("合成数据");
  ws.addRows([["日期", "2026-04-01 ~ " + end], ["大区", region], ["筛选条件"], header, ...lines]);
  return new Blob([await wb.xlsx.writeBuffer()]);
}
test("browser XLSX parser uses headings, aggregates privately and rejects mismatched exports", async () => {
  const dt = [
      "营业日期",
      "城市",
      "门店名称",
      "堂食/外卖",
      "营业额",
      "订单量",
      "首次开业时间",
      "主管",
    ],
    ch = ["渠道", "营业额", "门店名称", "营业日期"];
  const detail = await workbook(dt, [
    ["2026-04-01", "合成市", "甲店", "堂食", 21, 2, "2024-01-01", "合成管理人"],
    ["2026-04-02", "合成市", "甲店（已闭店）", "外卖", 10.29, 1, "2024-01-01", "合成管理人"],
  ]);
  const cb = [
    ["POS", 21, "甲店", "2026-04-01"],
    ["合成渠道", 10.29, "甲店", "2026-04-02"],
  ];
  const channel = await workbook(ch, cb),
    total = await workbook(["营业额"], [[31.29]]);
  const result = await readSales([channel, total, detail]);
  assert.equal(result.summary.stores, 1);
  assert.equal(result.summary.total, 3129);
  assert.equal(result.summary.days, 2);
  assert.equal(result.months[0].stores[0].closed, true);
  assert.equal(result.months[0].rows[0][7], 2100);
  assert.ok(!JSON.stringify(result).includes("合成管理人"));
  await assert.rejects(readSales([detail, await workbook(ch, cb, "另一区")]), /大区/);
  await assert.rejects(
    readSales([detail, await workbook(ch, cb, "测试区", "2026-04-04")]),
    /日期范围/,
  );
  await assert.rejects(readSales([detail, channel, await workbook(["营业额"], [[0]])]), /合计核对/);
});
test("planning needs evidence and keeps merchant asking prices distinct from costs", () => {
  const cs = ["2024", "2025"].map((y) => ({
    id: y,
    brand: "合成茶",
    brandId: "brand",
    ip: "动物",
    date: y + "-12-10",
    theme: "草莓",
    city: "全国",
    title: "合成上新",
  }));
  const pred = rhythm(
    cs,
    [{ id: "ours", fields: { name: "新品", level: "B", launchDate: "2026-12-11" } }],
    "2026-12-01",
  )[0];
  assert.equal(pred.high, true);
  assert.equal(pred.evidence.length, 2);
  assert.equal(pred.collisions.length, 1);
  assert.equal(rhythm(cs.slice(0, 1), [], "2026-12-01")[0].high, false);
  const radar = ipRadar(
    [
      {
        id: "future",
        fields: {
          ip: "动物",
          eventDate: "2027-01-25",
          level: "S",
          confirmed: "已确认",
          kind: "周年",
        },
      },
    ],
    cs,
    "2026-12-01",
  )[0];
  assert.equal(radar.leadSamples, 0);
  assert.equal(radar.talk, 16);
  assert.equal(radar.due, true);
  const item = {
    id: "gift",
    fields: {
      quantity: "200",
      plannedDays: "20",
      sellingDays: "3",
      skuUnits: "150",
      acquireCost: "10",
      unitCost: "2",
    },
  };
  const e = merchEconomics(item, [
    { fields: { itemId: "gift", price: "20" } },
    { fields: { itemId: "gift", price: "30" } },
  ]);
  assert.equal(e.stockDays, 4);
  assert.equal(e.premium, 2.5);
  assert.equal(e.suggested, 1200);
  assert.throws(() =>
    showDates({ startDate: "2026-01-01", endDate: "2026-01-03", showDates: "2026-01-06" }),
  );
  assert.throws(() => parseTargets({ targets: { 7: 1 } }));
});

test("offline bundle is strictly aggregate-only and its gzip import reconciles", async () => {
  const { verifyAggregate, aggregateSchema, readAggregate } = await import(
    "../lib/uplift/aggregate-file.ts"
  );
  const { gzipSync } = await import("node:zlib");
  const months = [pack("2025-03", [day(0, "2025-03-04")])],
    file = { schema: aggregateSchema, months, summary: summary(months) };
  assert.deepEqual(await readAggregate(new Blob([gzipSync(JSON.stringify(file))])), file);
  assert.throws(() => verifyAggregate({ ...file, sourceRows: [] }));
  assert.throws(() =>
    verifyAggregate({ ...file, summary: { ...file.summary, staff: "synthetic person" } }),
  );
  assert.throws(() =>
    verifyAggregate({
      ...file,
      months: [{ ...months[0], sourceChannels: ["individual-channel"] }],
    }),
  );
  assert.throws(() => verifyAggregate({ ...file, summary: { ...file.summary, days: 2 } }));
});
test("QA-03 partial correction, explicit replacement, race and failed publication", async () => {
  const { previewReplacement } = await import("../lib/uplift/sales-store.ts");
  const s = new MemoryStore(),
    d = "2025-03-01",
    u = "fixture";
  const stage = async (id, rows) => {
    const m = pack("2025-03", rows);
    await stageMonth(s, u, id, m);
    return summary([m]);
  };
  const base = await commitImport(
    s,
    u,
    "a",
    0,
    await stage("a", [day(0, d), day(1, d), day(1, "2025-03-02")]),
  );
  const patch = await stage("b", [day(0, d, 270000)]);
  await stage("c", [day(0, d, 280000)]);
  const race = await Promise.allSettled(
    ["b", "c"].map((id, i) =>
      commitImport(s, u, id, 1, {
        ...patch,
        total: 270000 + i * 10000,
        channelTotal: 270000 + i * 10000,
        biTotal: 270000 + i * 10000,
      }),
    ),
  );
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(race.find((r) => r.status === "rejected").reason.message, /VERSION_CONFLICT/);
  const rec = await head(s, u);
  const rows = await readScores(s, u, rec);
  assert.equal(rows.length, 3);
  assert.equal(rows.filter((r) => r.key === "合成店1" && r.sales === 250000).length, 2);
  const fresh = await stage("d", [day(0, d, 270000)]);
  const removed = await previewReplacement(s, u, "d", 2, fresh);
  assert.deepEqual(removed, [{ date: d, key: "合成店1" }]);
  await assert.rejects(commitImport(s, u, "d", 2, fresh, "replace", []), /核对/);
  const put = s.put.bind(s);
  s.put = async () => {
    throw Error("disk");
  };
  await assert.rejects(commitImport(s, u, "d", 2, fresh, "replace", removed), /disk/);
  assert.equal((await head(s, u)).version, 2);
  s.put = put;
  const final = await commitImport(s, u, "d", 2, fresh, "replace", removed);
  assert.deepEqual(
    (await readScores(s, u, final)).map((r) => r.sales),
    [270000, 250000],
  );
  assert.equal((await readScores(s, u, base)).length, 3);
});
