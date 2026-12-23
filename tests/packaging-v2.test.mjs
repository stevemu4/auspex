import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMoodboardBrief,
  extractCraftTaxonomy,
  formatPackagingDate,
  packagingProfile,
} from "../lib/packaging/library.ts";
import { calibratedColorBonus, dominantColors, paletteSimilarity } from "../lib/packaging/color.ts";
import { fromCase } from "../lib/packaging/records.ts";

test("Packaging 2.0: decoupled visual score is independent of metadata completeness", () => {
  const base = {
    id: "e1",
    project: "p1",
    brand: "山雾茶社",
    title: "宋韵青瓷",
    name: "天青冰裂纹特种纸袋",
    form: "纸袋",
    date: "2026-12-08",
    entity: "宋韵青瓷",
    details: "250g 天青色特种艺术纸，击凸冰裂纹 + 哑金烫印",
    access: "¥42 双杯礼遇",
    urls: ["https://example.com/1"],
    origin: "主题包材",
    linked: true,
    photos: [
      {
        id: "img1",
        caption: "单品",
        credit: "c",
        group: false,
        rating: {
          visual: [94, 92, 90],
          style: "国风水墨",
          secondaryStyle: "极简留白",
          palette: [0, 0, 15, 70, 320, 280, 10, 20, 190],
        },
      },
    ],
  };
  const groupNoMeta = {
    ...base,
    details: "",
    urls: [],
    linked: false,
    photos: [{ ...base.photos[0], group: true }],
  };
  const p1 = packagingProfile(base);
  const p2 = packagingProfile(groupNoMeta);
  assert.equal(p1.visualScore, p2.visualScore);
  assert.equal(p1.tier, "S");
  assert.ok(p1.evidenceBadges.includes("单品实拍"));
  assert.ok(p2.evidenceBadges.includes("项目合照"));
  assert.ok(p1.taxonomy.materials.includes("特种艺术纸"));
  assert.ok(p1.taxonomy.crafts.includes("烫金/烫银"));
  assert.ok(p1.taxonomy.crafts.includes("击凸/压纹"));
});

test("Packaging 2.0: calibratedColorBonus stays <= 0.032 and paletteSimilarity ranks colors accurately", () => {
  const red = [0, 500, 0, 0, 0, 0, 0, 0, 0];
  const green = [0, 0, 0, 0, 500, 0, 0, 0, 0];
  assert.ok(calibratedColorBonus("朱砂红", red) <= 0.032);
  assert.ok(calibratedColorBonus("朱砂红", red) > 0.025);
  assert.equal(Math.round(paletteSimilarity(red, red) * 1000), 1000);
  assert.equal(paletteSimilarity(red, green), 0);
  assert.equal(dominantColors(red)[0]?.id, "red");
});

test("Packaging 2.0: fromCase splits slash clauses cleanly and recognizes new tea forms", () => {
  const rec = {
    id: "c1",
    ownerId: "u",
    brandName: "青果集",
    title: "测试",
    version: 1,
    start: "2026-12-01",
    facts: [],
    material: [{ label: "杯材／包装", value: "含纸袋/无杯套；附咖啡杯与外卖袋" }],
    evidence: [],
    merch: [],
  };
  const forms = fromCase(rec).map((x) => x.form);
  assert.ok(forms.includes("纸袋"));
  assert.ok(forms.includes("饮品杯"));
  assert.ok(forms.includes("手提袋"));
  assert.ok(!forms.includes("杯套"));
  assert.equal(formatPackagingDate("2025-00"), "2025年");
});

test("Packaging 2.0: moodboard brief export contains notes, taxonomy, and reference disclaimer", () => {
  const entry = {
    id: "e1",
    project: "p1",
    brand: "柠野",
    title: "冬日青柚",
    name: "宽底双杯保温袋",
    form: "保温袋",
    date: "2026-12-04",
    entity: "青柚社",
    details: "覆铝膜宽底双杯保温袋，局部烫金",
    access: "¥39 双杯",
    urls: ["https://example.com/a"],
    photos: [],
    origin: "主题包材",
    linked: true,
  };
  const tax = extractCraftTaxonomy(entry);
  assert.ok(tax.materials.includes("覆铝保温"));
  assert.ok(tax.structures.includes("宽底双杯"));
  const brief = buildMoodboardBrief("冬季提案", [entry], { e1: "重点核对宽底承重" });
  assert.match(brief, /冬季提案/);
  assert.match(brief, /重点核对宽底承重/);
  assert.match(brief, /不直接等同于商业表现/);
});

test("choosing a second image pins its score in the wall and the export without mutating the gallery", async () => {
  const { pinPhoto } = await import("../lib/packaging/library.ts");
  const row = {
    brand: "茶",
    name: "春茶",
    title: "春茶",
    details: "",
    urls: [],
    date: "2026-12-01",
    form: "纸袋",
    photos: [55, 91].map((n) => ({ id: "img-" + n, rating: { visual: [n, n, n], style: "国风" } })),
  };
  const saved = pinPhoto(row, "img-91");
  assert.equal(packagingProfile(saved).visualScore, 91);
  assert.equal(packagingProfile(row).visualScore, 55);
  assert.match(buildMoodboardBrief("图", [saved], {}), /img-91[\s\S]*视觉参考 91/);
  assert.equal(pinPhoto(row, "removed"), row);
});
