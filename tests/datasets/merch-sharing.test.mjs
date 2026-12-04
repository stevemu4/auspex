import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { projectMerch, merchVisibility } from "../../lib/merch/scope.ts";
const load = (name) =>
  JSON.parse(readFileSync(new URL(`../../lib/merch/${name}.json`, import.meta.url), "utf8"));
const catalog = load("catalog"),
  pictures = load("photos");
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
    assert.equal(view.photos.length, 175);
    assert.equal(view.catalog.rows.length, 670);
  }
});
