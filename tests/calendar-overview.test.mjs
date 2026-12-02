import test from "node:test";
import assert from "node:assert/strict";
import { campaignInMonth } from "../lib/archive/campaign-view.ts";
import { weekSegments } from "../lib/archive/calendar-overview.ts";
const dates = [
  "2026-09-28",
  "2026-09-29",
  "2026-09-30",
  "2026-10-01",
  "2026-10-02",
  "2026-10-03",
  "2026-10-04",
];
const item = (events, id = "case") => ({ id, brandName: "书亦烧仙草", campaign: { events } });
const event = (id, date, end, kind = "权益") => ({ id, date, end, kind, status: "recorded" });
test("跨月周期逐周截断，保留继续标记，不制造结束日", () => {
  const rows = weekSegments(
    [item([event("range", "2026-09-30", "2026-10-07"), event("node", "2026-10-02")])],
    dates,
  );
  assert.deepEqual(
    rows.map(({ column, span, continuesBefore, continuesAfter, lane }) => ({
      column,
      span,
      continuesBefore,
      continuesAfter,
      lane,
    })),
    [
      { column: 2, span: 5, continuesBefore: false, continuesAfter: true, lane: 0 },
      { column: 4, span: 1, continuesBefore: false, continuesAfter: false, lane: 1 },
    ],
  );
  const next = weekSegments(
    [item([event("range", "2026-09-30", "2026-10-07")])],
    [
      "2026-10-05",
      "2026-10-06",
      "2026-10-07",
      "2026-10-08",
      "2026-10-09",
      "2026-10-10",
      "2026-10-11",
    ],
  )[0];
  assert.equal(next.span, 3);
  assert.equal(next.continuesBefore, true);
  assert.equal(next.continuesAfter, false);
});
test("日期未知不放入日格，报道开关只影响报道", () => {
  const cases = [
    item([
      { id: "month", month: "2026-09", kind: "上新" },
      event("report", "2026-09-30", undefined, "报道"),
      event("invalid", "2026-09-31"),
    ]),
  ];
  assert.equal(weekSegments(cases, dates).length, 0);
  assert.equal(weekSegments(cases, dates, true).length, 1);
});
test("同日多品牌不重叠，相邻节点复用同一行", () => {
  const rows = weekSegments(
    [
      item([event("a", "2026-09-30"), event("b", "2026-10-01")]),
      item([event("c", "2026-09-30")], "other"),
    ],
    dates,
  );
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++)
      if (rows[i].lane === rows[j].lane)
        assert.ok(
          rows[i].column + rows[i].span <= rows[j].column ||
            rows[j].column + rows[j].span <= rows[i].column,
        );
  assert.equal(rows.find((r) => r.event.id === "b").lane, 0);
});

test("报道开关同时控制月份归属：不把次月报道当活动，保留跨月和月精度阶段", () => {
  const previous = item([
    event("launch", "2026-09-24"),
    event("report", "2026-10-01", undefined, "报道"),
  ]);
  assert.equal(campaignInMonth(previous, "2026-10", false), false);
  assert.equal(campaignInMonth(previous, "2026-10", true), true);
  assert.equal(campaignInMonth(previous, "2026-09", false), true);
  assert.equal(
    campaignInMonth(item([event("range", "2026-09-30", "2026-10-07")]), "2026-10", false),
    true,
  );
  assert.equal(
    campaignInMonth(item([{ id: "month", kind: "上新", month: "2026-10" }]), "2026-10", false),
    true,
  );
});

