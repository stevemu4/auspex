// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_COLLECTION_IMAGE_MODEL = "fixture-vision";
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
// Codex 复核的 6 个反例（2026-10-28），断言已从“缺陷存在”改为期望的正确行为；另加两项生命周期集成测试和写入回退测试。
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

test("反例1 修复：通用的“新品上市”不能把芒果并进葡萄；葡萄自己的来源仍可并入", () => {
  const target = legacy({
    title: "喜茶｜多肉葡萄新品上市",
    campaign: campaign(),
    imported: { year: 2026 },
  });
  const mk = (name) => {
    const n = item({
      title: `喜茶${name}新品上市`,
      body: `喜茶${name}新品上市，2026年5月13日全国上线。`,
      targetCaseId: target.id,
    });
    const p = proposal({
      title: `${name}新品上市`,
      quotes: {
        title: `喜茶${name}新品上市`,
        date: "2026年5月13日全国上线",
        detail: `${name}新品上市`,
      },
    });
    return [
      n,
      {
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
      },
    ];
  };
  const [mango, mr] = mk("芒果");
  assert.ok(checkReview(mango, mr, [target]).includes("合并缺少相同活动名称/IP与日期"));
  const [grape, gr] = mk("多肉葡萄");
  assert.deepEqual(checkReview(grape, gr, [target]), []);
});
test("反例1 修复：IP 名称冲突时不合并", () => {
  const target = legacy({
    title: "喜茶｜芝芝柑普联名",
    ip: { name: "甲IP", kind: "联名" },
    campaign: campaign(),
  });
  const n = item({ body: "喜茶芝芝柑普联名乙IP，2026年5月13日上线。" });
  const p = proposal({
    title: "芝芝柑普联名",
    ip: "乙IP",
    quotes: {
      title: "喜茶芝芝柑普联名乙IP",
      date: "2026年5月13日上线",
      detail: "芝芝柑普联名乙IP",
    },
  });
  assert.ok(
    checkReview(
      n,
      {
        decision: "verified",
        reason: "",
        activities: [
          {
            proposal: p,
            eventProofs: [{ quote: p.quotes.date, yearFromPublication: false }],
            targetId: target.id,
            relationReason: "x",
          },
        ],
      },
      [target],
    ).length,
  );
});
test("反例2 修复：部分阶段归入后，剩余待核阶段仍保留补证任务；该阶段补上后才关闭", () =>
  setup(async ({ state, repo }) => {
    const old = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    await syncBackfill(state, repo, 5);
    const mid = await repo.save(
      {
        ...old,
        campaign: campaign([event()], ["待核阶段 · 预热 2026-05-11：发布方未确认为品牌官方账号"]),
      },
      old.version,
      "partial",
    );
    await syncBackfill(state, repo, 5);
    let task = await state.read("items/" + backfillId(old.id));
    assert.equal(task.status, "review");
    assert.ok(
      task.gaps.some((g) => g.startsWith("待核阶段 · 预热 2026-05-11")),
      task.gaps.join("|"),
    );
    // 官方来源补上 5/11 预热 → 结构化缺口关闭、文字缺口消失 → 任务关闭
    const p = proposal({
      quotes: { title: "示例", date: "", detail: "示例" },
      events: [event({ kind: "预热", label: "官方预告", date: "2026-05-11" })],
    });
    const after = await importItem(
      repo,
      "owner",
      item({ id: "warm", body: "喜茶示例 5/13 上线预告" }),
      p,
      "collector",
      mid.id,
    );
    assert.equal(after.campaign.gaps.length, 0);
    assert.equal(after.campaign.pendingPhases[0].status, "resolved");
    await syncBackfill(state, repo, 5);
    task = await state.read("items/" + backfillId(old.id));
    assert.equal(task.status, "imported");
    // 之后若又出现新缺口，任务会重新打开
    const reopenedCase = await repo.save(
      {
        ...after,
        campaign: {
          ...after.campaign,
          pendingPhases: [
            ...after.campaign.pendingPhases,
            {
              id: "x1",
              kind: "权益",
              date: "2026-05-13",
              label: "买一送一",
              reason: "仅渠道来源",
              openedAt: now,
              status: "open",
            },
          ],
        },
      },
      after.version,
      "reopen",
    );
    await syncBackfill(state, repo, 5);
    task = await state.read("items/" + backfillId(reopenedCase.id));
    assert.equal(task.status, "review");
    assert.ok(task.gaps.some((g) => g.includes("权益 2026-05-13")));
  }));
