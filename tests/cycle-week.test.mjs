import test from "node:test";
import assert from "node:assert/strict";
import { weekView } from "../lib/archive/week.ts";
test("按中国时间自然周区分收录时间、活动日期、已回验、作废与日期缺失", () => {
  const a = {
    id: "week-sample",
    start: "2025-01-01",
    createdAt: "2026-12-20T16:00:00Z",
    stage: 2,
    signal: { reviewDueAt: "2026-12-22" },
  };
  const x = weekView(
    [
      a,
      { ...a, start: "2026-12-21", createdAt: "2026-12-20T15:59:59Z", signal: {} },
      { ...a, withdrawnAt: "now" },
      { ...a, signal: { ...a.signal, reviewedAt: "yes" } },
    ],
    "2026-12-22",
  );
  assert.deepEqual(
    [x.start, x.added.count, x.started.count, x.review.count, x.unknown.count],
    ["2026-12-21", 2, 1, 1, 1],
  );
});
