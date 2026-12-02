import test from "node:test";
import assert from "node:assert/strict";
import {
  activityContent,
  activityDate,
  activityField,
  activityTimeKey,
  sourceUrl,
} from "../lib/archive/activity-view.ts";
const record = {
  id: "case",
  start: "",
  imported: { year: 2026, month: 9 },
  material: [
    { label: "项目概况", value: "上新饮品 [S001]" },
    { label: "营销机制／权益", value: "套餐附杯套与香卡 [S001]" },
    { label: "营销打法分析", value: "推测：提升销量" },
    { label: "核心产品", value: "未提供" },
  ],
  facts: [],
  evidence: [
    {
      id: "e1",
      sourceLabel: "S001",
      kind: "link",
      url: "https://example.org/source",
      text: "",
      source: "品牌公告",
    },
  ],
  runs: [{ inferences: [{ answer: "旧模型判断" }] }],
  merch: [],
  platforms: [],
};
test("action display preserves source references and keeps analysis out of activity content", () => {
  const view = activityContent(record);
  assert.equal(view.overview.text, "上新饮品");
  assert.deepEqual(view.overview.evidenceIds, ["e1"]);
  assert.equal(view.overview.confirmed, false);
  assert.doesNotMatch(JSON.stringify(view), /提升销量|旧模型判断/);
  const combined = activityContent({
    ...record,
    material: [{ label: "核心主题", value: "小狗的爱 [S001/S002]" }],
    evidence: [...record.evidence, { id: "e2", sourceLabel: "S002" }],
  });
  assert.equal(combined.theme.text, "小狗的爱");
  assert.deepEqual(combined.theme.evidenceIds, ["e1", "e2"]);
});
test("only explicit package/product fields are classified; mixed material notes stay combined", () => {
  const view = activityContent(record);
  assert.equal(view.product.text, "");
  assert.equal(view.packaging.text, "");
  assert.equal(view.merch.text, "");
  assert.equal(view.materialNote.text, "套餐附杯套与香卡");
  const next = activityContent({
    ...record,
    material: [
      ...record.material,
      { label: "杯材", value: "限定杯套 [S001]" },
      { label: "核心主题", value: "探秋 [S001]" },
    ],
  });
  assert.equal(next.packaging.text, "限定杯套");
  assert.equal(next.theme.text, "探秋");
});
test("current confirmed fact takes precedence without modifying evidence or record", () => {
  const r = {
    ...record,
    facts: [
      { key: "项目概况", value: "修正后的上新记录", confirmedBy: "editor", evidenceIds: ["e1"] },
    ],
  };
  const before = JSON.stringify(r);
  assert.equal(activityField(r, "项目概况").text, "修正后的上新记录");
  assert.equal(activityField(r, "项目概况").confirmed, true);
  assert.equal(JSON.stringify(r), before);
});
test("month and unknown dates remain imprecise; unsafe source URLs are excluded", () => {
  assert.equal(activityDate(record), "2026.09 · 具体日期待核");
  assert.equal(activityDate({ start: "", imported: { year: null, month: null } }), "日期待核");
  assert.equal(activityDate({ ...record, start: "2026-09-17" }), "2026.09.17");
  assert.equal(sourceUrl("javascript:alert(1)"), undefined);
  assert.equal(
    activityContent({
      ...record,
      evidence: [{ ...record.evidence[0], url: "javascript:alert(1)" }],
    }).sources.length,
    0,
  );
});
test("month-only actions sort in their known month without assigning a day", () => {
  const records = [
    { start: "2026-08-30" },
    { start: "", imported: { year: 2026, month: 9 } },
    { start: "2026-09-17" },
    { start: "" },
  ];
  assert.deepEqual(
    records
      .sort((a, b) => activityTimeKey(b).localeCompare(activityTimeKey(a)))
      .map(activityTimeKey),
    ["2026-09-17", "2026-09", "2026-08-30", ""],
  );
});