test("反例3 修复：同URL新内容保存为新证据快照，新阶段引用新快照，旧证据保留", () =>
  setup(async ({ repo }) => {
    const url = "https://example.invalid/post",
      old = await repo.save(
        legacy({
          evidence: [
            {
              id: "old-link",
              caseId: "case-a",
              kind: "link",
              url,
              text: "旧正文只描述四月活动。",
              verbatim: [],
              source: "旧来源",
              observedAt: "2026-04-01",
              uploadedAt: now,
              uploadedBy: "seed",
              sha256: "old-hash",
            },
          ],
          campaign: campaign(),
        }),
        0,
        "seed",
      );
    const updated = await importItem(
      repo,
      "owner",
      { ...item({ url }), id: "item-new" },
      proposal(),
      "collector",
      old.id,
    );
    const ref = updated.campaign.events[0].evidenceIds[0];
    assert.notEqual(ref, "old-link");
    assert.ok(updated.evidence.find((e) => e.id === ref).text.includes("5月13日"));
    assert.equal(updated.evidence.find((e) => e.id === "old-link").text, "旧正文只描述四月活动。");
    // 同一快照重放：幂等
    const again = await importItem(
      repo,
      "owner",
      { ...item({ url }), id: "item-new" },
      proposal(),
      "collector",
      old.id,
    );
    assert.equal(again.version, updated.version);
  }));
test("反例4 修复：分析额度用尽时，已核对的 applying 计划照常写入，不调用模型", () =>
  setup(async ({ state, store, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign() }), 0, "seed");
    const r = await enable(state);
    await state.save("runs/" + r.id, { ...r, analyses: r.settings.maxAnalyses }, r.version);
    const got = await state.receive(item());
    await state.save(
      "items/" + got.item.id,
      {
        ...got.item,
        status: "review",
        verification: {
          state: "applying",
          attempts: 1,
          result: {
            decision: "verified",
            reason: "ok",
            activities: [
              {
                proposal: proposal(),
                eventProofs: [{ quote: "", yearFromPublication: false }],
                targetId: c.id,
                relationReason: "same",
              },
            ],
          },
        },
      },
      got.item.version,
    );
    assert.equal(
      (
        await tick(store, "owner", {
          review: async () => {
            throw Error("MUST_NOT_CALL");
          },
          json: async () => ({}),
        })
      ).step,
      "apply",
    );
    assert.equal((await state.read("items/" + got.item.id)).verification.state, "passed");
    assert.equal((await repo.get(c.id)).version, 2);
    const run = await state.read("runs/" + r.id);
    assert.equal(run.analyses, run.settings.maxAnalyses);
    assert.equal(run.applies, 1);
  }));
test("反例5 修复：图片重试等待期间普通 tick 返回 waiting，不提前结束；到期后真正重试", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-29T04:00:00Z") });
  return setup(async ({ state, store, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign([event()]) }), 0, "seed");
    await enable(state);
    const got = await state.receive(item({ images: ["https://example.invalid/a.jpg"] }));
    const pending = await state.save(
      "items/" + got.item.id,
      {
        ...got.item,
        status: "imported",
        caseId: c.id,
        imageState: "pending",
        imageCursor: 0,
        imageAttempts: 1,
        imageNextAt: new Date(Date.now() + 1800000).toISOString(),
      },
      got.item.version,
    );
    for (let i = 0; i < 3; i++)
      assert.equal((await tick(store, "owner", { json: async () => ({}) })).state, "waiting");
    assert.equal((await state.list("runs"))[0].status, "running");
    const cur = await state.read("items/" + pending.id);
    await state.save(
      "items/" + pending.id,
      { ...cur, imageNextAt: new Date(Date.now() - 1000).toISOString() },
      cur.version,
    );
    assert.equal((await tick(store, "owner", { json: async () => ({}) })).step, "image");
    const it = await state.read("items/" + pending.id);
    assert.equal(it.imageCursor, 0);
    assert.equal(it.imageAttempts, 2); // 第2次仍是临时失败，再等一次
  });
});
test("图片重试跨北京时间午夜时结束当日任务，保留材料供下一日继续", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-29T15:45:00Z") });
  return setup(async ({ state, store, repo }) => {
    const c = await repo.save(legacy({ campaign: campaign([event()]) }), 0, "seed");
    await enable(state);
    const got = await state.receive(item({ images: ["https://example.invalid/a.jpg"] }));
    await state.save(
      "items/" + got.item.id,
      {
        ...got.item,
        status: "imported",
        caseId: c.id,
        imageState: "pending",
        imageCursor: 0,
        imageAttempts: 1,
        imageNextAt: new Date(Date.now() + 1800000).toISOString(),
      },
      got.item.version,
    );
    assert.equal((await tick(store, "owner", { json: async () => ({}) })).state, "done");
    t.mock.timers.setTime(Date.parse("2026-10-29T16:16:00Z"));
    await enable(state);
    assert.equal((await tick(store, "owner", { json: async () => ({}) })).step, "image");
    assert.equal((await state.read("items/" + got.item.id)).imageAttempts, 2);
  });
});
test("反例6 修复：429 冷却到期后先重试失败的来源，再继续下一个品牌；重试计入检索额度", () =>
  setup(async ({ state, store }) => {
    const r = await enable(state);
    await state.save(
      "runs/" + r.id,
      { ...r, brandIds: ["search-heytea", "search-linlee"] },
      r.version,
    );
    const calls = [];
    const api = {
      search: async (brand) => {
        calls.push(brand);
        if (calls.length === 1) throw Error("DS_HTTP_429");
        return [];
      },
      json: async () => ({}),
    };
    await tick(store, "owner", api);
    assert.equal((await tick(store, "owner", api)).state, "cooldown");
    const current = await state.read("runs/" + r.id);
    await state.save(
      "runs/" + r.id,
      {
        ...current,
        cooldownUntil: new Date(Date.now() - 1000).toISOString(),
        sourceRetries: current.sourceRetries.map((x) => ({
          ...x,
          nextAt: new Date(Date.now() - 1000).toISOString(),
        })),
      },
      current.version,
    );
    await tick(store, "owner", api);
    await tick(store, "owner", api);
    assert.deepEqual(calls, ["heytea", "heytea", "linlee"]);
    assert.equal((await state.read("source-status/search-heytea")).state, "ok");
    const run = await state.read("runs/" + r.id);
    assert.equal(run.searches, 3);
    assert.equal(run.searchRetries, 1);
    assert.deepEqual(run.sourceRetries, []);
  }));
