import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractYuan,
  buildExecutiveRadar,
  runCrossModuleResearch,
  generateForwardBrief,
  buildCompetitorMatrix,
} from "../lib/intelligence/engine.ts";
import { extractCraftTaxonomy, ranked, packagingProfile } from "../lib/packaging/library.ts";
const cases = ["¥19", "¥29"].map((threshold, i) => ({
  id: "c" + i,
  brandName: "测试茶",
  title: "夏日" + i,
  type: "新品",
  threshold,
  merch: [],
  platforms: [],
  start: i ? "2027-04-04" : "2026-12-10",
}));
test("decimal thresholds, complete bins, median and future events", () => {
  assert.equal(extractYuan("满39.9元"), 39.9);
  assert.equal(extractYuan("满39.50元"), 39.5);
  const r = buildExecutiveRadar({ today: "2026-12-23", cases });
  assert.equal(r.kpis.recentCases35d, 1);
  assert.equal(r.kpis.medianThresholdYuan, 24);
  assert.doesNotMatch(JSON.stringify(r), /向.*45.*集中/);
  const amounts = ["¥29.9", "¥39.9", "¥49.9", "满39.50元"];
  assert.deepEqual(
    buildExecutiveRadar({
      cases: amounts.map((threshold, i) => ({ ...cases[0], id: String(i), threshold })),
    }).trends.thresholdDistribution.map((b) => b.count),
    [1, 2, 1, 0],
  );
});
test("no invented conclusions or independent sources", () => {
  assert.throws(() => buildCompetitorMatrix({ cases: [cases[0], cases[0]] }), /INVALID_FIELDS/);
  assert.equal(runCrossModuleResearch({ question: "虾", cases }).citations.length, 0);
  const b = generateForwardBrief({
    cases: [],
    params: { goal: "单杯降本", category: "果汁", season: "秋", targetThreshold: "单杯8元" },
  });
  assert.match(b.markdown, /暂无依据/);
  assert.doesNotMatch(b.markdown, /双杯|高频|真实竞品/);
  assert.doesNotMatch(
    JSON.stringify(buildCompetitorMatrix({ cases })),
    /降低消费者|高门槛方案普遍|盲抽/,
  );
});
test("conservative taxonomy and visual-only ranking", () => {
  for (const name of ["帆布袋", "透明杯", "防水贴纸", "保温袋"])
    assert.doesNotMatch(
      extractCraftTaxonomy({ name, date: "" }).materials.join(),
      /无纺布|高透PET|PVC|覆铝/,
    );
  const rows = [80, 85].map((v, i) => ({
    id: String(i),
    name: "纸袋",
    form: "纸袋",
    brand: "测试",
    title: "",
    date: "2026",
    details: i ? "" : "说明",
    urls: i ? [] : ["https://example.org"],
    photos: [{ id: String(i), rating: { style: "", visual: [v, v, v] }, group: !!i }],
  }));
  assert.deepEqual(
    ranked(rows, "纸袋", null, "score").map((x) => packagingProfile(x.row).visualScore),
    [85, 80],
  );
});
