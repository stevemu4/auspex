import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { projectMerch, merchVisibility } from "../lib/merch/scope.ts";
const rows = ["a", "b"].map((caseId) => ({
  caseId,
  brand: "示例茶饮",
  kind: "杯",
  form: "随行杯",
  evidenceUrls: ["https://example.org/" + caseId],
}));
const catalog = {
  rows,
  kinds: ["杯"],
  roles: [],
  sources: Object.fromEntries(rows.map((row) => [row.evidenceUrls[0], { title: row.caseId }])),
  stats: { rows: 2, brands: 1, coveredCases: 2, forms: 1, kindCounts: { 杯: 2 } },
};
const pictures = rows.map(({ caseId, brand }) => ({ id: "photo-" + caseId, caseId, brand }));
test("merch shares the table-import case IDs across records, images, evidence and download", () => {
  const id = pictures[0].caseId;
  const caseId =
    "table-" +
    createHash("sha256")
      .update("auspex-tea-history-2024-2025:" + id)
      .digest("hex")
      .slice(0, 32);
  const access = { canEdit: false, policy: { selection: "selected", caseIds: [caseId] } };
  const view = projectMerch(catalog, pictures, access);
  assert.ok(view.photos.length && view.catalog.rows.length);
  assert.equal(view.fullDownload, false);
  assert.deepEqual(new Set(view.catalog.rows.map((r) => r.caseId)), new Set([id]));
  assert.deepEqual(new Set(view.photos.map((p) => p.caseId)), new Set([id]));
  assert.deepEqual(
    new Set(Object.keys(view.catalog.sources)),
    new Set(view.catalog.rows.flatMap((r) => r.evidenceUrls)),
  );
  assert.equal(merchVisibility(access).visible(pictures.find((p) => p.caseId !== id)), false);
  assert.equal(
    merchVisibility({ canEdit: true, policy: null }).visible({ brand: "CoCo都可", caseId: id }),
    false,
  );
});
test("the full workbook is available to full archive readers and editors only", () => {
  const denied = projectMerch(catalog, pictures, { canEdit: false, policy: null });
  assert.equal(denied.catalog.rows.length, 0);
  assert.equal(denied.photos.length, 0);
  assert.equal(denied.fullDownload, false);
  for (const access of [
    { canEdit: true, policy: null },
    { canEdit: false, policy: { selection: "all", caseIds: [] } },
  ]) {
    const view = projectMerch(catalog, pictures, access);
    assert.equal(view.fullDownload, true);
    assert.deepEqual(view.photos, pictures);
    assert.deepEqual(view.catalog.rows, rows);
  }
});
