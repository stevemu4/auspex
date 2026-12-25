// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_COLLECTION_IMAGE_MODEL = "fixture-vision";
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
// 验收：针对补丁后的代码。隔离 FileObjectStore + 手写的“DS 输出”，验证的是确定性流程（建任务、闸门、写回、幂等），
// 不验证 DS 的真实判断能力，也不代表真实平台采集成功。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CollectionStore } from "../lib/collection/state.ts";
import { defaultSettings, mentionsBrand, dayKey } from "../lib/collection/config.ts";
import { assess } from "../lib/collection/analysis.ts";
import { checkReview } from "../lib/collection/review.ts";
import { tick, startRun } from "../lib/collection/engine.ts";
import { importItem } from "../lib/collection/import.ts";
import { backfillId } from "../lib/collection/backfill.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";

const now = new Date().toISOString();
async function setup(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-accept-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner"),
      repo = new BlobCaseRepository(store, "owner");
    for (const [id, name, aliases] of [
      ["heytea", "喜茶", ["HEYTEA"]],
      ["linlee", "林里", ["LINLEE"]],
      ["yeye", "爷爷不泡茶", []],
    ])
      await repo.putBrand({ id, name, aliases, category: "果茶", createdAt: now, updatedAt: now });
    await fn({ store, state, repo });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
const camp = (events) => ({
  version: 1,
  category: "类型待核",
  tags: [],
  context: "",
  dateNote: "",
  reviewedAt: "2026-10-01",
  coverageThrough: "2026-10-01",
  events: events.map((e, i) => ({ id: "seed-" + i, evidenceIds: [], note: "", ...e })),
  gaps: [],
});
const legacy = (o) => ({
  category: "果茶",
  type: "新品",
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
const proposal = (o) => ({
  brand: "heytea",
  title: "",
  category: "campaigns",
  theme: "",
  product: "",
  mechanic: "",
  packaging: "",
  merch: "",
  scope: "",
  ip: "",
  quotes: { title: "", date: "", detail: "" },
  events: [],
  reason: "",
  calendar: true,
  ...o,
});

// 三条“修复前”样例（evidence/three-date-regressions.json 的 before）
async function seedThree(repo) {
  await repo.save(
    legacy({
      id: "table-linlee",
      brandId: "linlee",
      brandName: "林里",
      title: "林里｜蔡徐坤全球品牌代言官宣",
      start: "2026-05-18",
      dateBasis: "表格记载",
      campaign: camp([
        { label: "代言官宣传播见报道", kind: "报道", date: "2026-05-18", status: "recorded" },
      ]),
    }),
    0,
    "seed-a",
  );
  await repo.save(
    legacy({
      id: "table-ganpu",
      brandId: "heytea",
      brandName: "喜茶",
      title: "芝芝柑普新品/回归传播",
      campaign: camp([
        { label: "原表活动线索", kind: "传播", status: "unverified" },
        { label: "补充来源发布", kind: "报道", date: "2026-01-23", status: "recorded" },
      ]),
    }),
    0,
    "seed-b",
  );
  await repo.save(
    legacy({
      id: "table-lanxiang",
      brandId: "yeye",
      brandName: "爷爷不泡茶",
      title: "舒淇同款兰香青柠｜白月光回归",
      campaign: camp([
        { label: "原表返场线索", kind: "传播", status: "unverified" },
        { label: "补充来源发布", kind: "报道", date: "2026-07-02", status: "recorded" },
      ]),
    }),
    0,
    "seed-c",
  );
}
// 公开来源（evidence/sources.json）。抖音与新浪展示页未被登记为品牌官方账号。
const web = {
  "table-linlee": {
    url: "https://weibo.com/7608120899/QFTxf3xiN",
    title: "LINLEE林里·手打柠檬茶",
    body: "官宣！林里全球品牌代言人 @蔡徐坤 专注本心，探索真我。",
    pub: "2026-05-18T01:00:00.000Z",
  },
  "table-ganpu": {
    url: "https://jingxuan.douyin.com/m/video/7637785902278709617",
    title: "喜茶 江边里·芝芝柑普",
    body: "喜茶 江边里·芝芝柑普 5/13 限时全国上线",
    pub: "2026-05-11T04:00:00.000Z",
  },
  "table-lanxiang": {
    url: "https://www.sina.cn/news/detail/5298900479251951.html",
    title: "爷爷不泡茶 白月光兰香青柠回归",
    body: "爷爷不泡茶 白月光兰香青柠回归，现已全国清爽上新，转发抽3位品鉴。",
    pub: "2026-05-15T10:09:00.000Z",
  },
};
// 手写的“DS 复核输出”，刻意包含会被程序拦下的阶段
const dsReview = {
  "table-linlee": () => ({
    proposal: proposal({
      brand: "linlee",
      title: "林里全球品牌代言人",
      quotes: {
        title: "官宣！林里全球品牌代言人",
        date: "",
        detail: "官宣！林里全球品牌代言人 @蔡徐坤",
      },
      events: [
        {
          label: "蔡徐坤全球品牌代言人官宣",
          kind: "官宣",
          date: "2026-05-18",
          status: "recorded",
          note: "官方原帖发布时间",
        },
      ],
    }),
    eventProofs: [{ quote: "官宣！林里全球品牌代言人", yearFromPublication: false }],
  }),
  "table-ganpu": () => ({
    proposal: proposal({
      title: "江边里·芝芝柑普",
      quotes: {
        title: "江边里·芝芝柑普",
        date: "5/13 限时全国上线",
        detail: "江边里·芝芝柑普 5/13 限时全国上线",
      },
      events: [
        { label: "官方预告", kind: "预热", date: "2026-05-11", status: "recorded", note: "" },
        { label: "全国限时上线", kind: "上新", date: "2026-05-13", status: "recorded", note: "" },
      ],
    }),
    eventProofs: [
      { quote: "江边里·芝芝柑普 5/13 限时全国上线", yearFromPublication: false },
      { quote: "5/13 限时全国上线", yearFromPublication: true },
    ],
  }),
  "table-lanxiang": () => ({
    proposal: proposal({
      brand: "yeye",
      title: "白月光兰香青柠回归",
      quotes: { title: "白月光兰香青柠回归", date: "", detail: "现已全国清爽上新" },
      events: [
        { label: "官微宣布回归", kind: "传播", date: "2026-05-15", status: "recorded", note: "" },
      ],
    }),
    eventProofs: [{ quote: "现已全国清爽上新", yearFromPublication: false }],
  }),
};
function provider(calls) {
  const byUrl = Object.fromEntries(Object.entries(web).map(([k, v]) => [v.url, k]));
  return {
    search: async () => [],
    alternatives: async (item) => {
      calls.search++;
      const w = web[item.targetCaseId];
      return w
        ? [
            {
              url: w.url,
              title: w.title,
              body: w.body,
              images: [],
              publishedAt: null,
              fullText: false,
            },
          ]
        : [];
    },
    document: async (item) => ({
      body: item.body,
      images: [],
      sourcePublishedAt: web[byUrl[item.url]]?.pub,
    }),
    analyze: async (item) => {
      calls.analyze++;
      return proposal({
        brand: item.brand,
        title: item.title.slice(-8),
        events: [{ label: "x", kind: "上新", status: "unverified", note: "" }],
      });
    },
    review: async (item, cases) => {
      calls.review++;
      const k = byUrl[item.url];
      return {
        decision: "verified",
        reason: "模拟复核",
        activities: [
          { ...dsReview[k](), targetId: cases[0]?.id, relationReason: "同一产品/人物与文案" },
        ],
      };
    },
    json: async () => ({}),
  };
}
async function runDay(state, store, mock, id) {
  if (id) {
    const r = (await state.list("runs"))[0];
    await state.save("runs/" + id, {
      ...r,
      id,
      startedAt: new Date().toISOString(),
      finishedAt: undefined,
      status: "queued",
      cursor: 0,
      searches: 0,
      analyses: 0,
      images: 0,
      failures: 0,
      repairSearches: 0,
      backfillAt: undefined,
      applies: 0,
      fetchFailures: 0,
      cooldownUntil: undefined,
      version: 0,
    });
  }
  for (let i = 0; i < 40; i++) {
    const r = await tick(store, "owner", mock);
    if (["idle", "done", "partial", "paused"].includes(r.state)) break;
  }
}

test("验收：三条历史日期待核样例自动建补证任务、写回原案卷、不新建案例；查不到的缺口仍可见；重跑幂等", () =>
  setup(async ({ store, state, repo }) => {
    await seedThree(repo);
    await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0 });
    const r = await startRun(state, true);
    await state.save("runs/" + r.id, { ...r, brandIds: [] }, r.version);
    const calls = { search: 0, analyze: 0, review: 0 },
      mock = provider(calls);
    await runDay(state, store, mock); // 第1天：每天最多2次补证检索
    await runDay(state, store, mock, "day-2"); // 第2天：第3条
    assert.equal(calls.search, 3);
    assert.equal((await repo.list()).length, 3, "不得新建平行案例");
    // 样例1：官方微博（已登记）发帖时间锚定官宣日
    const a = await repo.get("table-linlee");
    const gx = a.campaign.events.find((e) => e.kind === "官宣");
    assert.equal(gx?.date, "2026-05-18");
    assert.equal(gx.status, "recorded");
    assert.equal(gx.basis, "publication");
    assert.ok(
      a.campaign.events.some((e) => e.kind === "报道"),
      "原报道阶段保留",
    );
    assert.equal(a.start, "2026-05-18");
    assert.equal(a.title, "林里｜蔡徐坤全球品牌代言官宣");
    // 样例2：5/13 由正文+页面发布年得出，发帖后日期只能是预告；5/11 预热因发布方未登记为官方而只作为待核缺口
    const b = await repo.get("table-ganpu");
    const sx = b.campaign.events.find((e) => e.kind === "上新" && e.date);
    assert.equal(sx?.date, "2026-05-13");
    assert.equal(sx.status, "planned");
    assert.equal(sx.basis, "year-from-publication");
    assert.ok(!b.campaign.events.some((e) => e.kind === "预热"));
    assert.ok(
      b.campaign.gaps.some(
        (g) => g.includes("预热 2026-05-11") && g.includes("发布方未确认为品牌官方账号"),
      ),
      b.campaign.gaps.join("|"),
    );
    assert.equal(b.start, "", "仅预告不回填活动首日");
    assert.equal(b.title, "芝芝柑普新品/回归传播");
    // 样例3：新浪展示页只有发布时间 → 不写案卷，缺口在补证线索上可见
    const c = await repo.get("table-lanxiang");
    assert.equal(c.version, 1);
    const child = (await state.list("items")).find((i) => i.url === web["table-lanxiang"].url);
    assert.equal(child.status, "review");
    assert.equal(child.verification.state, "waiting");
    assert.match(child.reason, /仅有发布时间，发布方未确认为品牌官方账号/);
    // 补证任务状态：已补齐的关闭，未补齐的保留缺口
    const before = Object.fromEntries(
      (
        await Promise.all(
          ["table-linlee", "table-ganpu", "table-lanxiang"].map((id) => repo.get(id)),
        )
      ).map((x) => [x.id, x.version]),
    );
    await runDay(state, store, mock, "day-3");
    const tasks = Object.fromEntries(
      await Promise.all(
        ["table-linlee", "table-ganpu", "table-lanxiang"].map(async (id) => [
          id,
          await state.read("items/" + backfillId(id)),
        ]),
      ),
    );
    assert.equal(tasks["table-linlee"].status, "imported");
    // 喜茶：5/13 已写回，但 5/11 预热仍是结构化待核阶段 → 补证任务保持打开（Codex 复核反例2：不能因部分补齐就关闭）
    assert.equal(tasks["table-ganpu"].status, "review");
    assert.ok(
      tasks["table-ganpu"].gaps.some((g) => g.startsWith("待核阶段 · 预热 2026-05-11")),
      tasks["table-ganpu"].gaps.join("|"),
    );
    assert.equal(
      (await repo.get("table-ganpu")).campaign.pendingPhases.find((g) => g.kind === "预热").status,
      "open",
    );
    assert.equal(tasks["table-lanxiang"].status, "review");
    assert.match(tasks["table-lanxiang"].reason, /缺少有来源的活动日期/);
    // 幂等：再跑一天不改动案卷、不重复检索
    const after = Object.fromEntries(
      (await Promise.all(Object.keys(before).map((id) => repo.get(id)))).map((x) => [
        x.id,
        x.version,
      ]),
    );
    assert.deepEqual(after, before);
    assert.equal(calls.search, 3);
  }));
test("验收：同名跨年——历史案卷登记为2025年时，2026年的来源不能合并进去", () => {
  const target = legacy({
    id: "t25",
    brandId: "heytea",
    brandName: "喜茶",
    title: "喜茶｜芝芝柑普回归",
    imported: { year: 2025, month: 5 },
    campaign: camp([{ label: "原表线索", kind: "传播", status: "unverified" }]),
  });
  const n = {
    brand: "heytea",
    url: "https://example.com/a",
    title: "喜茶 芝芝柑普",
    body: "喜茶芝芝柑普2026年5月13日全国上线",
    fullText: true,
    sourceId: "search-heytea",
    targetCaseId: "t25",
  };
  const p = proposal({
    title: "芝芝柑普",
    quotes: { title: "喜茶芝芝柑普", date: "2026年5月13日全国上线", detail: "芝芝柑普" },
    events: [{ label: "上线", kind: "上新", date: "2026-05-13", status: "recorded", note: "" }],
  });
  assert.deepEqual(
    checkReview(
      n,
      {
        decision: "verified",
        reason: "",
        activities: [
          {
            proposal: p,
            eventProofs: [{ quote: "2026年5月13日全国上线", yearFromPublication: false }],
            targetId: "t25",
            relationReason: "同名",
          },
        ],
      },
      [target],
    ),
    ["年份与历史案卷不一致"],
  );
});
test("验收：没有 targetId 时，名称高度相同的无日期旧案卷触发“疑似重复”，不再静默新建平行案例", () => {
  const target = legacy({
    id: "old",
    brandName: "喜茶",
    title: "芝芝柑普新品/回归传播",
    campaign: camp([{ label: "线索", kind: "传播", status: "unverified" }]),
  });
  const n = {
    brand: "heytea",
    url: "https://example.com/b",
    title: "喜茶 江边里·芝芝柑普",
    body: "喜茶 江边里·芝芝柑普 2026年5月13日全国上线",
    fullText: true,
    sourceId: "search-heytea",
  };
  const p = proposal({
    title: "江边里·芝芝柑普",
    quotes: { title: "江边里·芝芝柑普", date: "2026年5月13日全国上线", detail: "江边里·芝芝柑普" },
    events: [{ label: "上线", kind: "上新", date: "2026-05-13", status: "recorded", note: "" }],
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
            eventProofs: [{ quote: "2026年5月13日全国上线", yearFromPublication: false }],
            relationReason: "",
          },
        ],
      },
      [target],
    ).includes("疑似重复活动，等待进一步比对"),
  );
});

