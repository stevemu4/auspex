import { assertSupportedRaster } from "./raster.ts";
import {
  categories,
  caseTypes,
  normalize,
  validDate,
  type CaseRecord,
  type Category,
  type CaseType,
} from "./domain.ts";
import { digest, safeId, type BlobCaseRepository } from "./repository.ts";

export const IMPORT_SCHEMA = "auspex-case-import-v1";
export interface ImportRow {
  schema: typeof IMPORT_SCHEMA;
  datasetId: string;
  batchLabel: string;
  fileName: string;
  fileSha256: string;
  externalId: string;
  brand: string;
  category: Category;
  type: CaseType;
  title: string;
  year: number | null;
  month: number | null;
  start: string;
  end: string;
  status: string;
  fields: { label: string; value: string }[];
  sources: {
    id: string;
    publisher: string;
    title: string;
    kind: string;
    publishedAt: string;
    url: string;
    accessedAt: string;
    supports: string;
    excerpt: string;
    originalText: string;
  }[];
  images: { label: string; base64: string }[];
}
function text(value: unknown, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max || (required && !value.trim()))
    throw new Error("INVALID_IMPORT");
  return value;
}
function httpUrl(value: unknown) {
  const s = text(value, 3000);
  if (!s) return s;
  try {
    const u = new URL(s);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) throw new Error();
  } catch {
    throw new Error("INVALID_IMPORT");
  }
  return s;
}
export function validateImportRow(raw: unknown): ImportRow {
  if (!raw || typeof raw !== "object") throw new Error("INVALID_IMPORT");
  const r = raw as ImportRow;
  if (
    r.schema !== IMPORT_SCHEMA ||
    !Array.isArray(r.fields) ||
    r.fields.length > 40 ||
    !Array.isArray(r.sources) ||
    r.sources.length > 40 ||
    !Array.isArray(r.images) ||
    r.images.length > 5
  )
    throw new Error("INVALID_IMPORT");
  if (!categories.includes(r.category) || !caseTypes.includes(r.type))
    throw new Error("INVALID_IMPORT");
  if (r.year !== null && (!Number.isInteger(r.year) || r.year < 1900 || r.year > 2200))
    throw new Error("INVALID_IMPORT");
  if (
    r.month !== null &&
    (r.year === null || !Number.isInteger(r.month) || r.month < 1 || r.month > 12)
  )
    throw new Error("INVALID_IMPORT");
  const start = text(r.start, 10),
    end = text(r.end, 10);
  if (
    (start && !validDate(start)) ||
    (end && (!start || !validDate(end) || end < start)) ||
    (start && (Number(start.slice(0, 4)) !== r.year || Number(start.slice(5, 7)) !== r.month))
  )
    throw new Error("INVALID_IMPORT");
  if (!/^[a-f0-9]{64}$/.test(r.fileSha256)) throw new Error("INVALID_IMPORT");
  const row: ImportRow = {
    schema: IMPORT_SCHEMA,
    datasetId: safeId(r.datasetId),
    batchLabel: text(r.batchLabel, 200, true),
    fileName: text(r.fileName, 240, true),
    fileSha256: r.fileSha256,
    externalId: safeId(r.externalId),
    brand: text(r.brand, 80, true),
    category: r.category,
    type: r.type,
    title: text(r.title, 200, true),
    year: r.year,
    month: r.month,
    start,
    end,
    status: text(r.status, 100, true),
    fields: r.fields.map((f) => ({ label: text(f.label, 80, true), value: text(f.value, 16000) })),
    sources: r.sources.map((s) => {
      if (!validDate(s.accessedAt)) throw new Error("INVALID_IMPORT");
      return {
        id: safeId(s.id),
        publisher: text(s.publisher, 300),
        title: text(s.title, 500, true),
        kind: text(s.kind, 300),
        publishedAt: text(s.publishedAt, 80),
        url: httpUrl(s.url),
        accessedAt: s.accessedAt,
        supports: text(s.supports, 16000),
        excerpt: text(s.excerpt, 4000),
        originalText: text(s.originalText, 20000),
      };
    }),
    images: r.images.map((i) => {
      const base64 = text(i.base64, 4_000_000, true);
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64))
        throw new Error("INVALID_IMAGE");
      return { label: text(i.label, 300, true), base64 };
    }),
  };
  if (
    new Set(row.sources.map((s) => s.id)).size !== row.sources.length ||
    new Set(row.fields.map((f) => f.label)).size !== row.fields.length
  )
    throw new Error("INVALID_IMPORT");
  return row;
}

