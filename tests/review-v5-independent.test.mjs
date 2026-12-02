// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
// Independent v5 tests: source sentence boundaries. Local synthetic data, no network.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CollectionStore } from "../lib/collection/state.ts";
import { defaultSettings } from "../lib/collection/config.ts";
import { tick, startRun } from "../lib/collection/engine.ts";
import { importItem } from "../lib/collection/import.ts";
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
  publishedAt: "2026-05-14T04:00:00Z",
  sourcePublishedAt: "2026-05-14T04:00:00Z",
  capturedAt: now,
  fullText: true,
  ...o,
});
async function setup(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-v5-"));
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
const run1 = async (state, store, body, p) => {
  await enable(state);
  const got = await state.receive(item({ body }));
  let reviews = 0;
  const r = await tick(store, "owner", {
    json: async () => ({}),
    document: async () => ({ body, images: [], sourcePublishedAt: "2026-05-14T04:00:00Z" }),
    analyze: async () => p,
    review: async () => {
      reviews++;
      throw Error("UNEXPECTED");
    },
  });
  return { r, reviews, it: await state.read("items/" + got.item.id) };
};

import { sentenceOf } from "../lib/collection/semantics.ts";

const good = "喜茶芝芝柑普2026年5月13日现已全国上线。";
const unrelated = "另外，去年某门店的旧活动已取消。";
const body = good + unrelated;
const p = () => proposal({ quotes: { title: "芝芝柑普", date: good, detail: "芝芝柑普" } });
test("v5 independent: a quote ending at its sentence boundary must not absorb the next sentence", () => {
  assert.equal(sentenceOf(body, good), good);
});
test("v5 independent: full-sentence date quote with trailing punctuation must not block a legitimate new launch", () =>
  setup(async ({ state, store, repo }) => {
    const { it } = await run1(state, store, body, p());
    assert.equal(
      it.status,
      "imported",
      JSON.stringify({ status: it.status, reason: it.reason, verification: it.verification }),
    );
    assert.equal((await repo.list()).length, 1);
  }));
test("v5 independent: write boundary must accept the same legitimate full-sentence quote", () =>
  setup(async ({ repo }) => {
    const c = await importItem(repo, "owner", item({ id: "legitimate", body }), p(), "collector");
    assert.equal(c.campaign.events[0].status, "recorded");
  }));
test("v5 independent control: reversal inside the SAME sentence must remain included for a trimmed quote", () => {
  const source = "喜茶芝芝柑普原定2026年5月13日全国上线，现已取消。另一场活动不受影响。";
  assert.equal(
    sentenceOf(source, "2026年5月13日全国上线"),
    "喜茶芝芝柑普原定2026年5月13日全国上线，现已取消。",
  );
});