test("来源重试有上限：连续临时失败最多重试2次，之后保持 error", () =>
  setup(async ({ state, store }) => {
    const r = await enable(state);
    await state.save("runs/" + r.id, { ...r, brandIds: ["search-heytea"] }, r.version);
    let n = 0;
    const api = {
      search: async () => {
        n++;
        throw Error("UPSTREAM_TIMEOUT");
      },
      json: async () => ({}),
    };
    for (let i = 0; i < 6; i++) {
      await tick(store, "owner", api);
      const cur = await state.read("runs/" + r.id);
      if (cur.sourceRetries?.length)
        await state.save(
          "runs/" + r.id,
          {
            ...cur,
            sourceRetries: cur.sourceRetries.map((x) => ({
              ...x,
              nextAt: new Date(Date.now() - 1000).toISOString(),
            })),
          },
          cur.version,
        );
    }
    assert.equal(n, 3);
    assert.equal((await state.read("source-status/search-heytea")).state, "error");
    assert.notEqual((await state.read("runs/" + r.id)).status, "running");
  }));
test("自动写入有清单；回退计划只撤回 collector 写入的部分，人工改过的案卷跳过", () =>
  setup(async ({ state, repo }) => {
    const a = await repo.save(legacy({ id: "case-a", campaign: campaign() }), 0, "seed-a"),
      b = await repo.save(legacy({ id: "case-b", campaign: campaign() }), 0, "seed-b");
    const log = writeLog(state);
    await importItem(
      repo,
      "owner",
      item({ id: "w1", url: "https://example.invalid/1" }),
      proposal(),
      "collector",
      a.id,
      log,
    );
    const bb = await importItem(
      repo,
      "owner",
      item({ id: "w2", url: "https://example.invalid/2" }),
      proposal(),
      "collector",
      b.id,
      log,
    );
    await repo.save(
      { ...bb, updatedBy: "editor-1", title: "喜茶｜人工改名" },
      bb.version,
      "human-edit",
    );
    const plan = await planRevert(state, repo);
    const pa = plan.find((x) => x.caseId === "case-a"),
      pb = plan.find((x) => x.caseId === "case-b");
    assert.equal(pa.action, "remove");
    assert.equal(pa.removeEventIds.length, 1);
    assert.equal(pb.action, "skip");
    assert.match(pb.reason, /人工修改/);
    const reverted = await applyRevert(repo, pa, "admin-1");
    assert.equal(reverted.campaign.events.length, 0);
    assert.equal(reverted.evidence.length, 0);
    assert.equal(reverted.version, 3);
    assert.ok(
      await repo.store.get(repo.root + "cases/case-a/versions/0000000002.json"),
      "历史版本保留",
    );
  }));
test("合并身份只看该活动自己的原文摘录：芒果文章里顺带提到旧的多肉葡萄，也不能并入葡萄案卷", () => {
  const target = legacy({
    title: "喜茶｜多肉葡萄新品上市",
    campaign: campaign(),
    imported: { year: 2026 },
  });
  const n = item({ body: "喜茶芒果新品上市，2026年5月13日全国上线。去年的多肉葡萄也很受欢迎。" });
  const p = proposal({
    title: "芒果新品上市",
    quotes: { title: "喜茶芒果新品上市", date: "2026年5月13日全国上线", detail: "芒果新品上市" },
  });
  assert.ok(
    checkReview(
      n,
      {
        decision: "verified",
        reason: "",
        activities: [
          {
            proposal: p,
            eventProofs: [{ quote: p.quotes.date, yearFromPublication: false }],
            targetId: target.id,
            relationReason: "同品牌新品",
          },
        ],
      },
      [target],
    ).includes("合并缺少相同活动名称/IP与日期"),
  );
});
