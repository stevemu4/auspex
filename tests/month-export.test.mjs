import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { selectMonthCases, exportImageSlots } from "../lib/archive/month-export.ts";
import { buildMonthWorkbook } from "../lib/archive/month-export-workbook.ts";
const scope = { month: "2026-10", showReports: false, label: "测试品牌" };
const make = (id, event) => ({
  id,
  brandId: "b",
  brandName: "测试品牌",
  title: "测试活动",
  start: "",
  material: [],
  evidence: [],
  facts: [],
  runs: [],
  merch: [],
  platforms: [],
  campaign: {
    events: [
      {
        id: "e",
        label: "阶段",
        kind: "上新",
        status: "recorded",
        note: "",
        evidenceIds: [],
        ...event,
      },
    ],
    gaps: [],
    coverageThrough: "2026-10-21",
  },
});
test("month export includes overlapping and month-only phases, excludes reports unless selected, applies brand and text", () => {
  const rows = [
    make("cross", { date: "2026-09-30", end: "2026-10-02" }),
    make("month", { month: "2026-10", status: "planned" }),
    make("report", { date: "2026-10-01", kind: "报道" }),
    make("old", { date: "2026-09-01" }),
    make("unknown", {}),
  ];
  assert.deepEqual(
    selectMonthCases(rows, scope).map((r) => r.id),
    ["cross", "month"],
  );
  assert.equal(selectMonthCases(rows, { ...scope, showReports: true }).length, 3);
  assert.equal(selectMonthCases(rows, { ...scope, brand: "other" }).length, 0);
  assert.equal(selectMonthCases(rows, { ...scope, query: "找不到" }).length, 0);
  assert.throws(() => selectMonthCases(rows, { ...scope, month: "2026-13" }));
});
test("image slots keep merchandise distinct from key visuals", () => {
  const images = [
    { id: "m", imageGroup: "周边" },
    { id: "p", imageGroup: "产品" },
    { id: "k", imageGroup: "主视觉" },
    { id: "b", imageGroup: "包材" },
  ];
  assert.deepEqual(
    exportImageSlots(images).visual.map((e) => e.id),
    ["k", "p"],
  );
  assert.deepEqual(
    exportImageSlots(images).materials.map((e) => e.id),
    ["b", "m"],
  );
});
test("workbook embeds images, preserves evidence statuses and real dates, keeps missing effects unknown and strings inert", async () => {
  const r = make("a", { date: "2026-10-16", status: "planned" });
  r.title = '=HYPERLINK("https://evil.invalid")';
  r.runs = [{ answer: "PRIVATE_ANALYSIS_NEVER_EXPORT" }];
  r.evidence = [
    {
      id: "img",
      kind: "image",
      blobKey: "private/image",
      imageGroup: "主视觉",
      imageReview: "machine",
      source: "海报",
      text: "",
      url: "https://example.com/source",
    },
    { id: "missing", kind: "image", blobKey: "private/missing", source: "缺图", text: "" },
  ];
  const { workbook, embedded, failed } = await buildMonthWorkbook(
    [r, make("onlymonth", { month: "2026-10", status: "unverified" })],
    scope,
    async (c, e) =>
      e.id === "img"
        ? { dataUrl: "data:image/jpeg;base64,/9j/2Q==", width: 100, height: 100 }
        : null,
  );
  assert.equal(embedded, 1);
  assert.equal(failed, 1);
  const bytes = await workbook.xlsx.writeBuffer();
  const copy = new ExcelJS.Workbook();
  await copy.xlsx.load(bytes);
  assert.deepEqual(
    copy.worksheets.map((s) => s.name),
    ["案例总览", "图片明细", "活动阶段"],
  );
  assert.equal(copy.getWorksheet("案例总览").getCell("H6").value, "暂无可核实的公开效果数据");
  assert.equal(copy.getWorksheet("案例总览").getCell("C6").type, ExcelJS.ValueType.String);
  assert.equal(copy.getWorksheet("图片明细").getImages().length, 1);
  assert.match(copy.getWorksheet("图片明细").getCell("E6").value, /待人工复核/);
  assert.match(copy.getWorksheet("图片明细").getCell("C7").value, /加载失败/);
  assert.match(copy.getWorksheet("图片明细").getCell("C8").value, /暂无已收录/);
  assert.equal(
    copy.getWorksheet("活动阶段").getCell("C6").value.toISOString(),
    "2026-10-16T00:00:00.000Z",
  );
  assert.equal(copy.getWorksheet("活动阶段").getCell("H6").value, "仅预告");
  assert.equal(copy.getWorksheet("活动阶段").getCell("C7").value, null);
  assert.equal(copy.getWorksheet("活动阶段").getCell("E7").value, "2026-10");
  assert.equal(JSON.stringify(copy.model).includes("PRIVATE_ANALYSIS_NEVER_EXPORT"), false);
});
test("cancellation aborts the export, empty selection cannot create a misleading blank workbook", async () => {
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    () =>
      buildMonthWorkbook(
        [make("a", { date: "2026-10-16" })],
        scope,
        async () => null,
        () => {},
        abort.signal,
      ),
    { name: "AbortError" },
  );
  await assert.rejects(() => buildMonthWorkbook([], scope, async () => null), /没有可导出/);
});
test("02-T5 legacy date intervals survive a cross-month Excel round trip", async () => {
  const source = {
    ...make("legacy", {}),
    campaign: undefined,
    start: "2026-09-29",
    end: "2026-10-03",
  };
  const { workbook } = await buildMonthWorkbook(
    selectMonthCases([source], scope),
    scope,
    async () => null,
  );
  const copy = new ExcelJS.Workbook();
  await copy.xlsx.load(await workbook.xlsx.writeBuffer());
  assert.match(copy.getWorksheet("案例总览").getCell("B6").text, /2026-09-29 至 2026-10-03/);
  assert.equal(
    copy.getWorksheet("活动阶段").getCell("D6").value.toISOString().slice(0, 10),
    "2026-10-03",
  );
});
