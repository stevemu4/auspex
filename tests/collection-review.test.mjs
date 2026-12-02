// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { checkReview, parseReview, reviewDue, waitForEvidence } from "../lib/collection/review.ts";
import { reviewGroup } from "../lib/collection/review-status.ts";
import { CollectionStore } from "../lib/collection/state.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { tick, startRun } from "../lib/collection/engine.ts";
import { defaultSettings, dayKey } from "../lib/collection/config.ts";
const n = () => ({
  id: "a".repeat(32),
  version: 0,
  url: "https://example.com/tea",
  brand: "heytea",
  title: "喜茶桂花新品",
  body: "喜茶桂花新品于2026年10月22日上线，全国门店发售。",
  images: [],
  sourceId: "search-heytea",
  sourceName: "source",
  publishedAt: "2026-10-22T00:00:00Z",
  capturedAt: "2026-10-27T00:00:00Z",
  status: "review",
  reason: "旧逐字规则拦截",
  fullText: true,
  attempts: 1,
});
const p = () => ({
  brand: "heytea",
  calendar: true,
  category: "new-products",
  title: "桂花新品",
  theme: "桂花新品",
  product: "桂花新品",
  mechanic: "",
  packaging: "",
  merch: "",
  scope: "全国门店",
  ip: "",
  quotes: { title: "喜茶桂花新品", date: "2026年10月22日上线", detail: "全国门店发售" },
  events: [{ kind: "上新", label: "新品上线", date: "2026-10-22", status: "recorded", note: "" }],
  reason: "原文记载",
});
const r = () => ({
  decision: "verified",
  reason: "已对应正文",
  activities: [
    {
      proposal: p(),
      eventProofs: [{ quote: "喜茶桂花新品于2026年10月22日上线", yearFromPublication: false }],
      relationReason: "独立新品",
    },
  ],
});
async function setup(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "review-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner"),
      repo = new BlobCaseRepository(store, "owner");
    await repo.putBrand({
      id: "heytea",
      name: "喜茶",
      aliases: [],
      category: "茶",
      createdAt: dayKey(),
      updatedAt: dayKey(),
    });
    await state.save("settings", {
      ...defaultSettings,
      enabled: true,
      hour: 0,
      minute: 0,
      maxAnalyses: 2,
      maxImages: 0,
    });
    const run = await startRun(state, true);
    await state.save("runs/" + run.id, { ...run, brandIds: [], cursor: 0 }, run.version);
    await fn({ state, store, repo });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
