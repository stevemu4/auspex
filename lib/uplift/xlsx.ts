// Stream the XML of one worksheet at a time. ExcelJS's browser bundle only exposes
// its in-memory document reader, which retains every cell of a large BI export.
import { SaxesParser } from "saxes";
type Member = { method: number; size: number; length: number; offset: number };
async function bytes(file: Blob, a: number, b: number) {
  return new DataView(await file.slice(a, b).arrayBuffer());
}
async function members(file: Blob) {
  const tail = await bytes(file, Math.max(0, file.size - 65557), file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw Error("文件不是有效的 XLSX 工作簿。");
  const start = tail.getUint32(end + 16, true),
    size = tail.getUint32(end + 12, true);
  if (size > 4e6 || start + size > file.size) throw Error("工作簿目录异常。");
  const cd = await bytes(file, start, start + size),
    result = new Map<string, Member>();
  let i = 0;
  while (i < cd.byteLength) {
    if (cd.getUint32(i, true) !== 0x02014b50) throw Error("无法读取工作簿目录。");
    const len = cd.getUint16(i + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(cd.buffer, cd.byteOffset + i + 46, len));
    result.set(name, {
      method: cd.getUint16(i + 10, true),
      length: cd.getUint32(i + 20, true),
      size: cd.getUint32(i + 24, true),
      offset: cd.getUint32(i + 42, true),
    });
    i += 46 + len + cd.getUint16(i + 30, true) + cd.getUint16(i + 32, true);
  }
  return result;
}
async function parseMember(file: Blob, m: Member, parser: SaxesParser<{ xmlns: false }>) {
  if (m.size > 650 * 1024 * 1024) throw Error("单张工作表过大，请按半年分批导出。");
  const local = await bytes(file, m.offset, m.offset + 30);
  const start = m.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  let stream = file.slice(start, start + m.length).stream();
  if (m.method === 8) stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
  else if (m.method !== 0) throw Error("不支持此工作簿的压缩格式。");
  const reader = stream.getReader(),
    decoder = new TextDecoder();
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > m.size) throw Error("工作簿大小异常。");
      parser.write(decoder.decode(value, { stream: true }));
    }
    parser.write(decoder.decode()).close();
    if (size !== m.size) throw Error("工作表不完整。");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
export async function readWorkbook(file: Blob, onRow: (row: string[], n: number) => void) {
  const zip = await members(file),
    sheets = [...zip].filter(([n]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (sheets.length !== 1) throw Error("每份 BI 导出需包含一张明细工作表。");
  const strings: string[] = [],
    shared = zip.get("xl/sharedStrings.xml");
  if (shared) {
    let value = "",
      inText = false;
    const p = new SaxesParser({ xmlns: false });
    p.on("opentag", (t) => {
      if (t.name === "si") value = "";
      if (t.name === "t") inText = true;
    });
    p.on("text", (s) => {
      if (inText) value += s;
    });
    p.on("closetag", (t) => {
      if (t.name === "t") inText = false;
      if (t.name === "si") strings.push(value);
    });
    await parseMember(file, shared, p);
  }
  const book = zip.get("xl/workbook.xml");
  if (book) {
    const p = new SaxesParser({ xmlns: false });
    p.on("opentag", (t) => {
      if (t.name === "workbookPr" && ["true", "1"].includes(t.attributes.date1904 as string))
        throw Error("请将工作簿日期系统设置为 1900 后再导入。");
    });
    await parseMember(file, book, p);
  }
  let row: string[] = [],
    n = 0,
    col = 0,
    type = "",
    value = "",
    inValue = false;
  const p = new SaxesParser({ xmlns: false });
  p.on("opentag", (t) => {
    if (t.name === "row") {
      row = [];
      n = Number(t.attributes.r) || n + 1;
      col = 0;
    }
    if (t.name === "c") {
      const address = t.attributes.r as string;
      const letters = address?.match(/^[A-Z]+/)?.[0];
      if (letters) col = [...letters].reduce((i, c) => i * 26 + c.charCodeAt(0) - 64, 0) - 1;
      type = String(t.attributes.t || "");
      value = "";
    }
    if (t.name === "v" || t.name === "t") inValue = true;
  });
  p.on("text", (s) => {
    if (inValue) value += s;
  });
  p.on("closetag", (t) => {
    if (t.name === "v" || t.name === "t") inValue = false;
    if (t.name === "c") row[col++] = type === "s" ? (strings[Number(value)] ?? "") : value;
    if (t.name === "row") onRow(row, n);
  });
  await parseMember(file, sheets[0][1], p);
}