async function enable(state, o = {}) {
  await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0, ...o });
  return startRun(state, true);
}
const qItem = (o = {}) => ({
  url: "https://example.com/a",
  title: "喜茶新品",
  body: "喜茶新品",
  images: [],
  brand: "heytea",
  sourceId: "search-heytea",
  sourceName: "测试",
  publishedAt: now,
  capturedAt: now,
  fullText: false,
  ...o,
});
test("验收：429 只冷却15分钟，到期自动续跑同一天的任务，额度不重置", () =>
  setup(async ({ store, state }) => {
    const r = await enable(state);
    await state.save(
      "runs/" + r.id,
      { ...r, brandIds: ["search-heytea", "search-linlee"] },
      r.version,
    );
    let fail = true;
    const mock = {
      search: async () => {
        if (fail) throw Error("DS_HTTP_429");
        return [];
      },
      document: async () => ({}),
      analyze: async () => ({}),
      json: async () => ({}),
    };
    await tick(store, "owner", mock);
    assert.equal((await tick(store, "owner", mock)).state, "cooldown");
    let run = (await state.list("runs"))[0];
    assert.equal(run.status, "running");
    assert.equal(run.searches, 1);
    await state.save(
      "runs/" + run.id,
      { ...run, cooldownUntil: new Date(Date.now() - 1000).toISOString() },
      run.version,
    );
    fail = false;
    assert.equal((await tick(store, "owner", mock)).step, "source");
    run = (await state.list("runs"))[0];
    // 冷却后先重试失败的那个来源（游标不动），再继续下一个品牌
    assert.equal(run.searches, 2);
    assert.equal(run.searchRetries, 1);
    assert.equal(run.cursor, 1);
    assert.equal((await state.read("source-status/search-heytea")).state, "ok");
  }));