import { weekCampaigns, monthCampaignRows } from "../lib/archive/calendar-overview.ts";
import { campaignTitleParts } from "../lib/archive/campaign-view.ts";
test("同一活动每周合并为一条，阶段在条内分行且不重叠", () => {
  const tutu = item(
    [
      event("warm", "2026-09-29", undefined, "预热"),
      event("launch", "2026-09-30", undefined, "上新"),
      event("store", "2026-09-30", "2026-10-07", "线下"),
    ],
    "tutu",
  );
  const bars = weekCampaigns(
    [tutu, item([event("x", "2026-09-28")], "other")],
    dates,
    false,
    "2026-10",
  );
  assert.equal(bars.length, 2);
  const bar = bars.find((b) => b.item.id === "tutu");
  assert.deepEqual(
    {
      column: bar.column,
      span: bar.span,
      cutAfter: bar.continuesAfter,
      cutBefore: bar.continuesBefore,
      stages: bar.stages.length,
      sublanes: bar.sublanes,
    },
    { column: 1, span: 6, cutAfter: true, cutBefore: false, stages: 3, sublanes: 2 },
  );
  assert.deepEqual(
    bar.stages.map((s) => [s.event.id, s.column, s.span, s.sublane, s.outside]),
    [
      ["warm", 0, 1, 0, true],
      ["store", 1, 5, 0, false],
      ["launch", 1, 1, 1, true],
    ],
  );
  assert.equal(bar.outside, false);
  assert.equal(bars.find((b) => b.item.id === "other").outside, true);
  for (let i = 0; i < bars.length; i++)
    for (let j = i + 1; j < bars.length; j++)
      if (bars[i].lane === bars[j].lane)
        assert.ok(
          bars[i].column + bars[i].span <= bars[j].column ||
            bars[j].column + bars[j].span <= bars[i].column,
        );
});
test("品牌节奏：一活动一行，按月截断，单日节点留出标签位", () => {
  const days = Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`);
  const rows = monthCampaignRows(
    [
      item(
        [
          event("a", "2026-10-06"),
          event("b", "2026-10-07"),
          event("range", "2026-09-30", "2026-10-03"),
        ],
        "one",
      ),
      item([{ id: "m", month: "2026-10", kind: "上新" }], "month-only"),
    ],
    days,
  );
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.deepEqual(
    row.stages.map((s) => [s.event.id, s.column, s.span, s.sublane, s.continuesBefore]),
    [
      ["range", 0, 3, 0, true],
      ["a", 5, 1, 0, false],
      ["b", 6, 1, 1, false],
    ],
  );
  assert.equal(row.sublanes, 2);
});
test("活动标题拆出主题和副题，不重复品牌名", () => {
  assert.deepEqual(
    campaignTitleParts({ brandName: "茶百道", title: "茶百道｜半熟芝士球｜秋季小料上新" }),
    ["半熟芝士球", "秋季小料上新"],
  );
  assert.deepEqual(
    campaignTitleParts({ brandName: "书亦烧仙草", title: "书亦烧仙草 × 大耳朵图图｜一起快乐秋游" }),
    ["大耳朵图图", "一起快乐秋游"],
  );
  assert.deepEqual(campaignTitleParts({ brandName: "喜茶", title: "上海国金炒冰实验室夏日活动" }), [
    "上海国金炒冰实验室夏日活动",
    "",
  ]);
});
test("品牌节奏：月末单日节点标签放左侧，跨出月份的阶段画成截断条", () => {
  const days = Array.from({ length: 30 }, (_, i) => `2026-09-${String(i + 1).padStart(2, "0")}`);
  const [row] = monthCampaignRows(
    [
      item(
        [
          event("warm", "2026-09-29", undefined, "预热"),
          event("launch", "2026-09-30", undefined, "上新"),
          event("store", "2026-09-30", "2026-10-07", "线下"),
        ],
        "tutu",
      ),
    ],
    days,
  );
  const by = Object.fromEntries(row.stages.map((s) => [s.event.id, s]));
  assert.equal(by.warm.labelLeft, true);
  assert.equal(by.launch.labelLeft, true);
  assert.equal(by.store.labelLeft, false);
  assert.equal(by.store.continuesAfter, true);
  assert.notEqual(by.warm.sublane, by.launch.sublane);
});
