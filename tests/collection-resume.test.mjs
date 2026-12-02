import test from "node:test";
import assert from "node:assert/strict";
import { resumedSourceRetries } from "../lib/collection/resume.ts";
test("resume recovers only skipped enabled sources without resetting counters or duplicate retries", () => {
  const run = {
    brandIds: ["search-a", "search-b", "search-c", "search-d", "search-e"],
    cursor: 4,
    searches: 13,
    analyses: 26,
    sourceRetries: [{ id: "search-b", attempts: 1, nextAt: "later" }],
  };
  const source = (id, state, enabled = true) => ({
    id,
    kind: "search",
    enabled,
    health: { state },
  });
  const out = resumedSourceRetries(
    run,
    [
      source("search-a", "budget"),
      source("search-b", "budget"),
      source("search-c", "ok"),
      source("search-d", "budget", false),
      source("search-e", "budget"),
    ],
    0,
  );
  assert.deepEqual(out, [
    { id: "search-b", attempts: 1, nextAt: "later" },
    { id: "search-a", attempts: 0, nextAt: "1970-01-01T00:00:00.000Z" },
  ]);
  assert.equal(run.searches, 13);
  assert.equal(run.analyses, 26);
  assert.equal(run.sourceRetries.length, 1);
});
