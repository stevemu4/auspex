// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
// Independent v4 regression tests. Desired behavior; local synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CollectionStore } from "../lib/collection/state.ts";
import { defaultSettings } from "../lib/collection/config.ts";
import { tick, startRun } from "../lib/collection/engine.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
const now = new Date().toISOString();
const event = (o = {}) => ({
  id: "ev1",
  label: "全国上线",
  kind: "上新",
  date: "2026-05-13",
  status: "recorded",
  note: "",
  evidenceIds: [],
  ...o,
});
const proposal = (o = {}) => ({
  brand: "heytea",
  title: "芝芝柑普",
  category: "campaigns",
  theme: "",
  product: "",
  mechanic: "",
  packaging: "",
  merch: "",
  scope: "",
  ip: "",
  quotes: { title: "芝芝柑普", date: "", detail: "芝芝柑普" },
  events: [event()],
  reason: "",
  calendar: true,
  ...o,
});
const item = (o = {}) => ({
  url: "https://example.invalid/post",
  title: "喜茶芝芝柑普",
  body: "喜茶芝芝柑普2026年5月13日上线",
  images: [],
  brand: "heytea",
  sourceId: "search-heytea",
  sourceName: "测试",
  publishedAt: now,
  capturedAt: now,
  fullText: true,
  ...o,
});
async function setup(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-v3-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner"),
      repo = new BlobCaseRepository(store, "owner");
    await repo.putBrand({
      id: "heytea",
      name: "喜茶",
      aliases: ["HEYTEA"],
      category: "果茶",
      createdAt: now,
      updatedAt: now,
    });
    await fn({ state, store, repo });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
async function enable(state) {
  await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0 });
  const run = await startRun(state, true);
  return state.save("runs/" + run.id, { ...run, brandIds: [], backfillAt: now }, run.version);
}

// This is the normal queued -> analyze -> assess -> automatic import route.
// No existing case, manual target, paid API or network is involved.
for (const [label, body] of [
  ["cancelled", "喜茶芝芝柑普原定2026年5月13日全国上线的活动现已取消，产品尚未正式上线。"],
  ["postponed", "喜茶芝芝柑普原定2026年5月13日全国上线，现已延期，具体时间另行通知。"],
])
  test("v4: initial auto import must reject " + label + " launch evidence", () =>
    setup(async ({ state, store, repo }) => {
      await enable(state);
      const n = item({
        url: "https://example.invalid/" + label,
        body,
        publishedAt: "2026-05-14T04:00:00Z",
        sourcePublishedAt: "2026-05-14T04:00:00Z",
      });
      const got = await state.receive(n);
      const p = proposal({ quotes: { title: "芝芝柑普", date: body, detail: "芝芝柑普" } });
      let reviews = 0;
      const result = await tick(store, "owner", {
        json: async () => ({}),
        document: async () => ({ body, images: [], sourcePublishedAt: n.sourcePublishedAt }),
        analyze: async () => p,
        review: async () => {
          reviews++;
          throw Error("UNEXPECTED_REVIEW_CALL");
        },
      });
      assert.equal(result.step, "analysis");
      const stored = await state.read("items/" + got.item.id);
      const records = await Promise.all((await repo.list()).map((c) => repo.get(c.id)));
      const recorded = records
        .flatMap((c) => c.campaign?.events || [])
        .filter((e) => e.kind === "上新" && e.status === "recorded");
      assert.equal(
        recorded.length,
        0,
        JSON.stringify({ itemStatus: stored.status, reason: stored.reason, reviews, recorded }),
      );
    }),
  );
test("v4: initial auto import still accepts a clearly executed launch", () =>
  setup(async ({ state, store, repo }) => {
    await enable(state);
    const body = "喜茶芝芝柑普2026年5月13日现已全国上线。";
    const n = item({
      body,
      publishedAt: "2026-05-14T04:00:00Z",
      sourcePublishedAt: "2026-05-14T04:00:00Z",
    });
    const got = await state.receive(n);
    await tick(store, "owner", {
      json: async () => ({}),
      document: async () => ({ body, images: [], sourcePublishedAt: n.sourcePublishedAt }),
      analyze: async () =>
        proposal({ quotes: { title: "芝芝柑普", date: body, detail: "芝芝柑普" } }),
    });
    assert.equal((await state.read("items/" + got.item.id)).status, "imported");
    assert.equal((await repo.list()).length, 1);
  }));
