import test from "node:test";
import assert from "node:assert/strict";
import { findCases, provenance } from "../lib/intelligence/query.ts";
import { runCrossModuleResearch } from "../lib/intelligence/engine.ts";
const a = {
  id: "a",
  brandName: "甲",
  title: "春节柠檬茶联名",
  start: "2026-12-01",
  threshold: "满38减5元",
  mechanic: "双杯送保温袋",
  merch: ["保温袋"],
  type: "联名",
};
const rows = [a, { ...a, id: "b", title: "抹茶", mechanic: "双杯", merch: ["纸袋"] }];
test("自然语言检索按活动时间与主题交集，保留未知限制", () => {
  for (const [q, n] of [
    ["最近柠檬茶品牌都怎么做联名？", 1],
    ["哪些品牌用了保温袋", 1],
    ["双杯门槛一般定多少钱", 2],
    ["春节联名做什么周边好", 1],
    ["火星联名", 0],
    ["近3天联名", 0],
    ["2026-12", 2],
    ["联名 纸袋", 1],
  ])
    assert.equal(findCases(rows, q, undefined, Date.parse("2026-12-21")).length, n, q);
});
test("完整命中数量独立于引用上限", () => {
  const r = runCrossModuleResearch({
    cases: Array.from({ length: 12 }, (_, i) => ({ ...a, id: String(i) })),
    question: "联名",
  });
  assert.equal(r.coverage.casesMatched, 12);
  assert.equal(r.coverage.casesShown, 8);
});
test("重复证据和未确认内容不增加来源数", () => {
  const rec = {
    facts: [{ confirmedBy: "editor", evidenceIds: ["1"] }],
    evidence: [{ id: "1", sha256: "dup", url: "https://example.com/1" }],
  };
  assert.equal(
    provenance([
      { ...rec, id: "1" },
      { ...rec, id: "2" },
      { ...rec, id: "3", facts: [] },
    ]).size,
    1,
  );
});
