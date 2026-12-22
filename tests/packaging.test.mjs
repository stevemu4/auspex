import test from "node:test";
import assert from "node:assert/strict";
import { catalogEntries, fromCase, archiveEntries, links } from "../lib/packaging/records.ts";
import { colorBonus } from "../lib/packaging/color.ts";
import { score, ranked, mergeRows, parts } from "../lib/packaging/library.ts";
import { projectMerch, merchCaseId } from "../lib/merch/scope.ts";
import { requirePrivateRoomOwner } from "../lib/archive/private-rooms.ts";
const row = {
  caseId: "legacy",
  archiveCaseId: "one",
  year: 2026,
  month: 7,
  rowId: "r",
  brand: "喜茶",
  title: "秋日计划",
  form: "纸袋",
  kind: "主题包材",
  name: "兔子纸袋",
  evidenceUrls: ["https://example.com"],
  evidenceText: "纸袋",
};
const pic = { caseId: "legacy", brand: "喜茶", itemNames: ["兔子纸袋"], id: "p" };
const rated = () => ({ visual: [100, 100, 100], style: "插画" });
const [first] = catalogEntries([row], [pic], rated);
test("packaging never treats unrelated or project-only images as item evidence", () => {
  const [v] = catalogEntries(
    [row],
    [
      { ...pic, itemNames: [] },
      { ...pic, caseId: "bad" },
      { ...pic, brand: "其他" },
      { ...pic, archiveCaseId: "other" },
    ],
    rated,
  );
  assert.equal(score(v), null);
  assert.equal(v.photos.length, 0);
  assert.deepEqual(parts(first), [30, 30, 20, 20]);
  assert.equal(score(first), 100);
  assert.equal(
    score(catalogEntries([row], [{ ...pic, itemNames: [row.name, "杯套"] }], rated)[0]),
    95,
  );
  assert.deepEqual(
    links(["javascript:example", "data:image/", "https://example.com", "https://example.com"]),
    ["https://example.com"],
  );
});
test("packaging scope inherits private account, selected cases, and legacy ID mapping", () => {
  assert.throws(() => requirePrivateRoomOwner({ id: "reader", admin: true }), /PRIVATE_ROOM/);
  const r = { ...row, archiveCaseId: undefined };
  const subset = projectMerch(
    { rows: [r, { ...row, caseId: "forbidden" }], roles: [], kinds: [row.kind], sources: {} },
    [pic],
    { canEdit: false, policy: { selection: "selected", caseIds: [merchCaseId(r)] } },
  );
  assert.deepEqual(subset.catalog.rows, [r]);
  assert.equal(catalogEntries(subset.catalog.rows, subset.photos, rated).length, 1);
});
const record = {
  id: "one",
  ownerId: "u",
  brandName: "喜茶",
  title: "秋日",
  version: 1,
  start: "2026-09-01",
  facts: [],
  material: [{ label: "杯材／包装", value: "纸袋、限定杯套、联名杯身" }],
  evidence: [],
  merch: [],
};
test("live project updates merge by case and type, retaining distinct catalog variants", () => {
  const more = fromCase(record);
  assert.deepEqual(
    more.map((x) => x.form),
    ["纸袋", "杯套", "饮品杯"],
  );
  const merged = mergeRows([first, { ...first, id: "second" }], more, new Set(["one"]));
  assert.equal(merged.length, 4);
  assert.ok(merged.every((r) => r.linked));
  assert.equal(
    fromCase({ ...record, material: [], merch: ["没有纸袋", "抱枕", "陶瓷水杯"] }).length,
    0,
  );
  const [p] = fromCase({
    ...record,
    material: [],
    evidence: [{ id: "img", kind: "image", imageGroup: "包材", blobKey: "a" }],
  });
  assert.equal(p.photos[0].archive, "one");
  assert.equal(score(p), null);
});
test("version cache refilters on every request and rejects a different case or owner", async () => {
  let list = [record],
    reads = 0,
    actual = record;
  const repo = {
    root: "archive-v1/u/",
    ownerId: "u",
    store: {
      cacheNamespace: "packaging",
      getMany: async () => {
        reads++;
        return [actual];
      },
    },
    list: async () => list,
  };
  assert.equal((await archiveEntries(repo)).rows.length, 3);
  assert.equal((await archiveEntries(repo)).rows.length, 3);
  assert.equal(reads, 1);
  list = [];
  assert.equal((await archiveEntries(repo)).rows.length, 0);
  list = [{ ...record, version: 2 }];
  actual = { ...list[0], ownerId: "bad" };
  assert.equal((await archiveEntries(repo)).missing, 1);
  actual = { ...list[0], id: "wrong" };
  assert.equal((await archiveEntries(repo)).rows.length, 0);
  actual = { ...list[0], material: [], merch: ["打包袋"] };
  assert.equal((await archiveEntries(repo)).rows[0].form, "手提袋");
});
test("semantic search honors explicit form and brand, keyword fallback finds missing photos", () => {
  const other = { ...first, brand: "古茗", id: "other" },
    sleeve = { ...first, id: "s", form: "杯套" },
    empty = { ...first, photos: [], id: "n" };
  const hits = [{ id: "p", value: 0.44 }];
  assert.deepEqual(
    ranked([first, other, sleeve, empty], "想看喜茶粉色纸袋", hits, "").map((a) => a.row.id),
    ["r"],
  );
  assert.equal(ranked([empty], "秋日 兔子", null, "").length, 1);
  assert.equal(ranked([empty], "秋日 插画", null, "").length, 0);
});
test("missing material and negated packaging are not projects with packaging", () => {
  const material = (value) => fromCase({ ...record, material: [{ label: "杯材／包装", value }] });
  for (const v of ["未提供包材", "无", "暂无纸袋", "没有杯套", "未确认"])
    assert.equal(material(v).length, 0, v);
  assert.deepEqual(
    material("无纺布袋、未提供纸袋").map((x) => x.form),
    ["手提袋"],
  );
});
test("brand alias, year and type constrain visual matches even when another image ranks higher", () => {
  const luc = { ...first, id: "lc", brand: "瑞幸咖啡", form: "杯套" };
  const hits = [{ id: "p", value: 0.31 }];
  const rows = [
    luc,
    first,
    { ...luc, brand: "喜茶", id: "hey" },
    { ...luc, form: "纸袋", id: "bag" },
    { ...luc, id: "older", date: "2025-01" },
  ];
  assert.deepEqual(
    ranked(rows, "2026瑞幸的联名杯套", hits, "").map((a) => a.row.id),
    ["lc"],
  );
});
test("color reranking is bounded and rewards all requested colors without affecting image similarity", () => {
  const pink = [160, 0, 0, 0, 0, 0, 0, 0, 0];
  const red = [0, 400, 0, 0, 0, 0, 0, 0, 0];
  const both = [0, 300, 0, 0, 95, 0, 0, 0, 0];
  assert.ok(colorBonus("粉红色纸袋", pink) > colorBonus("粉红色纸袋", red));
  assert.ok(colorBonus("圣诞红绿配色", both) > colorBonus("圣诞红绿配色", red));
  assert.equal(colorBonus("红色", red), 0.075);
  assert.equal(colorBonus("", pink), 0);
  assert.equal(colorBonus("国风水墨", both), 0);
});
test("live and catalog brands share the same label without widening evidence matching", () => {
  const alias = "林里LINLEE手打柠檬茶";
  const [live] = fromCase({ ...record, brandName: alias });
  const [item] = catalogEntries([{ ...row, brand: alias }], [{ ...pic, brand: "林里" }], rated);
  assert.equal(live.brand, "林里");
  assert.equal(item.brand, live.brand);
  assert.equal(item.photos.length, 0);
  assert.equal(ranked([live], "林里 纸袋", null, "").length, 1);
});
