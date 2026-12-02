// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
// v4：针对 Codex v3 复核两项发现的补充验收（期望正确行为）。本地合成数据；措辞判断是保守闸门，不是完备的语义核验。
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
import { executionProof, contradicts } from "../lib/collection/semantics.ts";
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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-v4-"));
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

// ---------- 发现1：执行措辞 ----------
const NOT_EXECUTED = [
  "喜茶芝芝柑普原定2026年5月13日全国上线的活动现已取消，产品尚未正式上线。",
  "原定5月13日上线，现延期至5月20日",
  "因故推迟上线，具体时间另行通知",
  "产品暂未开售",
  "门店还未上新",
  "若反响良好，将于5月13日正式上线",
  "现已开启预约，5月13日上线",
  "活动已暂停",
  "5月13日上线",
  "敬请期待，5月13日正式开售",
  "5月13日正式开售",
];
const EXECUTED = [
  "喜茶芝芝柑普2026年5月13日现已全国上线。",
  "已于5月13日正式开售",
  "今日起全国门店上新",
  "2026年5月13日正式开售，门店已上新。",
];
test("发现1 对抗样例：取消/延期/尚未/条件/预约/仅日期都不算执行；明确完成的动作算", () => {
  for (const t of NOT_EXECUTED) assert.equal(executionProof(t), false, t);
  for (const t of EXECUTED) assert.equal(executionProof(t), true, t);
  assert.equal(contradicts("原定5月13日上线，现延期至5月20日"), true);
  assert.equal(contradicts("现已全国上线"), false);
});
test("发现1 模型只截取“2026年5月13日全国上线”时，程序按整句检查，发现取消即转为冲突证据", () => {
  const body = "喜茶芝芝柑普原定2026年5月13日全国上线的活动现已取消。";
  const n = item({ body, sourcePublishedAt: "2026-05-14T04:00:00Z" });
  const r = {
    decision: "verified",
    reason: "",
    activities: [
      {
        proposal: proposal({
          quotes: { title: "喜茶芝芝柑普", date: "2026年5月13日全国上线", detail: "芝芝柑普" },
        }),
        eventProofs: [{ quote: "2026年5月13日全国上线", yearFromPublication: false }],
        relationReason: "x",
      },
    ],
  };
  const errors = checkReview(n, r, []);
  assert.ok(
    errors.some((e) => e.startsWith("反向证据")),
    errors.join("|"),
  );
});
test("发现1 全流程：取消来源经复核进入可见的冲突状态，不写案卷，来源保留在线索中", () =>
  setup(async ({ state, store, repo }) => {
    const c = await repo.save(
      legacy({ campaign: campaign([event({ id: "planned", status: "planned" })]) }),
      0,
      "seed",
    );
    await enable(state);
    const quote = "喜茶芝芝柑普原定2026年5月13日全国上线的活动现已取消，产品尚未正式上线。";
    const got = await state.receive(
      item({
        url: "https://example.invalid/cancel",
        body: quote,
        sourcePublishedAt: "2026-05-14T04:00:00Z",
        targetCaseId: c.id,
      }),
    );
    await state.save(
      "items/" + got.item.id,
      { ...got.item, status: "review", verification: { state: "queued", attempts: 0 } },
      got.item.version,
    );
    await tick(store, "owner", {
      json: async () => ({}),
      review: async () => ({
        decision: "verified",
        reason: "模拟误判",
        activities: [
          {
            proposal: proposal({
              quotes: { title: "喜茶芝芝柑普", date: quote, detail: "芝芝柑普" },
            }),
            eventProofs: [{ quote, yearFromPublication: false }],
            targetId: c.id,
            relationReason: "同一芝芝柑普活动",
          },
        ],
      }),
    });
    const it = await state.read("items/" + got.item.id);
    assert.equal(it.verification.state, "conflict");
    assert.match(it.reason, /反向证据/);
    assert.equal(it.body, quote);
    assert.equal((await repo.get(c.id)).version, 1);
  }));
test("发现1 直接导入路径：取消来源挂到阶段上并标注待核，但不改状态", () =>
  setup(async ({ repo }) => {
    const c = await repo.save(
      legacy({ campaign: campaign([event({ id: "planned", status: "planned" })]) }),
      0,
      "seed",
    );
    const after = await importItem(
      repo,
      "owner",
      item({
        id: "cx",
        url: "https://example.invalid/cx",
        body: "喜茶芝芝柑普原定2026年5月13日上线，现延期至5月20日。",
      }),
      proposal(),
      "collector",
      c.id,
    );
    const ph = after.campaign.events.find((e) => e.id === "planned");
    assert.equal(ph.status, "planned");
    assert.equal(ph.evidenceIds.length, 1);
    assert.match(ph.note, /取消\/延期\/未执行/);
  }));

