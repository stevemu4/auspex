import test from "node:test";
import assert from "node:assert/strict";
import { importTableRow, validateImportRow } from "../lib/archive/table-import.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { calendarLanes, clashes, summary } from "../lib/archive/domain.ts";
import { roomCase } from "../lib/archive/room-adapter.ts";
class Memory {
  data = new Map();
  failIndex = false;
  async get(k) {
    return structuredClone(this.data.get(k) ?? null);
  }
  async put(k, v, onlyIfNew) {
    if (onlyIfNew && this.data.has(k)) throw new Error("CONFLICT");
    if (this.failIndex && k.includes("/index/")) {
      this.failIndex = false;
      throw new Error("LOST_RESPONSE");
    }
    this.data.set(k, structuredClone(v));
  }
  async list(p) {
    return [...this.data.keys()].filter((k) => k.startsWith(p));
  }
  async binaryPut(k, v) {
    this.data.set(k, v);
  }
  async binaryGet(k) {
    return this.data.get(k);
  }
}
function row() {
  return {
    schema: "auspex-case-import-v1",
    datasetId: "tea",
    batchLabel: "批次",
    fileName: "材料.xlsx",
    fileSha256: "a".repeat(64),
    externalId: "AUS-0001",
    brand: "真实品牌测试",
    category: "奶茶",
    type: "新品",
    title: "材料待核",
    year: null,
    month: null,
    start: "",
    end: "",
    status: "待核验",
    fields: [
      { label: "项目概况", value: "[S001] 原始线索" },
      { label: "营销打法分析", value: "推测：可能是试饮；也可能只是促销" },
    ],
    sources: [
      {
        id: "S001",
        publisher: "发布者",
        title: "来源",
        kind: "媒体",
        publishedAt: "",
        url: "https://example.com/article",
        accessedAt: "2026-09-22",
        supports: "支持范围",
        excerpt: "原始线索",
        originalText: "原文含未核实数字",
      },
    ],
    images: [],
  };
}
test("import retains unconfirmed facts, source boundaries, unknown dates and external analysis", async () => {
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "owner");
  const r = await importTableRow(repo, "owner", row());
  const c = await repo.get(r.id);
  assert.equal(c.start, "");
  assert.equal(c.imported.year, null);
  assert.equal(c.stage, 0);
  assert.equal(c.runs.length, 0);
  assert.ok(c.facts.length);
  assert.ok(c.facts.every((f) => !f.confirmedBy));
  assert.match(c.material[1].value, /推测/);
  assert.equal(c.evidence[0].sourceLabel, "S001");
  assert.match(c.evidence[0].text, /不作为已确认事实/);
  assert.ok(!("material" in summary(c)));
  assert.equal(roomCase(summary(c), c).actions.length, 0);
  assert.ok(roomCase(summary(c), c).importedRecord);
  assert.deepEqual(calendarLanes([summary(c)]), []);
  assert.equal(clashes(c, { ...c, id: "other", brandId: "other" }), false);
  assert.deepEqual(await new BlobCaseRepository(store, "other").list(), []);
  await assert.rejects(importTableRow(repo, "other", row()), /FORBIDDEN/);
});
test("same file retry does not duplicate or overwrite subsequent human edits; changed payload conflicts", async () => {
  const repo = new BlobCaseRepository(new Memory(), "u");
  const r = await importTableRow(repo, "u", row());
  let c = await repo.get(r.id);
  c.title = "人工更新";
  await repo.save(c, 1, "edit-1");
  assert.equal((await importTableRow(repo, "u", row())).outcome, "existing");
  assert.equal((await repo.get(r.id)).title, "人工更新");
  assert.equal((await repo.list()).length, 1);
  await assert.rejects(
    importTableRow(repo, "u", { ...row(), title: "另一个版本" }),
    /IMPORT_CONFLICT/,
  );
});
test("lost index response repairs from immutable case", async () => {
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "u");
  store.failIndex = true;
  const r = await importTableRow(repo, "u", row());
  assert.equal((await repo.get(r.id)).version, 1);
  assert.equal((await repo.list()).length, 1);
});
test("dates, links, duplicate source IDs and invalid images are rejected before writes", async () => {
  for (const change of [
    { start: "2026-01-01" },
    { year: null, month: 1 },
    { year: 2026, month: 2, start: "2026-02-30" },
    { year: 2026, month: 2, start: "2026-02-01", end: "2026-01-01" },
    { sources: [{ ...row().sources[0], url: "javascript:alert(1)" }] },
    { sources: [row().sources[0], row().sources[0]] },
  ])
    assert.throws(() => validateImportRow({ ...row(), ...change }));
  const store = new Memory();
  await assert.rejects(
    importTableRow(new BlobCaseRepository(store, "u"), "u", {
      ...row(),
      images: [{ label: "图片", base64: Buffer.from("not an image").toString("base64") }],
    }),
    /INVALID_IMAGE/,
  );
  assert.equal(store.data.size, 0);
});
test("original image bytes and correct MIME survive import without a model", async () => {
  const { default: sharp } = await import("sharp");
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#ffeedd" } })
    .png()
    .toBuffer();
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "u");
  const result = await importTableRow(repo, "u", {
    ...row(),
    images: [{ label: "原图", base64: bytes.toString("base64") }],
  });
  const c = await repo.get(result.id),
    e = c.evidence.find((e) => e.kind === "image");
  assert.equal(e.contentType, "image/png");
  assert.deepEqual(Buffer.from(await store.binaryGet(e.blobKey)), bytes);
  assert.ok(e.blobKey.startsWith(repo.root));
});
