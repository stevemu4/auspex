// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FileObjectStore } from "../lib/archive/store.ts";
import { CollectionStore } from "../lib/collection/state.ts";
import { tick, startRun, errorCode } from "../lib/collection/engine.ts";
import { retryTechnical, reviewDue } from "../lib/collection/review.ts";
import { prioritizeRecent } from "../lib/collection/queue.ts";
import { defaultSettings, dayKey } from "../lib/collection/config.ts";
const n = (id, date, status = "queued") => ({
  id,
  version: 0,
  url: "https://example.com/" + id,
  brand: "heytea",
  title: "喜茶测试活动",
  body: "喜茶测试活动原文",
  images: [],
  sourceId: "search-heytea",
  sourceName: "test",
  publishedAt: date + "T00:00:00Z",
  capturedAt: date + "T00:00:00Z",
  status,
  reason: "等待提取与核对",
  fullText: true,
  attempts: 0,
});
async function setup(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "progress-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner");
    await state.save("settings", {
      ...defaultSettings,
      enabled: true,
      hour: 0,
      minute: 0,
      maxAnalyses: 6,
      maxImages: 0,
    });
    const run = await startRun(state, true);
    await state.save(
      "runs/" + run.id,
      { ...run, brandIds: [], backfillAt: new Date().toISOString() },
      run.version,
    );
    await fn({ store, state });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
test("recent extraction and review get slots, backlog retains every third slot", () => {
  const old = n("old", "2026-10-01"),
    mid = n("mid", "2026-10-30"),
    fresh = n("fresh", "2026-11-03"),
    gap = { ...n("gap", "2026-11-04"), targetCaseId: "historical" };
  const queue = [old, mid, gap, fresh];
  assert.deepEqual(
    [0, 2, 4].map((i) => prioritizeRecent(queue, "2026-11-04", i, 7)[0].id),
    ["fresh", "fresh", "old"],
  );
  assert.deepEqual(
    [1, 3, 5].map((i) => prioritizeRecent(queue, "2026-11-04", i, 7)[0].id),
    ["fresh", "fresh", "old"],
  );
  assert.equal(queue[0], old);
});
test("transport retries are bounded, advance cache attempt and do not wait days for evidence", () => {
  const item = n("test", "2026-11-04", "review"),
    now = Date.parse("2026-11-04T02:00:00Z");
  for (let i = 0; i < 3; i++) retryTechnical(item, "UPSTREAM_TIMEOUT", now + i * 900000);
  assert.equal(item.verification.state, "queued");
  assert.equal(item.verification.attempts, 3);
  assert.equal(item.verification.nextAt, "2026-11-04T16:00:00.000Z");
  assert.equal(reviewDue(item, now), false);
  retryTechnical(item, "UPSTREAM_TIMEOUT", Date.parse("2026-11-05T02:00:00Z"));
  assert.equal(item.verification.technicalRetries, 1);
  assert.equal(reviewDue({ ...item, reviewer: "human" }, Date.parse("2026-12-01")), false);
});
test("error codes handle cross-realm exceptions without logging private messages", () => {
  assert.equal(errorCode({ name: "TimeoutError", message: "private request" }), "UPSTREAM_TIMEOUT");
  assert.equal(
    errorCode({ name: "TypeError", message: "fetch failed", cause: { code: "ECONNRESET" } }),
    "NETWORK_ERROR",
  );
  assert.equal(errorCode(Error("DATABASE_UNAVAILABLE")), "DATABASE_UNAVAILABLE");
  assert.equal(
    errorCode(Error("https://private.example?token=secret")),
    "NETWORK_OR_STORAGE_ERROR",
  );
});
test("real engine processes fresh extraction then review and keeps original spent quota", () =>
  setup(async ({ store, state }) => {
    const fresh = n("a".repeat(32), dayKey()),
      old = n("b".repeat(32), "2026-01-01");
    await state.save("items/" + old.id, old);
    await state.save("items/" + fresh.id, fresh);
    const seen = [];
    const provider = {
      document: async (x) => ({ body: x.body, images: [] }),
      analyze: async (x) => {
        seen.push(x.id);
        throw Error("UPSTREAM_NETWORK_ERROR");
      },
      review: async (x) => {
        seen.push(x.id);
        throw Error("UPSTREAM_TIMEOUT");
      },
    };
    await tick(store, "owner", provider); // No review exists, extraction uses first slot.
    let got = await state.read("items/" + fresh.id);
    assert.equal(got.verification.state, "queued");
    assert.equal(got.fullText, true);
    assert.equal(got.reason, "UPSTREAM_NETWORK_ERROR");
    assert.equal((await state.read("runs/" + dayKey())).analyses, 1);
    // Due review must not be turned into evidence waiting, and no forced quota reset.
    await state.save(
      "items/" + fresh.id,
      { ...got, verification: { ...got.verification, nextAt: new Date(0).toISOString() } },
      got.version,
    );
    let run = await state.read("runs/" + dayKey());
    await state.save("runs/" + run.id, { ...run, analyses: 2 }, run.version);
    await tick(store, "owner", provider);
    got = await state.read("items/" + fresh.id);
    assert.equal(got.verification.state, "queued");
    assert.equal(got.reason, "UPSTREAM_TIMEOUT");
    assert.equal((await state.read("runs/" + dayKey())).analyses, 3);
    assert.deepEqual(seen, [fresh.id, fresh.id]);
    run = await state.read("runs/" + dayKey());
    await state.save("runs/" + run.id, { ...run, analyses: 6 }, run.version);
    await tick(store, "owner", provider);
    assert.equal(seen.length, 2);
  }));