test("验收：401/402/403 仍然暂停等人工处理", () =>
  setup(async ({ store, state }) => {
    const r = await enable(state);
    await state.save("runs/" + r.id, { ...r, brandIds: ["search-heytea"] }, r.version);
    await tick(store, "owner", {
      search: async () => {
        throw Error("DS_HTTP_402");
      },
      document: async () => ({}),
      analyze: async () => ({}),
      json: async () => ({}),
    });
    assert.equal((await state.list("runs"))[0].status, "paused");
  }));
test("验收：正文抓取失败不扣分析额度；非法JSON归为 MODEL_SCHEMA", () =>
  setup(async ({ store, state }) => {
    const r = await enable(state);
    await state.save("runs/" + r.id, { ...r, brandIds: [] }, r.version);
    await state.receive(qItem());
    await tick(store, "owner", {
      document: async () => {
        throw Error("SOURCE_BLOCKED");
      },
      analyze: async () => {
        throw Error("x");
      },
      json: async () => ({}),
    });
    let run = (await state.list("runs"))[0];
    assert.equal(run.analyses, 0);
    assert.equal(run.fetchFailures, 1);
    await state.receive(qItem({ url: "https://example.com/b" }));
    const { parseProposal } = await import("../lib/collection/analysis.ts");
    await tick(store, "owner", {
      document: async () => ({ body: "喜茶新品 正文", images: [] }),
      analyze: async () => parseProposal('{"calendar": tru'),
      json: async () => ({}),
    });
    const it = (await state.list("items")).find((i) => i.url.endsWith("/b"));
    assert.equal(it.reason, "MODEL_SCHEMA");
    run = (await state.list("runs"))[0];
    assert.equal(run.analyses, 1);
  }));
