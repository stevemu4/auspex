// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
// v3：针对 Codex v2 复核 5 项发现的补充验收（期望正确行为）。隔离 FileObjectStore + 手写模拟 DS 输出，不代表真实 DS/存储行为。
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

// ---------- 发现2：完整管线 ----------
test("发现2 全流程：官方小红书 5/11 预热经 provider.review → tick → 写回案卷，关闭对应缺口与补证任务", () =>
  setup(async ({ state, store, repo }) => {
    const c = await repo.save(
      legacy({ campaign: campaign([event({ status: "planned" })], { pendingPhases: [warmGap] }) }),
      0,
      "seed",
    );
    await syncBackfill(state, repo, 5);
    assert.equal((await state.read("items/" + backfillId(c.id))).status, "review");
    await enable(state);
    const got = await state.receive(
      item({
        url: "https://www.xiaohongshu.com/explore/" + "a".repeat(24),
        title: "喜茶 江边里·芝芝柑普",
        body: "喜茶 江边里·芝芝柑普 5/13 限时全国上线，敬请期待",
        sourceId: "xhs-heytea",
        publishedAt: "2026-05-11T04:00:00.000Z",
        sourcePublishedAt: "2026-05-11T04:00:00.000Z",
        targetCaseId: c.id,
      }),
    ); // 小红书线索的 publishedAt 就是帖子发布时间
    await state.save(
      "items/" + got.item.id,
      { ...got.item, status: "review", verification: { state: "queued", attempts: 0 } },
      got.item.version,
    );
    let calls = 0;
    const api = {
      json: async () => ({}),
      review: async (n, cases) => {
        calls++;
        assert.deepEqual(
          cases.map((x) => x.id),
          [c.id],
        );
        return {
          decision: "verified",
          reason: "模拟复核",
          activities: [
            {
              proposal: proposal({
                title: "江边里·芝芝柑普",
                quotes: {
                  title: "江边里·芝芝柑普",
                  date: "",
                  detail: "江边里·芝芝柑普 5/13 限时全国上线",
                },
                events: [event({ kind: "预热", label: "官方预告", date: "2026-05-11" })],
              }),
              eventProofs: [
                {
                  quote: "江边里·芝芝柑普 5/13 限时全国上线，敬请期待",
                  yearFromPublication: false,
                },
              ],
              targetId: c.id,
              relationReason: "同一芝芝柑普活动的5/11预热缺口",
            },
          ],
        };
      },
    };
    assert.equal((await tick(store, "owner", api)).step, "review");
    assert.equal((await tick(store, "owner", api)).step, undefined);
    const after = await repo.get(c.id);
    const warm = after.campaign.events.find((e) => e.kind === "预热");
    assert.equal(calls, 1);
    assert.equal(warm.date, "2026-05-11");
    assert.equal(warm.basis, "publication");
    assert.equal(after.campaign.pendingPhases.find((g) => g.id === "g-warm").status, "resolved");
    assert.equal(after.campaign.gaps.length, 0);
    assert.equal((await state.read("items/" + got.item.id)).status, "imported");
    // 仓库实例按请求使用（list 摘要在实例内缓存），与生产中每次 tick 新建实例一致
    await syncBackfill(state, new BlobCaseRepository(store, "owner"), 5);
    assert.equal((await state.read("items/" + backfillId(c.id))).status, "imported");
  }));