// ---------- 发现2：撤回依赖 ----------
const A = () =>
  item({
    id: "source-a",
    url: "https://example.invalid/a",
    body: "喜茶芝芝柑普2026年5月13日现已全国上线。",
  });
test("发现2 B 独立确认已执行：撤回 A 只去掉 A 的引用，阶段保持 recorded，首日保留", () =>
  setup(async ({ state, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    await importItem(repo, "owner", A(), proposal(), "collector", c.id, writeLog(state));
    await importItem(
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
    const plan = (await planRevert(state, repo, (e) => e.itemId === "source-a"))[0];
    assert.equal(plan.action, "remove");
    assert.deepEqual(plan.removeEventIds, []);
    const after = await applyRevert(repo, plan, "admin");
    const ph = after.campaign.events[0];
    assert.equal(ph.status, "recorded");
    assert.equal(ph.evidenceIds.length, 1);
    assert.ok(after.evidence.find((e) => e.id === ph.evidenceIds[0]).url.endsWith("/b"));
    assert.ok(!after.evidence.some((e) => e.url?.endsWith("/a")));
    assert.equal(after.start, "2026-05-13");
  }));
test("发现2 B 只是预告：撤回 A 后阶段降为 planned，A 回填的首日清除", () =>
  setup(async ({ state, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    const a = await importItem(repo, "owner", A(), proposal(), "collector", c.id, writeLog(state));
    assert.equal(a.start, "2026-05-13");
    await importItem(
      repo,
      "owner",
      item({
        id: "source-b",
        url: "https://example.invalid/b",
        body: "喜茶芝芝柑普将于2026年5月13日上线，敬请期待",
      }),
      proposal({ events: [event({ status: "planned" })] }),
      "collector",
      c.id,
      writeLog(state),
    );
    const plan = (await planRevert(state, repo, (e) => e.itemId === "source-a"))[0];
    const after = await applyRevert(repo, plan, "admin");
    assert.equal(after.campaign.events[0].status, "planned");
    assert.equal(after.start, "");
  }));
test("发现2 阶段之后被无法从清单解释的引用支持时，整项跳过并说明原因", () =>
  setup(async ({ state, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    const a = await importItem(repo, "owner", A(), proposal(), "collector", c.id, writeLog(state));
    await repo.save(
      {
        ...a,
        evidence: [
          ...a.evidence,
          {
            id: "stray",
            caseId: c.id,
            kind: "link",
            url: "https://example.invalid/s",
            text: "x",
            verbatim: [],
            source: "x",
            observedAt: "2026-05-14",
            uploadedAt: now,
            uploadedBy: "collector",
            sha256: "s",
          },
        ],
        campaign: {
          ...a.campaign,
          events: a.campaign.events.map((e) => ({
            ...e,
            evidenceIds: [...e.evidenceIds, "stray"],
          })),
        },
      },
      a.version,
      "unjournaled",
    );
    const plan = (await planRevert(state, repo, (e) => e.itemId === "source-a"))[0];
    assert.equal(plan.action, "skip");
    assert.match(plan.reason, /无法从写入清单解释/);
  }));
test("发现2 B 之后又被撤回：再撤回 A 时阶段整体移除（没有剩余支持）", () =>
  setup(async ({ state, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    await importItem(repo, "owner", A(), proposal(), "collector", c.id, writeLog(state));
    await importItem(
      repo,
      "owner",
      item({
        id: "source-b",
        url: "https://example.invalid/b",
        body: "喜茶芝芝柑普2026年5月13日正式开售。",
      }),
      proposal(),
      "collector",
      c.id,
      writeLog(state),
    );
    await applyRevert(
      repo,
      (await planRevert(state, repo, (e) => e.itemId === "source-b"))[0],
      "collector",
    );
    const after = await applyRevert(
      repo,
      (await planRevert(state, repo, (e) => e.itemId === "source-a"))[0],
      "collector",
    );
    assert.equal(after.campaign.events.length, 0);
    assert.equal(after.evidence.length, 0);
  }));
