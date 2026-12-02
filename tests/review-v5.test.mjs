// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
// v5：针对 Codex v4 复核（首次自动建案绕过反向证据闸门）的补充验收。期望正确行为；本地合成数据，模拟 provider。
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

test("初提取遇到取消：直接转为可见冲突，不建案、不额外调用模型、原文保留", () =>
  setup(async ({ state, store, repo }) => {
    const body = "喜茶芝芝柑普原定2026年5月13日全国上线的活动现已取消，产品尚未正式上线。";
    const { r, reviews, it } = await run1(
      state,
      store,
      body,
      proposal({ quotes: { title: "芝芝柑普", date: body, detail: "芝芝柑普" } }),
    );
    assert.equal(r.step, "analysis");
    assert.equal(reviews, 0);
    assert.equal(it.status, "review");
    assert.equal(it.verification.state, "conflict");
    assert.match(it.reason, /反向证据/);
    assert.equal(it.body, body);
    assert.equal((await repo.list()).length, 0);
  }));
test("文章其他位置无关的“取消”不误伤：活动日期所在句正常，照常自动入库", () =>
  setup(async ({ state, store, repo }) => {
    const body = "喜茶芝芝柑普2026年5月13日全国上线。另外，去年某门店的旧活动已取消。";
    const { it } = await run1(
      state,
      store,
      body,
      proposal({
        quotes: {
          title: "芝芝柑普",
          date: "喜茶芝芝柑普2026年5月13日全国上线",
          detail: "芝芝柑普",
        },
      }),
    );
    assert.equal(it.status, "imported");
    const c = await repo.get((await repo.list())[0].id);
    assert.equal(c.campaign.events[0].status, "recorded");
  }));
test("同一篇里一个阶段正常、一个阶段被延期：只写正常阶段，延期阶段转为待核缺口", () =>
  setup(async ({ repo }) => {
    const body =
      "喜茶芝芝柑普2026年5月11日官宣。原定2026年5月13日全国上线，现已延期，具体时间另行通知。";
    const p = proposal({
      events: [event({ kind: "官宣", label: "官宣", date: "2026-05-11" }), event()],
    });
    const verification = {
      state: "passed",
      attempts: 1,
      result: {
        decision: "verified",
        reason: "",
        activities: [
          {
            proposal: p,
            eventProofs: [
              { quote: "喜茶芝芝柑普2026年5月11日官宣", yearFromPublication: false },
              { quote: "2026年5月13日全国上线", yearFromPublication: false },
            ],
            relationReason: "x",
          },
        ],
      },
    };
    const c = await importItem(
      repo,
      "owner",
      item({ id: "mix", body, verification }),
      p,
      "collector",
    );
    assert.deepEqual(
      c.campaign.events.map((e) => e.kind),
      ["官宣"],
    );
    const gap = c.campaign.pendingPhases.find((g) => g.kind === "上新");
    assert.equal(gap.status, "open");
    assert.match(gap.reason, /取消\/延期\/未执行/);
    assert.ok(c.campaign.gaps.some((g) => g.includes("上新 2026-05-13")));
  }));
test("写入边界对所有入口生效：无复核的直接入库遇到延期被拒（REVERSE_EVIDENCE），模型标为预告也一样；明确标为待复核则可保留", () =>
  setup(async ({ repo }) => {
    const body = "喜茶芝芝柑普原定2026年5月13日全国上线，现已延期，具体时间另行通知。";
    const q = { title: "芝芝柑普", date: body, detail: "芝芝柑普" };
    await assert.rejects(
      () => importItem(repo, "owner", item({ id: "d1", body }), proposal({ quotes: q }), "admin-1"),
      /REVERSE_EVIDENCE/,
    );
    await assert.rejects(
      () =>
        importItem(
          repo,
          "owner",
          item({ id: "d2", body }),
          proposal({ quotes: q, events: [event({ status: "planned" })] }),
          "admin-1",
        ),
      /REVERSE_EVIDENCE/,
    );
    assert.equal((await repo.list()).length, 0);
    const kept = await importItem(
      repo,
      "owner",
      item({ id: "d3", body }),
      proposal({
        quotes: q,
        events: [event({ status: "unverified", note: "原定日期，现已延期" })],
      }),
      "admin-1",
    );
    assert.equal(kept.campaign.events[0].status, "unverified");
  }));