test("发现2 反例：另一批次（同名、不同年份）的预热不能借缺口合并；只有同品牌也不能", () => {
  const target = legacy({
    campaign: campaign([event({ date: "2025-05-13" })], {
      pendingPhases: [{ ...warmGap, date: "2025-05-11" }],
    }),
  });
  const n = item({
    body: "喜茶 江边里·芝芝柑普 预告",
    sourceId: "xhs-heytea",
    sourcePublishedAt: "2026-05-11T04:00:00Z",
    targetCaseId: target.id,
  });
  const r = (title, detail) => ({
    decision: "verified",
    reason: "",
    activities: [
      {
        proposal: proposal({
          title,
          quotes: { title, date: "", detail },
          events: [event({ kind: "预热", label: "预告", date: "2026-05-11" })],
        }),
        eventProofs: [{ quote: detail, yearFromPublication: false }],
        targetId: target.id,
        relationReason: "x",
      },
    ],
  });
  assert.ok(
    checkReview(n, r("江边里·芝芝柑普", "江边里·芝芝柑普 预告"), [target]).includes(
      "合并缺少相同活动名称/IP与日期",
    ),
  );
  const other = item({
    body: "喜茶 桂花新品 预告",
    sourceId: "xhs-heytea",
    sourcePublishedAt: "2025-05-11T04:00:00Z",
    targetCaseId: target.id,
  });
  const rr = r("桂花新品", "桂花新品 预告");
  rr.activities[0].proposal.events[0].date = "2025-05-11";
  assert.ok(checkReview(other, rr, [target]).includes("合并缺少相同活动名称/IP与日期"));
});

