import ExcelJS from "exceljs";
import type { CaseRecord, Evidence } from "./domain.ts";
import { exportActivity, validateExportSize, type MonthExportScope } from "./month-export.ts";
import { eventInMonth, eventStatus } from "./campaign-view.ts";
import { exactDate } from "./calendar-view.ts";

export interface ExportImage {
  dataUrl: string;
  width: number;
  height: number;
}
export type ImageLoader = (record: CaseRecord, evidence: Evidence) => Promise<ExportImage | null>;
const ink = "FF283F48",
  line = "FFDCE4E7",
  muted = "FF71858E";
const text = (s: string) => {
  if (s.length > 32700) throw Error("某项活动说明超出 Excel 单元格长度限制，请先整理该字段再导出");
  return s;
};
function init(
  wb: ExcelJS.Workbook,
  name: string,
  widths: number[],
  headers: string[],
  title: string,
  note: string,
) {
  const s = wb.addWorksheet(name, {
    views: [{ state: "frozen", xSplit: 2, ySplit: 5, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: "1:5",
    },
  });
  s.columns = widths.map((width) => ({ width }));
  s.mergeCells(2, 1, 2, widths.length);
  s.getCell("A2").value = title;
  s.getCell("A2").font = { name: "Arial", size: 16, bold: true, color: { argb: ink } };
  s.getRow(2).height = 32;
  s.mergeCells(3, 1, 3, widths.length);
  s.getCell("A3").value = note;
  s.getCell("A3").font = { name: "Arial", size: 10, color: { argb: muted } };
  s.getCell("A3").alignment = { wrapText: true, vertical: "middle" };
  s.getRow(3).height = 32;
  s.getRow(4).height = 10;
  headers.forEach((h, i) => {
    const c = s.getCell(5, i + 1);
    c.value = h;
    c.font = { name: "Arial", size: 11, bold: true, color: { argb: ink } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0F4F5" } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = { bottom: { style: "thin", color: { argb: line } } };
  });
  s.getRow(5).height = 32;
  return s;
}
function row(s: ExcelJS.Worksheet, values: ExcelJS.CellValue[], height: number) {
  const r = s.addRow(values.map((v) => (v === "" ? null : typeof v === "string" ? text(v) : v)));
  const needed = values.map((v, i) =>
    typeof v === "string" ? lines(v, Number(s.getColumn(i + 1).width)) * 15 + 12 : 0,
  );
  r.height = Math.min(409, Math.max(height, ...needed));
  r.eachCell({ includeEmpty: true }, (c, i) => {
    c.font = { name: "Arial", size: 11, color: { argb: ink } };
    c.alignment = { vertical: "top", wrapText: true, indent: 1 };
    c.border = {
      bottom: { style: "hair", color: { argb: line } },
      right: { style: "hair", color: { argb: line } },
    };
    if (needed[i - 1] > 409 && typeof c.value === "string") c.note = c.value;
  });
  return r;
}
function link(cell: ExcelJS.Cell, url: string, label: string) {
  cell.value = { text: label, hyperlink: url };
  cell.font = { name: "Arial", size: 11, color: { argb: "FF397E75" }, underline: true };
}
function imageAt(
  s: ExcelJS.Worksheet,
  id: number,
  img: ExportImage,
  col: number,
  r: number,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
) {
  const scale = Math.min(maxW / img.width, maxH / img.height, 1),
    w = img.width * scale,
    h = img.height * scale;
  // Explicit EMU offsets avoid ExcelJS fractional-column sizing with custom widths.
  const tl = {
    col,
    row: r - 1,
    nativeCol: col,
    nativeRow: r - 1,
    nativeColOff: Math.round((x + (maxW - w) / 2) * 9525),
    nativeRowOff: Math.round((y + (maxH - h) / 2) * 9525),
  };
  s.addImage(id, { tl, ext: { width: w, height: h }, editAs: "oneCell" });
}
const lines = (s: string, width: number) =>
  s
    .split("\n")
    .reduce(
      (n, l) =>
        n +
        Math.max(
          1,
          Math.ceil([...l].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0) / (width - 3)),
        ),
      0,
    );

/** Pure export: receives already-authorized records and a loader restricted to their evidence. */
export async function buildMonthWorkbook(
  records: CaseRecord[],
  scope: MonthExportScope,
  loadImage: ImageLoader,
  progress: (text: string) => void = () => {},
  signal?: AbortSignal,
) {
  validateExportSize(records);
  const wb = new ExcelJS.Workbook();
  wb.creator = "AUSPEX";
  wb.created = new Date();
  wb.title = `${scope.month}营销活动`;
  const through = [...new Set(records.map((r) => r.campaign?.coverageThrough).filter(Boolean))]
    .sort()
    .at(-1);
  const note = `${scope.month} · ${scope.label} · ${records.length} 场已收录活动${through ? ` · 资料截至 ${through}` : ""}。按活动阶段归月，跨月活动可重复出现在不同月份；未收录不代表未发生。`;
  const widths = [15, 30, 30, 38, 30, 38, 42, 26, 28, 38];
  const main = init(
    wb,
    "案例总览",
    widths,
    [
      "品牌",
      "活动时间 / 阶段",
      "营销主题 / 名称",
      "主K / 视觉参考",
      "核心产品",
      "周边 / 物料设置",
      "营销机制 / 权益",
      "市场效果",
      "来源",
      "适用范围 / 待核信息",
    ],
    `${scope.month.replace("-", "年")}月 · 案例总览`,
    note,
  );
  const gallery = init(
    wb,
    "图片明细",
    [15, 32, 42, 16, 40, 30, 30],
    ["品牌", "活动名称", "活动图片", "图片分类", "图注 / 复核状态", "来源报道", "案卷原图"],
    "活动图片",
    "全部已收录配图以缩略副本嵌入；原图链接需登录 AUSPEX。缺图与加载失败分别标记。主表仅展示代表图。",
  );
  const stages = init(
    wb,
    "活动阶段",
    [15, 32, 16, 16, 15, 13, 28, 15, 14, 45, 40],
    [
      "品牌",
      "活动名称",
      "阶段日期",
      "阶段结束",
      "仅知月份",
      "阶段类型",
      "阶段内容",
      "证据状态",
      "属于本月",
      "补充说明",
      "阶段来源",
    ],
    "活动阶段",
    "保留所选案例的完整节奏。媒体报道是否包含跟随日历开关；日期为空时以“仅知月份”或待核说明为准。",
  );
  let embedded = 0,
    failed = 0,
    totalBytes = 0;
  const allImages = records.reduce(
    (n, r) => n + r.evidence.filter((e) => e.kind === "image" && e.blobKey).length,
    0,
  );
  let processed = 0;
  for (const record of records) {
    signal?.throwIfAborted();
    const a = exportActivity(record, scope),
      c = a.c;
    const material =
      [
        c.packaging.text && `包材：${c.packaging.text}`,
        c.merch.text && `周边：${c.merch.text}`,
        c.materialNote.text,
      ]
        .filter(Boolean)
        .join("\n") || "物料信息待补";
    const bounds = [
      c.scope.text,
      c.channels.text,
      c.unknown.text,
      ...(record.campaign?.gaps || []),
    ].filter(Boolean);
    const values = [
      record.brandName,
      a.dates || "日期待核",
      `${record.title}${c.theme.text && !record.title.includes(c.theme.text) ? `\n\n主题：${c.theme.text}` : ""}`,
      a.slots.visual.length ? "" : "暂无主视觉或产品图；其他图片见明细",
      c.product.text || "产品信息待补",
      material,
      [c.mechanic.text || "参与规则待补", c.threshold?.text && "门槛：" + c.threshold.text]
        .filter(Boolean)
        .join("\n"),
      c.results.text || "暂无可核实的公开效果数据",
      a.sources.length ? `来源 ${a.sources.length} 条（见单元格批注及图片明细）` : "公开来源待补",
      [...new Set(bounds)].join("\n") || "未列明其他待核项",
    ];
    const height = Math.min(
      409,
      Math.max(
        180,
        ...values.map(
          (v, i) => lines(v, widths[i]) * 15 + (i === 5 && a.slots.materials.length ? 155 : 12),
        ),
      ),
    );
    const mr = row(main, values, height);
    if (a.sources.length) {
      link(mr.getCell(9), a.sources[0], `来源报道（共 ${a.sources.length} 条）`);
      mr.getCell(9).note = a.sources.join("\n");
    }
    if (
      values.some(
        (v, i) => lines(v, widths[i]) * 15 + (i === 5 && a.slots.materials.length ? 155 : 12) > 409,
      )
    )
      mr.eachCell((cell) => {
        if (typeof cell.value === "string") cell.note = cell.value;
      });
    for (const e of a.events) {
      const r = row(
        stages,
        [
          record.brandName,
          record.title,
          exactDate(e.date) ? new Date(`${e.date}T00:00:00Z`) : null,
          exactDate(e.end) ? new Date(`${e.end}T00:00:00Z`) : null,
          e.month || "",
          e.kind,
          e.label,
          eventStatus[e.status],
          eventInMonth(e, scope.month) ? "是" : "否",
          e.note || (!e.date ? "具体日期待核" : ""),
          e.evidenceIds
            .map(
              (id) =>
                record.evidence.find((v) => v.id === id)?.url ||
                record.evidence.find((v) => v.id === id)?.source ||
                "",
            )
            .filter(Boolean)
            .join("\n"),
        ],
        66,
      );
      r.getCell(3).numFmt = "yyyy-mm-dd";
      r.getCell(4).numFmt = "yyyy-mm-dd";
    }
    if (!c.images.length)
      row(gallery, [record.brandName, record.title, "暂无已收录图片", "", "", "", ""], 56);
    for (const e of c.images) {
      signal?.throwIfAborted();
      progress(`处理图片 ${++processed} / ${allImages}`);
      const img = await loadImage(record, e);
      signal?.throwIfAborted();
      const gr = row(
        gallery,
        [
          record.brandName,
          record.title,
          img ? "" : "图片加载失败，未嵌入",
          e.imageGroup || "未分类",
          `${e.caption || e.source}\n\n${e.sourceLabel || ""}${e.imageReview === "machine" ? "\nDS 初筛 · 待人工复核" : ""}`,
          e.url || "来源待补",
          "",
        ],
        180,
      );
      if (/^https?:\/\//i.test(e.url || "")) link(gr.getCell(6), e.url!, "查看来源报道");
      // Only an application-relative URL is emitted here; the caller supplies the trusted origin.
      gr.getCell(7).value =
        `/api/archive/cases/${encodeURIComponent(record.id)}/evidence/${encodeURIComponent(e.id)}`;
      if (!img) {
        failed++;
        gr.getCell(3).font = { name: "Arial", size: 11, color: { argb: "FF9E5544" } };
        if (a.slots.visual.some((v) => v.id === e.id))
          mr.getCell(4).value = "部分参考图加载失败，见图片明细";
        if (a.slots.materials.some((v) => v.id === e.id))
          mr.getCell(6).note = "部分物料图加载失败，见图片明细";
        continue;
      }
      totalBytes += img.dataUrl.length * 0.75;
      if (totalBytes > 32 * 1024 * 1024) throw Error("图片总量较大，请按品牌分批导出");
      const id = wb.addImage({ base64: img.dataUrl, extension: "jpeg" });
      embedded++;
      imageAt(gallery, id, img, 2, gr.number, 8, 8, 282, 224);
      const vi = a.slots.visual.findIndex((v) => v.id === e.id),
        mi = a.slots.materials.findIndex((v) => v.id === e.id);
      if (vi >= 0) {
        const count = a.slots.visual.length,
          w = count === 1 ? 250 : 122;
        imageAt(
          main,
          id,
          img,
          3,
          mr.number,
          8 + vi * (w + 6),
          12,
          w,
          Math.min(228, (height * 4) / 3 - 24),
        );
      }
      if (mi >= 0) {
        const count = a.slots.materials.length,
          w = count === 1 ? 250 : 122;
        imageAt(main, id, img, 5, mr.number, 8 + mi * (w + 6), (height * 4) / 3 - 182, w, 170);
      }
    }
  }
  for (const s of [main, gallery, stages]) {
    s.autoFilter = { from: { row: 5, column: 1 }, to: { row: s.rowCount, column: s.columnCount } };
    s.pageSetup.printArea = `A1:${s.getColumn(s.columnCount).letter}${s.rowCount}`;
  }
  return { workbook: wb, embedded, failed };
}