test("cooling technical retry keeps run waiting; source blocks remain evidence work", () =>
  setup(async ({ store, state }) => {
    const x = n("c".repeat(32), dayKey(), "review");
    retryTechnical(x, "NETWORK_OR_STORAGE_ERROR");
    await state.save("items/" + x.id, x);
    assert.equal((await tick(store, "owner", {})).state, "waiting");
    assert.equal((await state.read("runs/" + dayKey())).analyses, 0);
  }));

test("migration, fresh review and evidence-triggered rechecks survive separate ticks", () =>
  setup(async ({ store, state }) => {
    const { prepareReviewEvidence } = await import("../lib/collection/review-evidence.ts");
    const old = n("old", "2026-10-01", "review"),
      fresh = n("new", dayKey(), "review");
    old.verification = {
      state: "waiting",
      attempts: 5,
      checkedAt: old.capturedAt,
      nextAt: "2000-01-01",
    };
    await state.save("items/old", old);
    assert.deepEqual(await prepareReviewEvidence(store, "owner"), {
      state: "ready",
      baseline: 1,
      eligible: 0,
    });
    await state.save("items/new", { ...fresh, title: "新的喜茶活动" });
    const seen = [];
    const provider = {
      review: async (x, _cases, context) => {
        seen.push([x.id, context.supplemental]);
        return { decision: "missing", reason: "缺少日期", activities: [] };
      },
    };
    await tick(store, "owner", provider);
    assert.equal(seen[0][0], "new");
    let row = await state.read("items/old");
    await state.save("items/old", { ...row, body: row.body + " 原文新增活动日期。" }, row.version);
    await tick(store, "owner", provider);
    const child = {
      ...old,
      id: "child",
      url: "https://example.com/child",
      parentId: old.id,
      status: "industry",
      title: "新来源",
      body: "新增活动证据",
    };
    await state.save("items/child", child);
    await tick(store, "owner", provider);
    await tick(store, "owner", provider);
    assert.deepEqual(
      seen.map((x) => x[0]),
      ["new", "old", "old"],
    );
    assert.equal(seen[2][1][0].url, child.url);
    assert.equal((await state.read("runs/" + dayKey())).analyses, 3);
  }));
test("archive evidence wakes only related material; reordering, removal and administrative edits cost nothing", async () => {
  const { evidenceQueue } = await import("../lib/collection/review-evidence.ts");
  const old = {
    ...n("original", "2026-11-01", "review"),
    targetCaseId: "one",
    verification: { state: "waiting", attempts: 3, checkedAt: "2026-11-02" },
  };
  const ev = (text) => ({ kind: "text", text });
  const case1 = { id: "one", brandName: "喜茶", title: "测试活动", evidence: [ev("原始证据")] };
  const case2 = { ...case1, id: "two", title: "无关活动", evidence: [] };
  const repo = {
    list: async () => [case1, case2],
    store: {},
    get: async (id) => (id === "one" ? case1 : case2),
  };
  let saved;
  const state = { read: async () => saved, save: async (_, x) => (saved = x) };
  const eligible = async () => (await evidenceQueue(state, repo, [old])).eligible(old);
  assert.equal(await eligible(), false);
  case2.evidence.push(ev("另一个案卷的证据"));
  case1.version = 2;
  assert.equal(await eligible(), false);
  case1.evidence.unshift(ev("新增原文摘录"));
  assert.equal(await eligible(), true);
  old.verification.evidence = (await evidenceQueue(state, repo, [old])).context(old).fingerprint;
  case1.evidence.reverse();
  case1.evidence.pop();
  assert.equal(await eligible(), false);
});

