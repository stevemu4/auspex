import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCompetitorMatrix,
  buildExecutiveRadar,
  enforceConfidenceCeiling,
  extractYuan,
  generateForwardBrief,
  runCrossModuleResearch,
} from "../lib/intelligence/engine.ts";

const sampleCases = [
  {
    id: "c1",
    brandId: "b1",
    brandName: "柠野",
    category: "柠檬茶",
    type: "联名",
    title: "冬日青柚联名",
    ip: { name: "冬日青柚社", kind: "艺术插画" },
    start: "2026-12-04",
    end: "2026-12-28",
    mechanic: "购双杯套餐赠宽底保温袋",
    threshold: "¥39 双杯",
    merch: ["保温袋", "徽章"],
    platforms: ["小红书", "小程序"],
    stage: 2,
    evidenceCount: 3,
    version: 1,
  },
  {
    id: "c2",
    brandId: "b2",
    brandName: "山雾茶社",
    category: "奶茶",
    type: "联名",
    title: "宋韵青瓷冬茶季",
    ip: { name: "宋韵青瓷", kind: "文旅文博" },
    start: "2026-12-08",
    end: "2027-01-05",
    mechanic: "购双杯礼遇赠烫金冰裂纹纸袋",
    threshold: "¥42 双杯",
    merch: ["烫金纸袋", "书签"],
    platforms: ["微博", "小红书"],
    stage: 3,
    evidenceCount: 3,
    version: 1,
  },
];

const samplePackaging = [
  {
    id: "p1",
    project: "c2",
    brand: "山雾茶社",
    title: "宋韵青瓷冬茶季",
    name: "宋韵天青特种纸袋",
    form: "纸袋",
    date: "2026-12-08",
    entity: "宋韵青瓷",
    details: "250g 天青特种艺术纸，击凸冰裂纹 + 哑金烫印",
    access: "¥42 双杯",
    urls: ["https://example.com"],
    photos: [
      {
        id: "img1",
        caption: "纸袋",
        credit: "c",
        group: false,
        rating: { visual: [94, 96, 93], style: "国风水墨" },
      },
    ],
    origin: "主题包材",
    linked: true,
  },
];

test("Intelligence 2.0: confidence ceiling downgrades 推定 without >=2 independent citations", () => {
  const valid = new Set(["C01", "C02"]);
  assert.equal(enforceConfidenceCeiling("推定", [], valid), "臆测");
  assert.equal(enforceConfidenceCeiling("推定", ["C01"], valid), "推测");
  assert.equal(enforceConfidenceCeiling("推定", ["C01", "C01"], valid), "推测");
  assert.equal(enforceConfidenceCeiling("推定", ["C01", "C02"], valid), "推测");
  const sources = new Map([
    ["C01", "original"],
    ["C02", "original"],
  ]);
  assert.equal(enforceConfidenceCeiling("推定", ["C01", "C02"], valid, sources), "推测");
  sources.set("C02", "independent");
  assert.equal(enforceConfidenceCeiling("推定", ["C01", "C02"], valid, sources), "推定");
  assert.equal(extractYuan("¥39 双杯套餐"), 39);
  assert.equal(extractYuan("42元礼遇"), 42);
});

test("Intelligence 2.0: executive radar aggregates thresholds, crafts, and citations", () => {
  const radar = buildExecutiveRadar({
    cases: sampleCases,
    packaging: samplePackaging,
    today: "2026-12-23",
  });
  assert.equal(radar.kpis.totalCases, 2);
  assert.equal(radar.kpis.medianThresholdYuan, 40.5);
  assert.ok(radar.signals.length >= 2);
  assert.ok(radar.trends.topCrafts.some((c) => c.label === "特种艺术纸"));
});

test("Intelligence 2.0: cross-module research separates facts, graded inferences, and proposals", () => {
  const report = runCrossModuleResearch({
    question: "宋韵青瓷 特种纸 门槛",
    cases: sampleCases,
    packaging: samplePackaging,
  });
  assert.ok(report.citations.length >= 2);
  assert.ok(report.findings.some((f) => f.layer === "客观事实"));
  assert.ok(report.findings.some((f) => f.layer === "样本解读" && f.confidence));
  assert.ok(report.findings.some((f) => f.layer === "创意建议" && f.verifyMetric));
});

test("Intelligence 2.0: competitor matrix and forward brief cite real sources and export Markdown", () => {
  const matrix = buildCompetitorMatrix({ cases: sampleCases, packaging: samplePackaging });
  assert.equal(matrix.citations.length, 2);
  assert.match(matrix.markdown, /柠野/);
  assert.match(matrix.markdown, /山雾茶社/);

  const brief = generateForwardBrief({
    params: {
      goal: "提升双杯客单",
      category: "柠檬茶",
      season: "春季樱花档",
      targetThreshold: "¥39 双杯",
    },
    cases: sampleCases,
    packaging: samplePackaging,
  });
  assert.ok(brief.concepts.length >= 2);
  assert.ok(brief.citations.length >= 2);
  assert.match(brief.markdown, /可验证假设/);
  assert.match(brief.markdown, /\[C01\]/);
});
