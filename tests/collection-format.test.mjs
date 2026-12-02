// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseProposal, assess } from "../lib/collection/analysis.ts";
import { parseReview, checkReview, retryModelFormat, reviewDue } from "../lib/collection/review.ts";
import { CollectionStore } from "../lib/collection/state.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { tick, startRun } from "../lib/collection/engine.ts";
import { defaultSettings, dayKey } from "../lib/collection/config.ts";
const proposal = () => ({
  brand: "heytea",
  calendar: true,
  category: "campaigns",
  title: "测试赠杯",
  theme: "",
  product: "",
  mechanic: "",
  packaging: "",
  merch: "",
  scope: "",
  ip: "",
  quotes: { title: "喜茶测试赠杯", date: "2026年10月22日上线", detail: "赠杯" },
  events: [{ kind: "履約", label: "赠杯", date: "2026-10-22", status: "recorded", note: "" }],
  reason: "来源记载",
});
const item = () => ({
  id: "a".repeat(32),
  version: 0,
  url: "https://example.com/tea",
  brand: "heytea",
  title: "喜茶测试赠杯",
  body: "喜茶测试赠杯于2026年10月22日上线。",
  images: [],
  sourceId: "search-heytea",
  sourceName: "test",
  publishedAt: "2026-10-22T00:00:00Z",
  capturedAt: "2026-10-27T00:00:00Z",
  status: "review",
  reason: "MODEL_SCHEMA",
  fullText: true,
  attempts: 1,
});
const review = () => ({
  decision: "verified",
  reason: "原文记载",
  activities: [
    {
      proposal: proposal(),
      eventProofs: [{ quote: "喜茶测试赠杯于2026年10月22日上线", yearFromPublication: false }],
    },
  ],
});
test("equivalent traditional enum is normalized while verbatim content stays intact", () => {
  const p = proposal();
  p.quotes.detail = "原文履約";
  const got = parseProposal(JSON.stringify(p));
  assert.equal(got.events[0].kind, "履约");
  assert.equal(got.quotes.detail, "原文履約");
  for (const kind of ["預熱", "權益", "線下", "互動", "傳播", "報道"]) {
    p.events[0].kind = kind;
    assert.doesNotThrow(() => parseProposal(JSON.stringify(p)));
  }
});
test("missing/unknown kinds and invalid dates still fail closed", () => {
  for (const kind of [undefined, "退款"]) {
    const p = proposal();
    p.events[0].kind = kind;
    assert.throws(() => parseProposal(JSON.stringify(p)), /MODEL_SCHEMA/);
  }
  const p = proposal();
  p.events[0].date = "2026-02-30";
  assert.throws(() => parseProposal(JSON.stringify(p)), /MODEL_SCHEMA/);
  p.events = [null];
  assert.throws(() => parseProposal(JSON.stringify(p)), /MODEL_SCHEMA/);
});
test("standalone review may omit merge explanation; target merge still requires it", () => {
  const r = review(),
    got = parseReview(JSON.stringify(r));
  assert.equal(got.activities[0].relationReason, "");
  assert.deepEqual(checkReview(item(), got, []), []);
  r.activities[0].targetId = "existing";
  assert.throws(() => parseReview(JSON.stringify(r)), /MODEL_SCHEMA/);
});
test("normalization cannot turn missing evidence into an accepted activity", () => {
  const r = review();
  delete r.activities[0].proposal.events[0].date;
  const got = parseReview(JSON.stringify(r));
  assert.ok(checkReview(item(), got, []).some((x) => x.includes("没有可核实")));
  assert.equal(assess(item(), got.activities[0].proposal, []).state, "review");
  r.activities[0].eventProofs = [];
  assert.throws(() => parseReview(JSON.stringify(r)), /MODEL_SCHEMA/);
});
test("format retry backs off, is bounded per Beijing day and changes the review cache attempt", () => {
  const n = item(),
    now = Date.parse("2026-11-03T02:00:00Z");
  retryModelFormat(n, now);
  assert.equal(n.verification.state, "queued");
  assert.equal(n.verification.attempts, 1);
  assert.equal(n.verification.nextAt, "2026-11-03T02:15:00.000Z");
  assert.equal(reviewDue(n, now), false);
  retryModelFormat(n, now + 900000);
  retryModelFormat(n, now + 1800000);
  assert.equal(n.verification.nextAt, "2026-11-03T16:00:00.000Z");
  assert.equal(n.verification.formatRetries, 3);
  retryModelFormat(n, Date.parse("2026-11-04T02:00:00Z"));
  assert.equal(n.verification.formatRetries, 1);
  assert.equal(n.verification.attempts, 4);
});
async function setup(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "format-retry-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner");
    await state.save("settings", {
      ...defaultSettings,
      enabled: true,
      hour: 0,
      minute: 0,
      maxAnalyses: 2,
      maxImages: 0,
    });
    const run = await startRun(state, true);
    await state.save(
      "runs/" + run.id,
      { ...run, brandIds: [], cursor: 0, backfillAt: new Date().toISOString() },
      run.version,
    );
    await fn({ store, state });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
test("actual engine retries format failures, waits for cooldown and respects spent daily quota", () =>
  setup(async ({ store, state }) => {
    await state.save("items/" + item().id, item());
    let calls = 0;
    const provider = {
      review: async () => {
        calls++;
        throw Error("MODEL_SCHEMA");
      },
    };
    assert.equal((await tick(store, "owner", provider)).step, "review");
    const failed = await state.read("items/" + item().id);
    assert.equal(failed.verification.state, "queued");
    assert.equal((await tick(store, "owner", provider)).state, "waiting");
    assert.equal(calls, 1);
    const run = await state.read("runs/" + dayKey());
    await state.save("runs/" + run.id, { ...run, analyses: 2 }, run.version);
    assert.equal((await tick(store, "owner", provider)).state, "partial");
    assert.equal(calls, 1);
    assert.equal((await state.read("runs/" + run.id)).analyses, 2);
  }));
test("due format retry precedes evidence backlog, but human decisions are excluded", () =>
  setup(async ({ store, state }) => {
    const n = item();
    await state.save("items/" + n.id, {
      ...n,
      verification: {
        state: "queued",
        attempts: 1,
        checkedAt: new Date().toISOString(),
        formatRetryDate: dayKey(),
        formatRetries: 1,
      },
    });
    await state.save("items/" + "b".repeat(32), {
      ...n,
      id: "b".repeat(32),
      reason: "MODEL_SCHEMA",
    });
    const seen = [];
    await tick(store, "owner", {
      review: async (n) => {
        seen.push(n.id);
        return { decision: "missing", reason: "缺少日期", activities: [] };
      },
    });
    assert.deepEqual(seen, [n.id]);
    const saved = await state.read("items/" + n.id);
    assert.equal(saved.verification.state, "waiting");
    assert.equal(saved.verification.formatRetries, undefined);
    assert.equal(reviewDue({ ...saved, reviewer: "human" }, Date.now() + 30 * 86400000), false);
  }));

test("missing proposals, missing brands and null evidence are consistently format errors", () => {
  const r = review();
  delete r.activities[0].proposal;
  assert.throws(() => parseReview(JSON.stringify(r)), /MODEL_SCHEMA/);
  const p = proposal();
  delete p.brand;
  assert.throws(() => parseProposal(JSON.stringify(p)), /MODEL_SCHEMA/);
  const bad = review();
  bad.activities[0].eventProofs = [null];
  assert.throws(() => parseReview(JSON.stringify(bad)), /MODEL_SCHEMA/);
});
