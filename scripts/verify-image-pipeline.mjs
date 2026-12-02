import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import sharp from "sharp";
import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository, digest } from "../lib/archive/repository.ts";
import { root, jobs, read } from "../lib/image-pipeline/state.ts";
const store = new FileObjectStore(".archive-preview"),
  repo = new BlobCaseRepository(store, "local-preview"),
  rows = await repo.list();
let added = 0,
  decoded = 0,
  withImages = 0,
  totalImages = 0;
const missing = [],
  changed = [];
for (const row of rows) {
  const current = await repo.get(row.id);
  const keys = (await store.list(`archive-v1/local-preview/cases/${row.id}/versions/`)).sort();
  const baseline = await store.get(keys[0]);
  for (const key of [
    "title",
    "brandId",
    "brandName",
    "category",
    "type",
    "start",
    "end",
    "campaign",
    "material",
    "facts",
    "runs",
    "briefs",
  ]) {
    if (key === "campaign" && row.id === "table-bd19080b64b6f4e7cf755cc308813bcd") {
      const { reviewNote: note, ...actual } = current.campaign;
      const { reviewNote: oldNote, ...expected } = baseline.campaign;
      assert.deepEqual(actual, expected);
      assert.equal(
        note,
        oldNote +
          " 补图复核新增：9月21日小食代引述公司发布称联名延期、具体时间另行公告。9月21日与28日仅为原计划，不代表实际执行；配图仅展示预告物料。",
      );
    } else assert.deepEqual(current[key], baseline[key], `${row.id} ${key} changed`);
  }
  for (const old of baseline.evidence)
    assert.deepEqual(
      current.evidence.find((e) => e.id === old.id),
      old,
      `${row.id} original evidence changed`,
    );
  const imgs = current.evidence.filter((e) => e.kind === "image");
  totalImages += imgs.length;
  if (imgs.length) withImages++;
  else missing.push({ id: row.id, title: row.title });
  const fresh = imgs.filter((e) => !baseline.evidence.some((b) => b.id === e.id));
  added += fresh.length;
  if (fresh.length) changed.push({ id: row.id, title: row.title, added: fresh.length });
  const hashes = new Set();
  for (const img of fresh) {
    assert(!hashes.has(img.sha256));
    hashes.add(img.sha256);
    const bytes = Buffer.from(await store.binaryGet(img.blobKey));
    assert.equal(digest(bytes), img.sha256);
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.width, img.imageWidth);
    assert.equal(meta.height, img.imageHeight);
    await sharp(bytes).stats();
    decoded++;
  }
}
const findings = await Promise.all(
  (await fs.readdir(path.join(root(), "findings")))
    .filter((n) => n.endsWith(".json"))
    .map((n) => read(path.join(root(), "findings", n))),
);
const usage = await Promise.all(
  (await fs.readdir(path.join(root(), "usage")))
    .filter((n) => n.endsWith(".json"))
    .map((n) => read(path.join(root(), "usage", n))),
);
const report = {
  checkedAt: new Date().toISOString(),
  cases: rows.length,
  withImages,
  totalImages,
  newImages: added,
  newImagesDecodedAndHashVerified: decoded,
  changedCases: changed.length,
  retainedFields:
    "dates, materials, facts, runs, briefs, original evidence and campaign stages unchanged; only Moumou campaign.reviewNote has an explicitly verified postponement addendum",
  reviews: findings.filter((f) => f.status === "review").length,
  rejected: findings.filter((f) => f.status === "rejected").length,
  manuallyApproved: findings.filter((f) => f.status === "approved").length,
  usage: {
    successfulRequests: usage.length,
    totalTokens: usage.reduce((n, u) => n + (u.usage?.total_tokens || 0), 0),
    byEndpoint: Object.fromEntries(
      [...new Set(usage.map((u) => u.endpoint))].map((p) => [
        p,
        usage.filter((u) => u.endpoint === p).length,
      ]),
    ),
  },
  jobs: (await jobs()).map((j) => ({
    id: j.id,
    status: j.status,
    total: j.items.length,
    errors: j.items.filter((i) => i.status === "error"),
    needsReview: j.items
      .filter((i) => i.status === "review")
      .map(({ title, note }) => ({ title, note })),
  })),
  missing,
  changed,
};
await fs.writeFile(".local-runtime/data-verification.json", JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    {
      ...report,
      changed: undefined,
      jobs: report.jobs.map((j) => ({ ...j, needsReview: undefined })),
    },
    null,
    2,
  ),
);