test("验收：applying 续跑不扣分析额度；连续5次写入失败转为可见冲突，不再无限重试", () =>
  setup(async ({ store, state }) => {
    const r = await enable(state, { maxAnalyses: 10 });
    await state.save("runs/" + r.id, { ...r, brandIds: [] }, r.version);
    const p = proposal({
      title: "示例",
      events: [{ label: "上线", kind: "上新", date: "2026-05-13", status: "recorded", note: "" }],
    });
    const got = await state.receive({ ...qItem(), fullText: true });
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
                proposal: p,
                eventProofs: [{ quote: "", yearFromPublication: false }],
                targetId: "missing-case",
                relationReason: "x",
              },
            ],
          },
        },
      },
      got.item.version,
    );
    const mock = {
      review: async () => {
        throw Error("MUST_NOT_CALL");
      },
      json: async () => ({}),
    };
    for (let i = 0; i < 5; i++) {
      await tick(store, "owner", mock);
      const it = (await state.list("items"))[0];
      if (it.verification.nextAt)
        await state.save(
          "items/" + it.id,
          {
            ...it,
            verification: { ...it.verification, nextAt: new Date(Date.now() - 1000).toISOString() },
          },
          it.version,
        );
    }
    const it = (await state.list("items"))[0],
      run = (await state.list("runs"))[0];
    assert.equal(it.verification.state, "conflict");
    assert.match(it.reason, /写入案卷连续失败（NOT_FOUND）/);
    assert.equal(run.analyses, 0);
    assert.equal(run.applies, 5);
  }));