test("grounded review accepts extractive details but rejects hallucinations and brand switching", () => {
  assert.deepEqual(checkReview(n(), r(), []), []);
  for (const field of ["theme", "product", "mechanic"]) {
    const result = r();
    result.activities[0].proposal[field] = "赠100元现金";
    assert.ok(checkReview(n(), result, []).length);
  }
  const result = r();
  result.activities[0].proposal.brand = "linlee";
  assert.ok(checkReview(n(), result, []).length);
});
test("search date cannot supply year; verified page date can with a separate activity day", () => {
  const item = n(),
    result = r();
  item.body = item.body.replace("2026年", "");
  result.activities[0].eventProofs[0] = {
    quote: "喜茶桂花新品于10月22日上线",
    yearFromPublication: true,
  };
  assert.ok(checkReview(item, result, []).length);
  item.sourcePublishedAt = item.publishedAt;
  assert.deepEqual(checkReview(item, result, []), []);
  item.body = item.body.replace("10月22", "2025年10月22");
  result.activities[0].eventProofs[0].quote = item.body;
  assert.ok(checkReview(item, result, []).length);
});
test("range end inherits explicitly stated year; future stages remain planned", () => {
  const item = n(),
    result = r();
  item.body = "喜茶桂花新品活动2026年10月22日至10月28日，全国门店发售。";
  result.activities[0].eventProofs[0].quote = item.body;
  result.activities[0].proposal.events[0].end = "2026-10-28";
  assert.deepEqual(checkReview(item, result, []), []);
});
test("month precision retained and invented exact day blocked", () => {
  const item = n(),
    result = r();
  item.body = "喜茶桂花新品于2026年10月上线，全国门店发售。";
  result.activities[0].eventProofs[0].quote = item.body;
  assert.ok(checkReview(item, result, []).length);
  delete result.activities[0].proposal.events[0].date;
  result.activities[0].proposal.events[0].month = "2026-10";
  assert.deepEqual(checkReview(item, result, []), []);
});
test("same brand/day is insufficient for merge; exact campaign plus date allows it", () => {
  const result = r();
  result.activities[0].targetId = "old";
  const existing = {
    id: "old",
    brandName: "喜茶",
    title: "喜茶｜巧克力新品",
    campaign: { events: [{ date: "2026-10-22" }] },
  };
  assert.ok(checkReview(n(), result, [existing]).length);
  existing.title = "喜茶｜桂花新品";
  assert.deepEqual(checkReview(n(), result, [existing]), []);
  delete result.activities[0].targetId;
  assert.ok(checkReview(n(), result, [existing]).length);
});
test("only evidenced conflicts ask user; waiting evidence retries later, human decisions remain untouched", () => {
  const item = n();
  assert.equal(reviewGroup(item), "automatic");
  waitForEvidence(item, "缺年");
  assert.equal(reviewGroup(item), "waiting");
  assert.equal(reviewDue(item), false);
  assert.equal(reviewDue({ ...item, reviewer: "human" }, Date.now() + 15 * 86400000), false);
  assert.equal(reviewDue({ ...item, status: "excluded" }, Date.now() + 15 * 86400000), false);
  assert.ok(
    checkReview(
      n(),
      {
        decision: "conflict",
        reason: "冲突",
        activities: [],
        conflictQuotes: ["伪造一", "伪造二"],
      },
      [],
    ).length,
  );
});
test("malformed review fails closed", () => {
  assert.throws(() => parseReview('{"decision":"verified","reason":"ok","activities":[]}'));
  assert.throws(() => parseReview("bad json"));
  const result = r();
  result.activities[0].eventProofs = [];
  assert.throws(() => parseReview(JSON.stringify(result)));
});
test("legacy backlog is reviewed and imported once without manual approval; budget retained", () =>
  setup(async ({ state, store, repo }) => {
    await state.save("items/" + n().id, n());
    let calls = 0;
    const provider = {
      document: async () => ({ body: n().body, images: [] }),
      review: async () => {
        calls++;
        return r();
      },
      json: async () => ({}),
    };
    await tick(store, "owner", provider);
    assert.equal((await repo.list()).length, 1);
    const parent = await state.read("items/" + n().id);
    assert.equal(parent.status, "imported");
    assert.equal(parent.verification.state, "passed");
    await tick(store, "owner", provider);
    assert.equal(calls, 1);
    assert.equal((await state.read("runs/" + dayKey())).analyses, 1);
    assert.equal((await repo.list()).length, 1);
  }));
test("alternative source preserves its own URL/body; uses existing search allowance", () =>
  setup(async ({ state, store }) => {
    await state.save("items/" + n().id, { ...n(), fullText: false });
    let calls = 0;
    await tick(store, "owner", {
      alternatives: async () => {
        calls++;
        return [
          {
            url: "https://example.com/other",
            title: "喜茶另外报道",
            body: "另一原文",
            images: [],
            publishedAt: null,
            fullText: false,
          },
        ];
      },
    });
    const items = await state.list("items");
    assert.equal(items.length, 2);
    assert.equal(items.find((i) => i.id === n().id).body, n().body);
    assert.equal(items.find((i) => i.url.endsWith("/other")).body, "另一原文");
    assert.equal((await state.read("runs/" + dayKey())).searches, 1);
    assert.equal(calls, 1);
  }));
test("validated plan resumes after archive write interruption without another model decision", () =>
  setup(async ({ state, store, repo }) => {
    const item = { ...n(), verification: { state: "applying", attempts: 1, result: r() } };
    await state.save("items/" + item.id, item);
    let calls = 0;
    await tick(store, "owner", {
      review: async () => {
        calls++;
        throw Error("MUST_NOT_CALL");
      },
    });
    assert.equal(calls, 0);
    assert.equal((await repo.list()).length, 1);
    assert.equal((await state.read("items/" + item.id)).status, "imported");
  }));
test("multi-part field proofs preserve exact source text and reject fabricated excerpts", () => {
  const result = r();
  result.activities[0].proposal.mechanic = "模型归纳";
  result.activities[0].fieldProofs = { mechanic: ["全国门店发售", "2026年10月22日上线"] };
  assert.deepEqual(checkReview(n(), result, []), []);
  assert.equal(result.activities[0].proposal.mechanic, "全国门店发售；2026年10月22日上线");
  result.activities[0].fieldProofs.mechanic = ["赠送100元"];
  assert.ok(checkReview(n(), result, []).length);
});
test("year context can be the same contiguous activity quote, never a remote unrelated year", () => {
  const result = r();
  result.activities[0].eventProofs[0].quote = "10月22日上线";
  assert.deepEqual(checkReview(n(), result, []), []);
  result.activities[0].proposal.quotes.date = "";
  assert.ok(checkReview(n(), result, []).length);
});
