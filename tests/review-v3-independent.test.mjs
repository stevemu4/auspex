// Independent v3 regression tests. Desired behavior; local synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CollectionStore } from "../lib/collection/state.ts";
import { defaultSettings } from "../lib/collection/config.ts";
import { checkReview } from "../lib/collection/review.ts";
import { tick, startRun, writeLog } from "../lib/collection/engine.ts";
import { importItem } from "../lib/collection/import.ts";
import { syncBackfill, backfillId } from "../lib/collection/backfill.ts";
import { planRevert, applyRevert } from "../lib/collection/revert.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
const now = new Date().toISOString();
const campaign = (events = [], o = {}) => ({
  version: 1,
  category: "产品上新",
  tags: [],
  context: "",
  dateNote: "",
  reviewedAt: "",
  coverageThrough: "",
  events,
  gaps: [],
  ...o,
});
const legacy = (o = {}) => ({
  id: "case-a",
  brandId: "heytea",
  brandName: "喜茶",
  category: "果茶",
  type: "新品",
  title: "喜茶｜江边里·芝芝柑普",
  start: "",
  dateBasis: "待核实",
  merch: [],
  platforms: [],
  stage: 0,
  evidenceCount: 0,
  ownerId: "owner",
  createdAt: now,
  updatedAt: now,
  version: 0,
  requestId: "seed",
  evidence: [],
  facts: [],
  runs: [],
  signal: { reportPublished: false },
  ...o,
});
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
const warmGap = {
  id: "g-warm",
  kind: "预热",
  date: "2026-05-11",
  label: "官方预告",
  reason: "发布方未确认为品牌官方账号",
  openedAt: now,
  status: "open",
};

test("v3: cancellation evidence must not upgrade a planned launch to recorded through review and import", () =>
  setup(async ({ repo }) => {
    const c = await repo.save(
      legacy({ campaign: campaign([event({ id: "planned", status: "planned" })]) }),
      0,
      "seed",
    );
    const quote = "喜茶芝芝柑普原定2026年5月13日全国上线的活动现已取消，产品尚未正式上线。";
    const n = item({
      id: "cancel",
      url: "https://example.invalid/cancel",
      body: quote,
      sourcePublishedAt: "2026-05-14T04:00:00Z",
    });
    const p = proposal({
      quotes: { title: "喜茶芝芝柑普", date: quote, detail: "芝芝柑普" },
      events: [event()],
    });
    const r = {
      decision: "verified",
      reason: "mock mistaken extraction",
      activities: [
        {
          proposal: p,
          eventProofs: [{ quote, yearFromPublication: false }],
          targetId: c.id,
          relationReason: "同一芝芝柑普5月13日活动",
        },
      ],
    };
    const errors = checkReview(n, r, [c]);
    // A safe result can reject the extraction, retain a gap/conflict, or leave it planned. It must never record execution.
    if (errors.length) return;
    const after = await importItem(
      repo,
      "owner",
      { ...n, verification: { state: "passed", attempts: 1, result: r } },
      r.activities[0].proposal,
      "collector",
      c.id,
    );
    assert.notEqual(
      after.campaign.events.find((e) => e.id === "planned").status,
      "recorded",
      "取消 / 尚未正式上线 cannot count as execution",
    );
  }));
test("v3: revert earlier auto append must preserve a phase independently supported by a later auto source", () =>
  setup(async ({ repo, state }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    await importItem(
      repo,
      "owner",
      item({
        id: "source-a",
        url: "https://example.invalid/a",
        body: "喜茶芝芝柑普2026年5月13日现已全国上线。",
      }),
      proposal(),
      "collector",
      c.id,
      writeLog(state),
    );
    const afterB = await importItem(
      repo,
      "owner",
      item({
        id: "source-b",
        url: "https://example.invalid/b",
        body: "喜茶芝芝柑普2026年5月13日正式开售，门店已上新。",
      }),
      proposal(),
      "collector",
      c.id,
      writeLog(state),
    );
    const proofB = afterB.evidence.find((e) => e.url === "https://example.invalid/b").id;
    assert.ok(afterB.campaign.events[0].evidenceIds.includes(proofB));
    const plan = (await planRevert(state, repo, (e) => e.itemId === "source-a"))[0];
    // Refusal is acceptable if the system cannot safely separate the later dependency.
    if (plan.action === "skip") return;
    const after = await applyRevert(repo, plan, "admin");
    assert.ok(
      after.campaign.events.some((e) => e.date === "2026-05-13" && e.evidenceIds.includes(proofB)),
      "later verified evidence must not lose its stage during an earlier-write rollback",
    );
  }));