test("验收：图片临时失败保留游标，30分钟后重试，最多3次", () =>
  setup(async ({ store, state, repo }) => {
    const r = await enable(state, { maxImages: 5 });
    await state.save("runs/" + r.id, { ...r, brandIds: [] }, r.version);
    const c = await repo.save(
      legacy({
        id: "case-img",
        brandId: "heytea",
        brandName: "喜茶",
        title: "喜茶｜示例",
        campaign: camp([]),
      }),
      0,
      "seed-img",
    );
    const got = await state.receive({ ...qItem(), images: ["https://nonexistent.invalid/a.jpg"] });
    await state.save(
      "items/" + got.item.id,
      { ...got.item, status: "imported", caseId: c.id, imageState: "pending", imageCursor: 0 },
      got.item.version,
    );
    const mock = { json: async () => ({}) };
    for (let i = 0; i < 3; i++) {
      await tick(store, "owner", mock);
      const it = (await state.list("items"))[0];
      if (i < 2) {
        assert.equal(it.imageCursor, 0);
        assert.ok(it.imageNextAt > new Date().toISOString());
        await state.save(
          "items/" + it.id,
          { ...it, imageNextAt: new Date(Date.now() - 1000).toISOString() },
          it.version,
        );
      }
    }
    const it = (await state.list("items"))[0];
    assert.equal(it.imageCursor, 1);
    assert.equal(it.imageResults.length, 1);
    assert.equal(it.imageState, "done");
  }));