// ---------- 发现3：回退版本绑定 ----------
test("发现3 管理员确认的版本过期后拒绝执行；重算计划后可执行，历史版本保留", () =>
  setup(async ({ state, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    const a1 = await importItem(
      repo,
      "owner",
      item({ id: "w1", url: "https://example.invalid/1" }),
      proposal(),
      "collector",
      c.id,
      writeLog(state),
    );
    const stale = (await planRevert(state, repo))[0];
    // 之后另一次自动写入（collector，非人工）也会让旧计划失效
    await importItem(
      repo,
      "owner",
      item({ id: "w2", url: "https://example.invalid/2", body: "喜茶芝芝柑普2026年5月20日第二波" }),
      proposal({
        events: [event({ kind: "第二波", date: "2026-05-20", label: "第二波" })],
        quotes: { title: "芝芝柑普", date: "2026年5月20日第二波", detail: "芝芝柑普" },
      }),
      "collector",
      c.id,
      writeLog(state),
    );
    await assert.rejects(() => applyRevert(repo, stale, "admin"), /PLAN_STALE/);
    const fresh = (await planRevert(state, repo, (e) => e.itemId === "w1"))[0];
    assert.equal(fresh.baseVersion, 3);
    const r = await applyRevert(repo, fresh, "admin");
    assert.deepEqual(
      r.campaign.events.map((e) => e.kind),
      ["第二波"],
    );
    assert.ok(
      await repo.store.get(
        repo.root + `cases/${c.id}/versions/${String(a1.version).padStart(10, "0")}.json`,
      ),
    );
  }));

// ---------- 发现4：写入清单 ----------
test("发现4 首次写入其实成功但响应丢失：回读一致视为成功，案卷照常写入；同一意图重放幂等", () =>
  setup(async ({ state, store, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    const put = store.put.bind(store);
    let lost = true;
    store.put = async (key, ...rest) => {
      await put(key, ...rest);
      if (lost && key.startsWith(state.root + "writes/") && key.endsWith("0000000001.json")) {
        lost = false;
        throw Error("PagesBlob: socket hang up");
      }
    };
    const r1 = await importItem(
      repo,
      "owner",
      item({ id: "lost" }),
      proposal(),
      "collector",
      c.id,
      writeLog(state),
    );
    assert.equal(r1.version, 2);
    const entries = await state.list("writes");
    assert.equal(entries.length, 1);
    assert.equal(entries[0].toVersion, 2);
    const r2 = await importItem(
      repo,
      "owner",
      item({ id: "lost" }),
      proposal(),
      "collector",
      c.id,
      writeLog(state),
    );
    assert.equal(r2.version, 2);
  }));
test("发现4 同一 requestId 但内容不同的意图被拒绝（REQUEST_CONFLICT），不写案卷", () =>
  setup(async ({ state, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    const log = writeLog(state);
    const base = {
      requestId: "collect-x",
      caseId: c.id,
      itemId: "i",
      sourceUrl: "u",
      reviewer: "collector",
      created: false,
      fromVersion: 1,
      toVersion: 2,
      addedEventIds: ["a"],
      addedEvidenceIds: [],
      openedPendingIds: [],
      resolvedPendingIds: [],
      at: now,
    };
    await log(base);
    await log({ ...base, at: new Date(Date.now() + 1000).toISOString() }); // 仅时间不同：幂等
    await assert.rejects(() => log({ ...base, addedEventIds: ["b"] }), /REQUEST_CONFLICT/);
  }));

// ---------- 发现5：预告与执行 ----------
const withPlanned = (repo) =>
  repo.save(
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
          text: "预告5月13日上线",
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
test("发现5 只有预告或没有执行措辞的新来源：保持 planned，但两份来源都挂在该阶段", () =>
  setup(async ({ repo }) => {
    const old = await withPlanned(repo);
    const after = await importItem(
      repo,
      "owner",
      item({
        id: "again",
        url: "https://example.invalid/again",
        body: "喜茶芝芝柑普将于2026年5月13日上线，敬请期待",
      }),
      proposal(),
      "collector",
      old.id,
    );
    const ph = after.campaign.events.find((e) => e.id === "planned-phase");
    assert.equal(ph.status, "planned");
    assert.equal(ph.evidenceIds.length, 2);
    const pastOnly = await importItem(
      repo,
      "owner",
      item({ id: "past", url: "https://example.invalid/past", body: "喜茶芝芝柑普2026年5月13日" }),
      proposal(),
      "collector",
      old.id,
    );
    assert.equal(
      pastOnly.campaign.events.find((e) => e.id === "planned-phase").status,
      "planned",
      "日期已过不等于已执行",
    );
  }));
test("发现5 早于阶段日期发布的“现已上线”不能升级；已记载的阶段不会被预告降级", () =>
  setup(async ({ repo }) => {
    const old = await withPlanned(repo);
    const early = await importItem(
      repo,
      "owner",
      item({
        id: "early",
        url: "https://example.invalid/early",
        body: "喜茶芝芝柑普2026年5月13日现已全国上线",
        sourcePublishedAt: "2026-05-10T00:00:00Z",
      }),
      proposal(),
      "collector",
      old.id,
    );
    assert.equal(early.campaign.events.find((e) => e.id === "planned-phase").status, "planned");
    const done = await repo.save(
      legacy({ id: "case-r", campaign: campaign([event({ id: "rec", status: "recorded" })]) }),
      0,
      "seed-r",
    );
    const after = await importItem(
      repo,
      "owner",
      item({
        id: "preview2",
        url: "https://example.invalid/p2",
        body: "喜茶芝芝柑普将于2026年5月13日上线",
      }),
      proposal({ events: [event({ status: "planned" })] }),
      "collector",
      done.id,
    );
    assert.equal(after.campaign.events.find((e) => e.id === "rec").status, "recorded");
  }));
test("发现5 升级进入写入清单，可按计划撤回为 planned 并恢复原证据引用", () =>
  setup(async ({ state, repo }) => {
    const old = await withPlanned(repo);
    const up = await importItem(
      repo,
      "owner",
      item({
        id: "launch",
        url: "https://example.invalid/launch",
        body: "喜茶芝芝柑普2026年5月13日现已全国上线。",
      }),
      proposal(),
      "collector",
      old.id,
      writeLog(state),
    );
    assert.equal(up.campaign.events.find((e) => e.id === "planned-phase").status, "recorded");
    assert.equal(up.start, "2026-05-13");
    const plan = (await planRevert(state, repo))[0];
    assert.equal(plan.restoreEvents.length, 1);
    const back = await applyRevert(repo, plan, "admin");
    const ph = back.campaign.events.find((e) => e.id === "planned-phase");
    assert.equal(ph.status, "planned");
    assert.deepEqual(ph.evidenceIds, ["preview-link"]);
    assert.equal(back.start, "");
    assert.ok(!back.evidence.some((e) => e.url === "https://example.invalid/launch"));
  }));