test("alternating suggested cases never wake a review, but new evidence on either case does", async () => {
  const { evidenceQueue, snapshot } = await import("../lib/collection/review-evidence.ts");
  const source = n("oscillation", "2026-12-01", "review");
  const cases = ["A", "B"].map((id, i) => ({
    id,
    brandName: "喜茶",
    title: "无关名称" + id,
    evidence: Array.from({ length: i ? 27 : 6 }, (_, k) => ({
      kind: "text",
      text: id + k,
      uploadedAt: "2026-11-01",
    })),
  }));
  const repo = {
    list: async () => cases,
    store: {},
    get: async (id) => cases.find((c) => c.id === id),
  };
  const state = { read: async () => ({ items: {} }) };
  const result = (id) => ({ decision: "missing", activities: [{ targetId: id }] });
  const queue = () => evidenceQueue(state, repo, [source]);
  source.verification = {
    state: "waiting",
    attempts: 175,
    checkedAt: "2026-12-12",
    result: result("A"),
    evidence: snapshot(
      source,
      cases[1].evidence.map((e) => ({ url: "", text: e.text })),
    ),
  };
  assert.equal((await queue()).eligible(source), false);
  for (const [index, next] of [
    [0, "B"],
    [1, "A"],
    [0, "B"],
  ]) {
    cases[index].evidence.push({
      kind: "text",
      text: "补证" + cases[index].evidence.length,
      uploadedAt: "2026-12-15",
    });
    const q = await queue();
    assert.equal(q.eligible(source), true);
    source.verification = {
      ...source.verification,
      evidence: q.context(source).fingerprint,
      ...q.watch(source, result(next), cases),
      result: result(next),
    };
    assert.equal((await queue()).eligible(source), false);
  }
  source.body += " 新原文";
  assert.equal((await queue()).eligible(source), true);
});

test("cached review and extraction leave paid slots available for new work", () =>
  setup(async ({ state, store }) => {
    const { DeepSeekProvider } = await import("../lib/collection/providers.ts");
    const { digest } = await import("../lib/archive/repository.ts");
    const { snapshot } = await import("../lib/collection/review-evidence.ts");
    const api = new DeepSeekProvider(state, {});
    const cache = async (key, content) =>
      state.save("api/" + digest(key), {
        response: { choices: [{ message: { content: JSON.stringify(content) } }] },
      });
    const review = await state.save("items/cached", {
      ...n("cached", dayKey(), "review"),
      sourcePublishedAt: dayKey(),
    });
    const key = "review-v6:" + digest(JSON.stringify([review.id, snapshot(review, [])]));
    await cache(key, { bad: true });
    await cache(key + ":format-v3", { decision: "missing", reason: "缺少证据", activities: [] });
    const article = await state.save("items/article", {
      ...n("article", dayKey()),
      title: "喜茶行业消息",
    });
    await cache(
      "analysis-v2:" +
        digest(
          JSON.stringify([
            article.title,
            article.body,
            article.publishedAt,
            article.brand,
            article.version,
          ]),
        ),
      {
        calendar: false,
        brand: "heytea",
        category: "business",
        title: article.title,
        events: [],
        quotes: { title: article.title, date: "", detail: article.body },
        reason: "行业消息",
      },
    );
    assert.equal((await tick(store, "owner", api)).step, "review");
    assert.equal((await tick(store, "owner", api)).step, "analysis");
    const run = await state.read("runs/" + dayKey());
    assert.equal(run.analyses, 0);
    assert.equal(run.cachedAnalyses, 2);
    assert.equal((await state.read("items/cached")).verification.result.decision, "missing");
    assert.equal((await state.read("items/article")).proposal.title, article.title);
    await state.save("items/fresh", n("fresh", dayKey(), "review"));
    let observed;
    await tick(store, "owner", {
      review: async () => {
        observed = (await state.read("runs/" + dayKey())).analyses;
        return { decision: "missing", reason: "待核查", activities: [] };
      },
    });
    assert.equal(observed, 1);
  }));

test("a paid correction after a cache hit reserves once before transport", async (t) => {
  const { DeepSeekProvider } = await import("../lib/collection/providers.ts");
  const { MemoryLedger } = await import("./helpers/ledger-memory.mjs");
  const { snapshot } = await import("../lib/collection/review-evidence.ts");
  const { digest } = await import("../lib/archive/repository.ts");
  await setup(async ({ state, store }) => {
    const api = new DeepSeekProvider(
      state,
      { RBB_KEY: "test", RBB_MODEL: "deepseek-flash" },
      new MemoryLedger(),
    );
    const review = await state.save("items/retry", {
      ...n("retry", dayKey(), "review"),
      sourcePublishedAt: dayKey(),
    });
    const key = "review-v6:" + digest(JSON.stringify([review.id, snapshot(review, [])]));
    await state.save("api/" + digest(key), {
      response: { choices: [{ message: { content: "broken" } }] },
    });
    const observed = [];
    t.mock.method(globalThis, "fetch", async () => {
      observed.push((await state.read("runs/" + dayKey())).analyses);
      return Response.json({
        usage: { prompt_tokens: 100, completion_tokens: 10 },
        choices: [
          {
            message: {
              content: JSON.stringify({ decision: "missing", reason: "待核查", activities: [] }),
            },
          },
        ],
      });
    });
    await tick(store, "owner", api);
    assert.deepEqual(observed, [1]);
    assert.equal((await state.read("runs/" + dayKey())).analyses, 1);
    assert.equal((await state.read("items/retry")).verification.result.decision, "missing");
  });
});
