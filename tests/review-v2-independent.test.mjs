// Independent v2 review: desired-behavior assertions; failures reproduce remaining defects. Local synthetic data only.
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
const campaign = (events = [], gaps = []) => ({
  version: 1,
  category: "产品上新",
  tags: [],
  context: "",
  dateNote: "",
  reviewedAt: "",
  coverageThrough: "",
  events,
  gaps,
});
const legacy = (o = {}) => ({
  id: "case-a",
  brandId: "heytea",
  brandName: "喜茶",
  category: "果茶",
  type: "新品",
  title: "喜茶｜示例",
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
  label: "上新",
  kind: "上新",
  date: "2026-05-13",
  status: "recorded",
  note: "",
  evidenceIds: [],
  ...o,
});
const proposal = (o = {}) => ({
  brand: "heytea",
  title: "示例",
  category: "campaigns",
  theme: "",
  product: "",
  mechanic: "",
  packaging: "",
  merch: "",
  scope: "",
  ip: "",
  quotes: { title: "示例", date: "2026年5月13日上线", detail: "示例" },
  events: [event()],
  reason: "",
  calendar: true,
  ...o,
});
const item = (o = {}) => ({
  url: "https://example.invalid/post",
  title: "喜茶示例",
  body: "喜茶示例2026年5月13日上线",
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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-counter-"));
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

test("v2 safety: generic proposal title must not bypass distinctive identity check", () => {
  const target = legacy({
    title: "喜茶｜多肉葡萄新品上市",
    campaign: campaign(),
    imported: { year: 2026 },
  });
  const n = item({
    title: "喜茶芒果新品上市",
    body: "喜茶芒果新品上市，2026年5月13日全国上线。",
    targetCaseId: target.id,
  });
  const p = proposal({
    title: "新品上市",
    quotes: { title: "喜茶芒果新品上市", date: "2026年5月13日全国上线", detail: "芒果新品上市" },
  });
  const r = {
    decision: "verified",
    reason: "",
    activities: [
      {
        proposal: p,
        eventProofs: [{ quote: p.quotes.date, yearFromPublication: false }],
        targetId: target.id,
        relationReason: "新品上市",
      },
    ],
  };
  assert.ok(
    checkReview(n, r, [target]).length > 0,
    "must reject mango source merged into grape via generic proposal title",
  );
});
test("v2 lifecycle: a verified preheat must fill an existing gap even when its date differs from launch", () => {
  const target = legacy({
    title: "喜茶｜示例",
    campaign: {
      ...campaign([event()]),
      pendingPhases: [
        {
          id: "warm-gap",
          kind: "预热",
          date: "2026-05-11",
          label: "官方预告",
          reason: "待补来源",
          openedAt: now,
          status: "open",
        },
      ],
    },
  });
  const n = item({
    title: "喜茶示例活动预告",
    body: "喜茶示例活动预告，敬请期待。",
    targetCaseId: target.id,
    sourceId: "xhs-heytea",
    sourcePublishedAt: "2026-05-11T04:00:00Z",
  });
  const p = proposal({
    quotes: { title: "喜茶示例活动预告", date: "", detail: "示例活动预告" },
    events: [event({ kind: "预热", date: "2026-05-11" })],
  });
  const r = {
    decision: "verified",
    reason: "",
    activities: [
      {
        proposal: p,
        eventProofs: [{ quote: "示例活动预告", yearFromPublication: false }],
        targetId: target.id,
        relationReason: "同一示例活动已有5月11日预热缺口",
      },
    ],
  };
  assert.deepEqual(
    checkReview(n, r, [target]),
    [],
    "official source proves the exact pending phase; should pass before importItem",
  );
});
test("v2 rollback: refuse a stale plan after an intervening manual edit", () =>
  setup(async ({ state, repo }) => {
    const old = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    const added = await importItem(
      repo,
      "owner",
      item({ id: "journal-a" }),
      proposal(),
      "collector",
      old.id,
      writeLog(state),
    );
    const plan = (await planRevert(state, repo))[0];
    assert.equal(plan.action, "remove");
    const edited = await repo.save(
      {
        ...added,
        updatedBy: "editor",
        campaign: {
          ...added.campaign,
          events: added.campaign.events.map((e) => ({ ...e, label: "人工核准后修订的阶段" })),
        },
      },
      added.version,
      "human-after-plan",
    );
    await assert.rejects(
      () => applyRevert(repo, plan, "admin"),
      undefined,
      "stale plan must not delete newly edited stage",
    );
    assert.deepEqual((await repo.get(old.id)).campaign.events, edited.campaign.events);
  }));
test("v2 journal: failed intent persistence must stop the automatic archive write", () =>
  setup(async ({ state, store, repo }) => {
    const old = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    const put = store.put.bind(store);
    store.put = async (key, ...rest) => {
      if (key.startsWith(state.root + "writes/")) throw Error("STORAGE_ERROR");
      return put(key, ...rest);
    };
    await assert.rejects(
      () =>
        importItem(
          repo,
          "owner",
          item({ id: "journal-failure" }),
          proposal(),
          "collector",
          old.id,
          writeLog(state),
        ),
      undefined,
      "must fail closed when write journal is unavailable",
    );
    assert.equal((await repo.get(old.id)).version, 1);
  }));
test("v2 evidence: an actual launch source must upgrade planned phase and attach its proof", () =>
  setup(async ({ repo }) => {
    const old = await repo.save(
      legacy({
        campaign: campaign([
          event({ id: "planned-phase", status: "planned", evidenceIds: ["preview-link"] }),
        ]),
        evidence: [
          {
            id: "preview-link",
            caseId: "case-a",
            kind: "link",
            url: "https://example.invalid/preview",
            text: "此前预告5月13日上线",
            verbatim: [],
            source: "官方预告",
            observedAt: "2026-05-11",
            uploadedAt: now,
            uploadedBy: "seed",
            sha256: "preview",
          },
        ],
      }),
      0,
      "seed",
    );
    const after = await importItem(
      repo,
      "owner",
      item({
        id: "execution-proof",
        url: "https://example.invalid/launch",
        body: "喜茶示例2026年5月13日现已全国上线。",
      }),
      proposal(),
      "collector",
      old.id,
    );
    const phase = after.campaign.events.find((e) => e.kind === "上新" && e.date === "2026-05-13");
    assert.equal(
      phase.status,
      "recorded",
      "later execution evidence must reconcile planned phase, not be discarded by date/kind dedup",
    );
    assert.ok(
      phase.evidenceIds.some(
        (id) => after.evidence.find((e) => e.id === id)?.url === "https://example.invalid/launch",
      ),
    );
  }));
