import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  citedStatusTally,
  insightCoverage,
  insightDateRange,
  insightMarkdown,
  matchStatuses,
  parseInsightAnswer,
} from "../lib/archive/calendar-insights.ts";

test("竞品问答区分最近三十天、自然月与当前浏览月", () => {
  assert.deepEqual(insightDateRange("recent", "", "2026-11-11"), {
    start: "2026-10-13",
    end: "2026-11-11",
  });
  assert.deepEqual(insightDateRange("previous", "", "2026-01-01"), {
    start: "2025-12-01",
    end: "2025-12-31",
  });
  assert.deepEqual(insightDateRange("month", "2028-02", "2026-11-11"), {
    start: "2028-02-01",
    end: "2028-02-29",
  });
  assert.throws(() => insightDateRange("month", "2026-13", "2026-11-11"), /INVALID_FIELDS/);
});

test("竞品问答保留跨期阶段与预告，排除报道、未确定在范围内的月精度记录和其他品牌", () => {
  const item = (id, events, brandId = "one") => ({ id, brandId, campaign: { events } });
  const active = { kind: "权益", date: "2026-10-02", end: "2026-10-13", status: "recorded" };
  const planned = { kind: "上新", date: "2026-11-11", status: "planned" };
  const monthOnly = { kind: "上新", month: "2026-11", status: "unverified" };
  const report = { kind: "报道", date: "2026-11-09", status: "recorded" };
  const records = [
    item("a", [active, planned, report]),
    item("b", [monthOnly]),
    item("c", [report]),
    item("d", [active], "two"),
  ];
  const recent = insightCoverage(records, insightDateRange("recent", "", "2026-11-11"), "one");
  assert.deepEqual(
    recent.matches.map(({ item, events }) => [item.id, events]),
    [["a", [active, planned]]],
  );
  assert.equal(recent.monthOnlyOutside, 1);
  const fullMonth = insightCoverage(
    records,
    insightDateRange("month", "2026-11", "2026-11-11"),
    "",
  );
  assert.deepEqual(
    fullMonth.matches.map(({ item }) => item.id),
    ["a", "b"],
  );
  assert.equal(fullMonth.monthOnlyOutside, 0);
});

test("回答只能引用本次读取的案卷，并以案卷元数据生成链接", () => {
  const source = { id: "case-a", brand: "柠野", title: "联名活动" };
  const sources = new Map([["A01", source]]);
  const item = { kind: "动向", text: "推出联名。", refs: ["A01", "[a1]"] };
  const raw = (items) => JSON.stringify({ summary: "一场活动", items });
  assert.deepEqual(parseInsightAnswer(raw([item]), sources), {
    summary: "一场活动",
    items: [{ kind: "动向", text: "推出联名。", sources: [source] }],
    dropped: 0,
    statusConflict: false,
    citedStatus: [{ label: "待复核", count: 1 }],
  });
  assert.equal(parseInsightAnswer(raw(Array(13).fill(item)), sources).items.length, 13);
  assert.throws(
    () => parseInsightAnswer(raw([{ ...item, refs: ["A01", "A02"] }]), sources),
    /MODEL_SCHEMA/,
  );
  assert.throws(() => parseInsightAnswer(raw([{ ...item, refs: [] }]), sources), /MODEL_SCHEMA/);
});

test("最近 7 天范围含当天，共 7 个自然日", () => {
  assert.deepEqual(insightDateRange("week", "", "2026-11-16"), {
    start: "2026-11-10",
    end: "2026-11-16",
  });
});

test("证据状态取自案卷阶段，同一案卷只计一次", () => {
  assert.deepEqual(matchStatuses([{ status: "planned" }, { status: "recorded" }]), [
    "来源记载",
    "仅预告",
  ]);
  const a = { id: "a", brand: "甲", title: "一", statuses: ["仅预告"] };
  const b = { id: "b", brand: "乙", title: "二", statuses: ["来源记载", "仅预告"] };
  assert.deepEqual(
    citedStatusTally([
      { kind: "动向", text: "", sources: [a] },
      { kind: "归纳", text: "", sources: [a, b] },
    ]),
    [
      { label: "仅预告", count: 1 },
      { label: "来源记载 + 仅预告", count: 1 },
    ],
  );
});