// Imports are source material, never a human fact confirmation or a model run.
// A stable dataset + external ID survives later batches. Changed rows require review;
// retries repair an index after a lost response but never overwrite an edited case.
export async function importTableRow(
  repo: BlobCaseRepository,
  ownerId: string,
  raw: unknown,
  actorId: string = ownerId,
) {
  if (repo.root !== `archive-v1/${safeId(ownerId)}/`) throw new Error("FORBIDDEN");
  const row = validateImportRow(raw);
  const id = "table-" + digest(row.datasetId + ":" + row.externalId).slice(0, 32);
  const payloadSha256 = digest(JSON.stringify(row));
  const prior = await repo.get(id);
  if (prior) {
    if (prior.imported?.payloadSha256 !== payloadSha256) throw new Error("IMPORT_CONFLICT");
    await repo.reindex(id);
    return { id, outcome: "existing" as const };
  }
  // Validate every image before any persistent write. Original pixels are retained.
  const images = await Promise.all(
    row.images.map(async (image) => {
      const bytes = Buffer.from(image.base64, "base64");
      assertSupportedRaster(bytes);
      try {
        const { default: sharp } = await import("sharp");
        const meta = await sharp(bytes, { limitInputPixels: 25_000_000 }).metadata();
        const contentType = ({ png: "image/png", jpeg: "image/jpeg", webp: "image/webp" } as const)[
          meta.format as "png" | "jpeg" | "webp"
        ];
        if (!contentType || (meta.pages ?? 1) > 1) throw new Error();
        return { ...image, bytes, contentType, sha256: digest(bytes) };
      } catch {
        throw new Error("INVALID_IMAGE");
      }
    }),
  );
  const now = new Date().toISOString();
  let brand = (await repo.brands()).find((b) =>
    [b.name, ...b.aliases].some((n) => normalize(n) === normalize(row.brand)),
  );
  if (!brand) {
    brand = {
      id: "brand-" + digest(normalize(row.brand)).slice(0, 24),
      name: row.brand,
      aliases: [],
      category: row.category,
      createdAt: now,
      updatedAt: now,
    };
    await repo.putBrand(brand);
  }
  const evidence: CaseRecord["evidence"] = row.sources.map((s) => ({
    id: `${id}-${s.id}`,
    caseId: id,
    sourceLabel: s.id,
    kind: s.url ? "link" : "text",
    url: s.url || undefined,
    source: `${s.id} · ${s.title}`,
    observedAt: s.accessedAt,
    uploadedAt: now,
    uploadedBy: actorId,
    text: `发布主体：${s.publisher}\n来源类型（表格记载）：${s.kind}\n发布时间：${s.publishedAt || "未知"}\n支持范围：${s.supports}\n摘录：${s.excerpt || "未提供"}${s.originalText ? `\n\n原表存档（含未核实内容，不作为已确认事实）：\n${s.originalText}` : ""}`,
    verbatim: s.excerpt ? [s.excerpt] : [],
    sha256: digest(JSON.stringify(s)),
  }));
  for (const [n, image] of images.entries()) {
    const blobKey = repo.root + `imports/assets/${image.sha256}`;
    await repo.store.binaryPut(blobKey, Uint8Array.from(image.bytes).buffer);
    evidence.push({
      id: `${id}-image-${n + 1}`,
      caseId: id,
      kind: "image",
      blobKey,
      contentType: image.contentType,
      source: image.label,
      text: "上传表格中的原图，来源及使用范围待复核；不用于补齐未确认的年份或权益。",
      verbatim: [],
      observedAt: now.slice(0, 10),
      uploadedAt: now,
      uploadedBy: actorId,
      sha256: image.sha256,
    });
  }
  const materialText = row.fields.map((f) => `${f.label}：${f.value || "未知"}`).join("\n\n");
  const materialId = `${id}-table`;
  evidence.push({
    id: materialId,
    caseId: id,
    kind: "text",
    source: `${row.fileName} / 案例主表 / ${row.externalId}`,
    text: `表格标记：${row.status}；未代替网站内人工确认。\n\n${materialText}`,
    verbatim: [],
    observedAt: now.slice(0, 10),
    uploadedAt: now,
    uploadedBy: actorId,
    sha256: digest(materialText),
  });
  const candidateLabels = [
    "项目概况",
    "核心产品",
    "产品元素",
    "联名对象",
    "周边／物料",
    "营销机制／权益",
    "传播话题／文案",
    "渠道／线下动作",
    "公开效果数据",
  ];
  const facts = row.fields
    .filter((f) => candidateLabels.includes(f.label) && f.value && f.value.length <= 2000)
    .map((f, i) => ({
      id: `${id}-fact-${i + 1}`,
      caseId: id,
      key: f.label,
      value: f.value,
      evidenceIds: [
        ...new Set([
          materialId,
          ...[...f.value.matchAll(/\b[SO]\d{3}\b/g)]
            .map((m) => `${id}-${m[0]}`)
            .filter((sid) => evidence.some((e) => e.id === sid)),
        ]),
      ],
      confidence: "low" as const,
    }));
  const record: CaseRecord = {
    id,
    brandId: brand.id,
    brandName: brand.name,
    category: row.category,
    type: row.type,
    title: row.title,
    start: row.start,
    end: row.end || undefined,
    dateBasis: row.start ? "表格记载" : "待核实",
    merch: [],
    platforms: [],
    stage: 0,
    evidenceCount: evidence.length,
    ownerId,
    createdAt: now,
    updatedAt: now,
    version: 0,
    requestId: "",
    evidence,
    facts,
    runs: [],
    material: row.fields,
    imported: {
      datasetId: row.datasetId,
      externalId: row.externalId,
      batchLabel: row.batchLabel,
      fileName: row.fileName,
      fileSha256: row.fileSha256,
      payloadSha256,
      status: row.status,
      year: row.year,
      month: row.month,
    },
    signal: { reportPublished: false },
  };
  const requestId = "import-" + payloadSha256.slice(0, 40);
  try {
    await repo.save(record, 0, requestId);
  } catch (error) {
    const saved = await repo.get(id);
    if (saved?.imported?.payloadSha256 !== payloadSha256) throw error;
    await repo.reindex(id);
  }
  return { id, outcome: "created" as const };
}
