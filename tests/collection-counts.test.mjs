import test from "node:test";
import assert from "node:assert/strict";
import { collectionCounts } from "../lib/collection/counts.ts";
test("overview includes imported work older than the latest 300 rows and excludes delegated parents", () => {
  const rows = [
    { status: "imported" },
    ...Array.from({ length: 300 }, () => ({ status: "queued" })),
    { status: "imported", imageState: "delegated" },
    { status: "review", verification: { state: "conflict" } },
    { status: "review", verification: { state: "waiting" } },
  ];
  assert.deepEqual(collectionCounts(rows), {
    imported: 1,
    automatic: 300,
    conflict: 1,
    waiting: 1,
  });
});