const evals = JSON.parse(
  readFileSync(new URL("./fixtures/calendar-insight-evals.json", import.meta.url), "utf8"),
);
const evalSources = new Map(Object.entries(evals.sources));
for (const item of evals.cases)
  for (const mode of ["strict", "lenient"])
    test(`问答校验题集 · ${mode === "strict" ? "首次" : "最终"} · ${item.name}`, () => {
      const expected = item[mode];
      const run = () =>
        parseInsightAnswer(JSON.stringify(item.answer), evalSources, {
          lenient: mode === "lenient",
        });
      if (expected.cause) {
        assert.throws(
          run,
          (error) => error.message === "MODEL_SCHEMA" && error.cause === expected.cause,
        );
        return;
      }
      const result = run();
      assert.deepEqual(
        result.items.map((entry) => entry.kind),
        expected.kinds,
      );
      assert.equal(result.dropped, expected.dropped);
      assert.equal(result.statusConflict, expected.statusConflict);
    });

test("复制的盘点带系统状态、仅摘要提示和案卷链接", () => {
  const { items, citedStatus } = parseInsightAnswer(
    JSON.stringify({
      summary: "概览",
      items: [{ kind: "可借鉴", refs: ["A03"], text: "推测：可参考首日预告。" }],
    }),
    evalSources,
  );
  const text = insightMarkdown(
    {
      question: "有什么可借鉴？",
      scope: "全部品牌",
      result: {
        range: { start: "2026-11-01", end: "2026-11-16" },
        total: 6,
        brands: 5,
        monthOnlyOutside: 1,
        referenced: 6,
        detailed: 3,
        summary: "概览",
        items,
        dropped: 0,
        statusConflict: false,
        citedStatus,
        preview: false,
      },
    },
    "https://example.test",
  );
  assert.match(text, /^# 竞品盘点｜全部品牌｜2026-11-01 至 2026-11-16/);
  assert.match(text, /引用案卷状态：仅预告 1 份/);
  assert.match(text, /古茗 · 首日买一送一（仅预告、仅摘要）https:\/\/example\.test\/c\/c3/);
  assert.match(text, /## 可借鉴/);
});

test("重答和退回首次回答都只保留独立案卷事实，页面与复制共用纠正后的概览", () => {
  const merged = "喜茶联名甲期间同步上线联名乙周边。";
  for (const kind of ["动向", "归纳"]) {
    const raw = JSON.stringify({
      summary: merged,
      items: [{ kind, refs: ["A01", "A02"], text: merged }],
    });
    assert.throws(
      () => parseInsightAnswer(raw, evalSources),
      (e) => e.cause === "grouping",
    );
    const result = parseInsightAnswer(raw, evalSources, { lenient: true });
    assert.deepEqual(
      result.items.map((item) => item.sources.map((s) => s.id)),
      [["c1"], ["c2"]],
    );
    assert.doesNotMatch(JSON.stringify(result), /同步|期间/);
    assert.match(result.items[0].text, /联名甲/);
    assert.match(result.items[1].text, /联名乙/);
  }
  const raw = JSON.stringify({
    summary: "这些活动都已执行。",
    items: [{ kind: "动向", refs: ["A03"], text: "古茗仅预告首日买一送一。" }],
  });
  const result = parseInsightAnswer(raw, evalSources, { lenient: true });
  assert.equal(result.summary, "引用案卷状态：仅预告 1 份。");
  const copy = insightMarkdown(
    {
      question: "最近 7 天",
      scope: "全部品牌",
      result: {
        ...result,
        range: insightDateRange("week", "", "2026-11-18"),
        total: 1,
        brands: 1,
      },
    },
    "https://example.test",
  );
  assert.doesNotMatch(copy, /都已执行/);
  assert.equal(copy.split(result.summary).length, 2);
});
