import assert from "node:assert/strict";
import test from "node:test";

import {
  buildTemporalEvidenceBlock,
  deriveTemporalContext,
  normalizeTimelineYear,
  validateTemporalResult,
} from "../app/temporal-facts.ts";

const linleeSources = [
  {
    id: "S01",
    title: "林里LINLEE推出系列新品 上线世界杯主题活动",
    url: "https://www.163.com/tech/article/example.html",
    publishedAt: "2026-06-17T10:21:14+08:00",
    snippet:
      "6月17日消息，林里在全国门店上线世界杯主题活动。截至2026年1月，品牌全国门店数量已突破2000家。",
  },
  {
    id: "S02",
    title: "看球喝林里，畅快爽到底！黄皮系列携球星鸭2.0回归",
    url: "https://www.sohu.com/a/example",
    publishedAt: "2026-06-17T11:18:35+08:00",
    snippet: "随着2026世界杯的战火重燃，6月17日主题活动在全国门店上线。",
  },
];

test("locks the Linlee campaign to 2026 from explicit source evidence", () => {
  const context = deriveTemporalContext(linleeSources, new Date("2026-07-29T10:00:00+08:00"));
  assert.equal(context.primaryYear, 2026);
  assert.equal(context.confidence, "high");
  assert.deepEqual(context.explicitSourceIds, ["S02"]);
  assert.deepEqual(context.publicationSourceIds.sort(), ["S01", "S02"]);
});

test("preserves the full year when normalizing a month-day timeline", () => {
  const context = deriveTemporalContext(linleeSources);
  assert.equal(normalizeTimelineYear("6月17日上线", context), "2026年6月17日上线");
  assert.equal(normalizeTimelineYear("2026年6月17日上线", context), "2026年6月17日上线");
});

test("carries source dates and excerpts into the final analysis prompt", () => {
  const context = deriveTemporalContext(linleeSources);
  const block = buildTemporalEvidenceBlock(context, linleeSources);
  assert.match(block, /【项目年份锚点】2026年/);
  assert.match(block, /发布时间：2026-06-17/);
  assert.match(block, /随着2026世界杯/);
  assert.match(block, /https:\/\/www\.sohu\.com/);
});

test("blocks a generated plan that replaces the anchored year", () => {
  const context = deriveTemporalContext(linleeSources);
  const invalid = validateTemporalResult(
    {
      campaign_name: "世界杯黄皮项目",
      project_snapshot: {
        timing: "推测为2023年女足世界杯前夕，待核实",
      },
    },
    context,
  );
  assert.equal(invalid.valid, false);
  assert.equal(invalid.expectedYear, 2026);
  assert.equal(invalid.conflictingYear, 2023);

  const valid = validateTemporalResult(
    {
      campaign_name: "2026世界杯黄皮项目",
      project_snapshot: {
        timing: "2026年6月17日上线；球星鸭继2022年后回归",
      },
    },
    context,
  );
  assert.equal(valid.valid, true);
});

test("does not invent a year from publication dates alone", () => {
  const context = deriveTemporalContext([
    {
      id: "S01",
      title: "品牌项目复盘",
      snippet: "文章回顾了品牌过去几年的营销动作。",
      publishedAt: "2026-07-01",
    },
    {
      id: "S02",
      title: "行业观察",
      snippet: "报道提及该品牌曾经推出主题活动。",
      publishedAt: "2026-07-02",
    },
  ]);
  assert.equal(context.primaryYear, undefined);
  assert.equal(context.confidence, "low");
});

test("unrelated duplicate FIFA hits and game release metadata cannot anchor a Linlee Warcraft campaign", () => {
  const sources = [
    {
      id: "S03",
      title: "林里联名魔兽世界",
      snippet:
        "发布于 2026-10-17 17:00 《魔兽世界》作为一款2004年上线的经典老游戏，风靡20多年。林里推出联名周边。",
    },
    {
      id: "S16",
      title: "FIFA热爱计划x小红书",
      snippet: "FIFA携手小红书助力2021热爱计划，发布笔记参与活动。",
    },
    {
      id: "S17",
      title: "FIFA热爱计划x小红书",
      snippet: "FIFA携手小红书助力2021热爱计划，发布笔记参与活动。",
    },
  ];
  const context = deriveTemporalContext(sources, new Date("2026-11-13"), {
    brand: "林里",
    project: "魔兽世界",
  });
  assert.equal(context.primaryYear, undefined);
  assert.equal(context.confidence, "low");
  assert.equal(
    validateTemporalResult(
      { project_snapshot: { timing: "活动年份未知；游戏2004年上线，报道发表于2026年。" } },
      context,
    ).valid,
    true,
  );
});

test("related explicit campaign dates still enforce the correct year after scoping", () => {
  const context = deriveTemporalContext(linleeSources, new Date("2026-11-13"), {
    brand: "林里",
    project: "世界杯",
  });
  assert.equal(context.primaryYear, 2026);
  assert.equal(
    validateTemporalResult({ project_snapshot: { timing: "2023年上线" } }, context).valid,
    false,
  );
});

test("duplicate content under multiple source IDs cannot inflate confidence", () => {
  const source = { title: "林里魔兽世界联动", snippet: "林里魔兽世界联名活动于2026年10月上线。" };
  const context = deriveTemporalContext(
    [
      { ...source, id: "S01" },
      { ...source, id: "S02" },
    ],
    new Date("2026-11-13"),
    { brand: "林里", project: "魔兽世界" },
  );
  assert.equal(context.primaryYear, 2026);
  assert.equal(context.confidence, "medium");
  assert.deepEqual(context.explicitSourceIds, ["S01"]);
});
