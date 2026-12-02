import test from "node:test";
import assert from "node:assert/strict";
import { pageItems, executionLabel } from "../lib/collection/pagination.ts";
const items = Array.from({ length: 377 }, (_, i) => ({
  id: String(i).padStart(4, "0"),
  capturedAt: "2026-11-01T00:00:00Z",
  status: i === 376 ? "review" : "queued",
  verification: i === 376 ? { state: "conflict" } : undefined,
}));
test("all 377 rows remain accessible across pages without duplicates, including filtered oldest row", () => {
  const found = [];
  for (let p = 1; p <= 8; p++) found.push(...pageItems(items, "all", p).items.map((x) => x.id));
  assert.equal(found.length, 377);
  assert.equal(new Set(found).size, 377);
  assert.deepEqual(
    found,
    items.map((x) => x.id),
  );
  assert.equal(pageItems(items, "conflict", 1).items[0].id, "0376");
  assert.equal(pageItems(items, "automatic", 1).pagination.total, 376);
});
test("page bounds, invalid filters and delegated parent handling are explicit", () => {
  assert.equal(pageItems(items, "all", 999).pagination.page, 8);
  assert.equal(pageItems([], "all", 1).pagination.pages, 1);
  assert.throws(() => pageItems(items, "invalid", 1), /INVALID_FIELDS/);
  assert.throws(() => pageItems(items, "all", NaN));
  assert.equal(pageItems([{ ...items[0], imageState: "delegated" }], "all").pagination.total, 0);
});
test("UI distinguishes an active collection lease from waiting, expired lease, or unrelated admin write", () => {
  const r = { status: "running" };
  assert.equal(executionLabel(r, null, true, 100), "等待续跑");
  assert.equal(executionLabel(r, { purpose: "collection", until: 200 }, true, 100), "正在执行");
  assert.equal(executionLabel(r, { purpose: "mutation", until: 200 }, true, 100), "等待续跑");
  assert.equal(executionLabel(r, { purpose: "collection", until: 99 }, true, 100), "等待续跑");
  assert.equal(executionLabel(r, null, false, 100), "已暂停");
  assert.equal(executionLabel({ status: "done" }, null, true, 100), "本轮完成");
});