test("验收：报道日+“将于”另一日期的句子不再直接 ready；正常当日上新仍可 ready", () => {
  const body = "2026年10月20日，记者获悉，喜茶桂花新品将于11月1日开启全国售卖。";
  const item = {
    title: "喜茶桂花新品",
    body,
    brand: "heytea",
    publishedAt: "2026-10-20T02:00:00Z",
    capturedAt: "2026-10-20T03:00:00Z",
    fullText: true,
  };
  const p = proposal({
    title: "桂花新品",
    quotes: { title: "喜茶桂花新品", date: body, detail: "桂花新品" },
    events: [{ label: "上新", kind: "上新", date: "2026-10-20", status: "recorded", note: "" }],
  });
  assert.equal(assess(item, p, []).state, "review");
  const ok = { ...item, body: "喜茶桂花新品于2026年10月20日上线，全国门店发售。" };
  const q = proposal({
    title: "桂花新品",
    quotes: { title: "喜茶桂花新品", date: "桂花新品于2026年10月20日上线", detail: "全国门店发售" },
    events: [{ label: "上新", kind: "上新", date: "2026-10-20", status: "recorded", note: "" }],
  });
  assert.equal(assess(ok, q, []).state, "ready");
});
test("验收：竹林里/园林里不再命中林里；LINLEE 正常命中", () => {
  assert.equal(mentionsBrand("竹林里新开了一家咖啡店", "linlee"), false);
  assert.equal(mentionsBrand("园林里的秋天", "linlee"), false);
  assert.ok(mentionsBrand("喝了林里的柠檬茶", "linlee"));
});
test("验收：importItem 同URL新内容新增证据快照且幂等；无 campaign 的旧案卷会补建 campaign 并回填首日", () =>
  setup(async ({ repo }) => {
    const url = "https://example.com/official-post";
    const old = await repo.save(
      legacy({
        id: "case-u",
        brandId: "heytea",
        brandName: "喜茶",
        title: "喜茶｜示例",
        evidence: [
          {
            id: "ev-old",
            caseId: "case-u",
            kind: "link",
            url,
            text: "旧",
            verbatim: [],
            source: "表格",
            observedAt: "2026-05-01",
            uploadedAt: now,
            uploadedBy: "seed",
            sha256: "x",
          },
        ],
      }),
      0,
      "seed-u",
    );
    const item = {
      id: "i".repeat(32),
      url,
      title: "喜茶示例",
      body: "2026年5月13日上线",
      sourceName: "补证",
      capturedAt: now,
      brand: "heytea",
      images: [],
    };
    const p = proposal({
      title: "示例",
      events: [{ label: "上线", kind: "上新", date: "2026-05-13", status: "recorded", note: "" }],
    });
    const r1 = await importItem(repo, "owner", item, p, "collector", old.id);
    assert.equal(r1.campaign.events.length, 1);
    assert.equal(r1.start, "2026-05-13");
    assert.equal(r1.dateBasis, "首见");
    // 同URL但内容不同：保留旧证据，新增快照，阶段引用实际包含该日期的新快照（Codex 复核反例3）
    assert.equal(r1.evidence.length, 2);
    const ref = r1.campaign.events[0].evidenceIds[0];
    assert.notEqual(ref, "ev-old");
    assert.ok(r1.evidence.find((e) => e.id === ref).text.includes("5月13日"));
    const r2 = await importItem(repo, "owner", item, p, "collector", old.id);
    assert.equal(r2.version, r1.version);
  }));
test("验收：发帖日之后的日期一律为预告（复核路径）", () => {
  const n = {
    brand: "heytea",
    url: "https://example.com/c",
    title: "喜茶 新品",
    body: "喜茶新品 5/13 全国上线",
    fullText: true,
    sourceId: "search-heytea",
    sourcePublishedAt: "2026-05-11T04:00:00Z",
  };
  const r = {
    decision: "verified",
    reason: "",
    activities: [
      {
        proposal: proposal({
          title: "新品",
          quotes: { title: "喜茶新品", date: "", detail: "喜茶新品" },
          events: [
            { label: "上线", kind: "上新", date: "2026-05-13", status: "recorded", note: "" },
          ],
        }),
        eventProofs: [{ quote: "5/13 全国上线", yearFromPublication: true }],
        relationReason: "新",
      },
    ],
  };
  assert.deepEqual(checkReview(n, r, []), []);
  assert.equal(r.activities[0].proposal.events[0].status, "planned");
});
test("验收：GBK 页面按声明编码解码，原文摘录可以对上", async () => {
  const { decodeHtml } = await import("../lib/collection/providers.ts");
  const head = Buffer.from('<html><head><meta charset="gbk"></head><body>', "latin1");
  const body = Uint8Array.from([0xcf, 0xb2, 0xb2, 0xe8]);
  assert.match(decodeHtml(Buffer.concat([head, body])), /喜茶/);
  assert.match(decodeHtml(Buffer.from('<meta charset="utf-8">喜茶')), /喜茶/);
});
