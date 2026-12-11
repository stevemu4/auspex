// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { modelJson, modelShapeIssues } from "../lib/collection/model-json.ts";
import { parseProposal, assess } from "../lib/collection/analysis.ts";
import { parseReview, checkReview } from "../lib/collection/review.ts";
import { DeepSeekProvider } from "../lib/collection/providers.ts";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import { BlobCaseRepository, digest } from "../lib/archive/repository.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { CollectionStore } from "../lib/collection/state.ts";
import { tick, startRun } from "../lib/collection/engine.ts";
import { defaultSettings, dayKey } from "../lib/collection/config.ts";
const proposal = () => ({
  brand: "heytea",
  calendar: true,
  category: "campaigns",
  title: "赠杯",
  quotes: { title: "喜茶赠杯", date: "10月22日活动", detail: "赠杯" },
  events: [{ kind: "权益", label: "权益", date: "10-22", status: "recorded" }],
});
const item = () => ({
  id: "c".repeat(32),
  version: 0,
  url: "https://example.com/tea",
  brand: "heytea",
  title: "喜茶赠杯",
  body: "喜茶赠杯，10月22日活动。",
  images: [],
  sourceId: "search-heytea",
  sourceName: "test",
  publishedAt: null,
  capturedAt: new Date().toISOString(),
  status: "review",
  reason: "SOURCE_BLOCKED",
  fullText: false,
  attempts: 1,
  verification: { state: "queued", attempts: 0 },
});
test("missing container closer is recoverable without changing strings, escapes or evidence", () => {
  const raw = '{"activities":[{"quote":"原文 \\"引号\\" 与 } ]", "n":3}}';
  assert.deepEqual(modelJson(raw), { activities: [{ quote: '原文 "引号" 与 } ]', n: 3 }] });
  assert.deepEqual(modelJson('```json\n{"x":1}\n```'), { x: 1 });
  assert.deepEqual(modelJson('结果：{"x":1} 以上为JSON。'), { x: 1 });
  for (const bad of [
    '{"x":"unfinished',
    '{"x":{"a":1},"y":"unfinished',
    '{"x":12',
    '{"x":true',
    '{"x":1}, {"y":2}',
    '{"x":}',
  ])
    assert.throws(() => modelJson(bad), /MODEL_SCHEMA/);
});
test("optional nulls and equivalent phase label normalize, but unknown enums still reject", () => {
  const p = proposal();
  delete p.events[0].kind;
  p.theme = null;
  const got = parseProposal(JSON.stringify(p));
  assert.equal(got.theme, "");
  assert.equal(got.events[0].kind, "权益");
  assert.equal(got.events[0].status, "unverified");
  assert.match(got.events[0].note, /10-22/);
  assert.equal(got.events[0].date, undefined);
  p.events[0].label = "不确定含义";
  assert.throws(() => parseProposal(JSON.stringify(p)), /MODEL_SCHEMA/);
});
test("partial dates preserve original precision and never fabricate a year or day", () => {
  for (const [key, value] of [
    ["month", "10"],
    ["month", "2023"],
    ["date", "11-05"],
    ["end", "2026-11-08"],
  ]) {
    const p = proposal();
    p.events = [{ kind: "权益", label: "权益", status: "recorded", note: "原注", [key]: value }];
    const got = parseProposal(JSON.stringify(p)),
      e = got.events[0];
    assert.equal(e.date, undefined);
    assert.equal(e.month, undefined);
    assert.equal(e.end, undefined);
    assert.equal(e.status, "unverified");
    assert.match(e.note, new RegExp(value));
    assert.equal(assess({ ...item(), fullText: true }, got, []).state, "review");
  }
  const p = proposal();
  p.events[0].date = "2025-12";
  const e = parseProposal(JSON.stringify(p)).events[0];
  assert.equal(e.month, "2025-12");
  assert.equal(e.date, undefined);
  for (const date of ["2026-02-30", "2026-13-01"]) {
    p.events[0] = { kind: "权益", label: "权益", status: "recorded", end: date };
    assert.throws(() => parseProposal(JSON.stringify(p)), /MODEL_SCHEMA/);
  }
  p.events[0] = { kind: "权益", label: "权益", status: "recorded", date: "10-22", note: [] };
  assert.throws(() => parseProposal(JSON.stringify(p)), /MODEL_SCHEMA/);
});
test("partial date review remains evidence-gated and proof alignment cannot be guessed", () => {
  const r = {
    decision: "verified",
    reason: "",
    activities: [
      {
        proposal: proposal(),
        eventProofs: [{ quote: "10月22日活动", yearFromPublication: false }],
      },
    ],
  };
  const got = parseReview(JSON.stringify(r));
  assert.ok(
    checkReview({ ...item(), fullText: true }, got, []).some((x) => x.includes("没有可核实")),
  );
  r.activities[0].eventProofs = [];
  assert.throws(() => parseReview(JSON.stringify(r)), /MODEL_SCHEMA/);
});
test("one metered format correction is cached and never becomes an unbounded repair loop", async () => {
  const old = globalThis.fetch,
    ledger = new MemoryLedger(),
    cache = new Map(),
    requests = [];
  globalThis.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return Response.json({
      usage: { prompt_tokens: 100, completion_tokens: 30 },
      choices: [
        {
          finish_reason: "stop",
          message: {
            content:
              requests.length === 1
                ? "bad JSON"
                : JSON.stringify({ decision: "missing", reason: "缺少明确年份", activities: [] }),
          },
        },
      ],
    });
  };
  try {
    const api = new DeepSeekProvider(
      { read: async (k) => cache.get(k) || null, save: async (k, v) => cache.set(k, v) },
      { RBB_KEY: "synthetic", RBB_MODEL: "deepseek-flash" },
      ledger,
    );
    const result = await api.review({ ...item(), fullText: true }, []);
    assert.equal(result.decision, "missing");
    await api.review({ ...item(), fullText: true }, []);
    assert.equal(requests.length, 2);
    assert.equal(
      [...ledger.data.keys()].filter((k) => k.startsWith("provider-usage-events/")).length,
      2,
    );
    assert.match(requests[1].messages.at(-1).content, /不能补年份/);
    assert.equal(requests[1].messages.at(-2).content, "bad JSON");
    globalThis.fetch = async () =>
      Response.json({
        usage: { prompt_tokens: 100, completion_tokens: 30 },
        choices: [{ message: { content: "bad JSON" } }],
      });
    assert.equal(
      (await api.review({ ...item(), fullText: true, verification: { attempts: 2 } }, [])).decision,
      "missing",
    );
    await assert.rejects(
      api.review(
        { ...item(), body: "新的正文内容", fullText: true, verification: { attempts: 2 } },
        [],
      ),
      /MODEL_SCHEMA/,
    );
    assert.equal(
      [...ledger.data.keys()].filter((k) => k.startsWith("provider-usage-events/")).length,
      4,
    );
  } finally {
    globalThis.fetch = old;
  }
});
test("legacy blocked sources become evidence waiting without model calls, deleting data or resetting counters", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "blocked-queue-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner");
    await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0 });
    const run = await startRun(state, true);
    await state.save(
      "runs/" + run.id,
      {
        ...run,
        brandIds: [],
        backfillAt: new Date().toISOString(),
        repairSearches: 2,
        failures: 9,
      },
      run.version,
    );
    await state.save("items/" + item().id, item());
    await state.save("items/" + "d".repeat(32), {
      ...item(),
      id: "d".repeat(32),
      reviewer: "human",
    });
    const result = await tick(store, "owner", {
      json: async () => assert.fail(),
      review: async () => assert.fail(),
    });
    assert.equal(result.step, "evidence-wait");
    const got = await state.read("items/" + item().id);
    assert.equal(got.verification.state, "waiting");
    assert.equal(got.body, item().body);
    assert.equal(got.url, item().url);
    assert.match(got.reason, /SOURCE_BLOCKED/);
    assert.equal((await state.read("items/" + "d".repeat(32))).verification.state, "queued");
    assert.equal((await state.read("runs/" + dayKey())).failures, 9);
    assert.equal((await state.read("runs/" + dayKey())).analyses, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("unchanged XHS drafts use the inbox snapshot, while new captures enter the same tick exactly once", async () => {
  class Memory {
    completeListings = true;
    data = new Map();
    reads = [];
    async get(k) {
      this.reads.push(k);
      return structuredClone(this.data.get(k) ?? null);
    }
    async getMany(keys) {
      return Promise.all(keys.map((k) => this.get(k)));
    }
    async list(prefix) {
      return [...this.data.keys()].filter((k) => k.startsWith(prefix));
    }
    async put(k, v, fresh = false) {
      if (fresh && this.data.has(k)) throw Error("PRECONDITION_FAILED");
      this.data.set(k, structuredClone(v));
    }
  }
  const store = new Memory(),
    state = new CollectionStore(store, "owner"),
    repo = new BlobCaseRepository(store, "owner");
  await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0 });
  const run = await startRun(state, true);
  await state.save(
    "runs/" + run.id,
    { ...run, brandIds: [], backfillAt: new Date().toISOString() },
    run.version,
  );
  const originals = [];
  for (let k = 0; k < 13; k++) {
    const note = {
      account: "heytea",
      brand: "喜茶",
      url: "https://www.xiaohongshu.com/explore/" + String(k).padStart(24, "0"),
      title: "喜茶赠杯",
      body: "喜茶赠杯，10月22日活动。",
      images: [],
      publishedAt: null,
      capturedAt: new Date().toISOString(),
    };
    await repo.putJob({
      id: "xhs-" + k,
      status: "ready",
      createdAt: note.capturedAt,
      draft: { title: note.title },
      evidence: { xhs: note },
    });
    if (k < 12) {
      const old = {
        ...item(),
        id: digest(note.url).slice(0, 32),
        url: note.url,
        status: "excluded",
        reviewer: "human",
        body: "原有正文必须保留",
        fullText: true,
      };
      originals.push(await state.save("items/" + old.id, old));
    }
  }
  store.reads = [];
  let calls = 0;
  await tick(store, "owner", {
    document: async (n) => ({ body: n.body, images: [] }),
    analyze: async () => {
      calls++;
      return parseProposal(
        JSON.stringify({ ...proposal(), calendar: false, category: "business" }),
      );
    },
  });
  const reads = [...store.reads];
  assert.equal(calls, 1);
  for (const old of originals) {
    assert.equal(reads.includes(state.root + "items/" + old.id + "/head.json"), false);
    assert.deepEqual(await state.read("items/" + old.id), old);
  }
  assert.equal((await state.list("items")).length, 13);
  assert.equal((await repo.job("xhs-12")).status, "ready");
  assert.equal((await state.read("runs/" + run.id)).analyses, 1);
});

test("misnested review metadata lifts without altering quotes; conflicting copies and count mismatch still reject", () => {
  const p = proposal();
  p.events[0].date = "2026-10-22";
  const proofs = [{ quote: "原文日期，不得改写", yearFromPublication: false }];
  const raw = {
    decision: "verified",
    reason: "",
    activities: [{ proposal: { ...p, eventProofs: proofs, fieldProofs: { ip: [] } } }],
  };
  const r = parseReview(JSON.stringify(raw));
  assert.deepEqual(r.activities[0].eventProofs, proofs);
  assert.equal("eventProofs" in r.activities[0].proposal, false);
  raw.activities[0].eventProofs = [{ quote: "不同内容", yearFromPublication: false }];
  assert.throws(() => parseReview(JSON.stringify(raw)), /MODEL_SCHEMA/);
  delete raw.activities[0].eventProofs;
  raw.activities[0].proposal.eventProofs.push({
    quote: "额外年份说明",
    yearFromPublication: false,
  });
  assert.throws(() => parseReview(JSON.stringify(raw)), /MODEL_SCHEMA/);
  const issues = modelShapeIssues(JSON.stringify(raw));
  assert.ok(issues.some((x) => x.includes("与proposal同级")));
  assert.ok(issues.some((x) => x.includes("有2项") && x.includes("只有1项")));
});
test("format correction receives exact nesting/count diagnostics instead of repeating the same vague request", async () => {
  const old = globalThis.fetch,
    ledger = new MemoryLedger(),
    cache = new Map(),
    requests = [];
  const p = proposal();
  p.eventProofs = [
    { quote: "第一段", yearFromPublication: false },
    { quote: "第二段", yearFromPublication: false },
  ];
  const bad = JSON.stringify({ decision: "verified", reason: "", activities: [{ proposal: p }] });
  globalThis.fetch = async (_url, init) => {
    const request = JSON.parse(init.body);
    requests.push(request);
    const prompt = request.messages.at(-1).content;
    return Response.json({
      usage: { prompt_tokens: 100, completion_tokens: 30 },
      choices: [
        {
          message: {
            content:
              prompt.includes("有2项") && prompt.includes("只有1项")
                ? JSON.stringify({
                    decision: "missing",
                    reason: "活动日期缺少证据",
                    activities: [],
                  })
                : bad,
          },
        },
      ],
    });
  };
  try {
    const api = new DeepSeekProvider(
      { read: async (k) => cache.get(k) || null, save: async (k, v) => cache.set(k, v) },
      { RBB_KEY: "synthetic", RBB_MODEL: "deepseek-flash" },
      ledger,
    );
    assert.equal((await api.review({ ...item(), fullText: true }, [])).decision, "missing");
    assert.equal(requests.length, 2);
    assert.equal(
      [...ledger.data.keys()].filter((k) => k.startsWith("provider-usage-events/")).length,
      2,
    );
  } finally {
    globalThis.fetch = old;
  }
});

test("empty website footer is missing source evidence, not industry news; genuine sourced news stays separate", () => {
  const p = parseProposal(
    JSON.stringify({
      ...proposal(),
      title: "",
      calendar: false,
      category: "insight",
      quotes: { title: "", date: "", detail: "" },
      events: [],
    }),
  );
  assert.equal(
    assess({ ...item(), fullText: true, title: "undefined", body: "网站备案及版权页脚" }, p, [])
      .state,
    "review",
  );
  const good = parseProposal(
    JSON.stringify({ ...proposal(), calendar: false, category: "business" }),
  );
  assert.equal(assess({ ...item(), fullText: true }, good, []).state, "industry");
});
test("legacy empty industry capture moves to evidence waiting without loss or paid analysis", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "empty-news-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner");
    await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0 });
    const run = await startRun(state, true);
    await state.save(
      "runs/" + run.id,
      { ...run, brandIds: [], backfillAt: new Date().toISOString(), failures: 17 },
      run.version,
    );
    const n = {
      ...item(),
      status: "industry",
      fullText: true,
      body: "原始页脚内容",
      proposal: parseProposal(
        JSON.stringify({
          ...proposal(),
          title: "",
          calendar: false,
          category: "insight",
          quotes: { title: "", date: "", detail: "" },
          events: [],
        }),
      ),
    };
    await state.save("items/" + n.id, n);
    await state.save("items/" + "f".repeat(32), { ...n, id: "f".repeat(32), reviewer: "human" });
    const result = await tick(store, "owner", { analyze: async () => assert.fail() });
    assert.equal(result.step, "evidence-wait");
    const got = await state.read("items/" + n.id);
    assert.equal(got.verification.state, "waiting");
    assert.equal(got.fullText, false);
    assert.equal(got.body, n.body);
    assert.equal((await state.read("items/" + "f".repeat(32))).status, "industry");
    assert.equal((await state.read("runs/" + run.id)).failures, 17);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("verified marketing intent supplies only its redundant calendar flag; independent evidence still rejects unknown dates", () => {
  const p = proposal();
  delete p.calendar;
  const r = {
    decision: "verified",
    reason: "",
    activities: [
      { proposal: p, eventProofs: [{ quote: "10月22日活动", yearFromPublication: false }] },
    ],
  };
  assert.throws(() => parseProposal(JSON.stringify(p)), /MODEL_SCHEMA/);
  const got = parseReview(JSON.stringify(r));
  assert.equal(got.activities[0].proposal.calendar, true);
  assert.ok(
    checkReview({ ...item(), fullText: true }, got, []).some((x) => x.includes("没有可核实")),
  );
  for (const decision of ["missing", "industry"])
    assert.throws(() => parseReview(JSON.stringify({ ...r, decision })), /MODEL_SCHEMA/);
  r.activities[0].proposal.category = "business";
  assert.throws(() => parseReview(JSON.stringify(r)), /MODEL_SCHEMA/);
  r.activities[0].proposal.category = "campaigns";
  r.activities[0].proposal.calendar = false;
  assert.equal(parseReview(JSON.stringify(r)).activities[0].proposal.calendar, false);
});
test("repair diagnostics name missing required fields rather than repeating a generic format instruction", () => {
  const p = proposal();
  delete p.calendar;
  delete p.events[0].status;
  const issues = modelShapeIssues(JSON.stringify(p));
  assert.ok(issues.some((x) => x.includes(".calendar缺少必填布尔值")));
  assert.ok(issues.some((x) => x.includes(".status缺少")));
});

test("one repeated trailing closer recovers exact fields and evidence, without dropping ambiguous internal content", () => {
  const p = proposal();
  p.events[0].date = "2026-10-22";
  const r = {
    decision: "verified",
    reason: "原文 😀 } ] 不改写",
    activities: [
      {
        proposal: p,
        eventProofs: [{ quote: "2026年10月22日活动 😀", yearFromPublication: false }],
        relationReason: "",
        targetId: "",
      },
    ],
  };
  const raw = JSON.stringify(r);
  assert.deepEqual(parseReview(raw.slice(0, -2) + "}" + raw.slice(-2)), parseReview(raw));
  assert.deepEqual(modelJson('{"x":[{"q":"原文"}}]}'), { x: [{ q: "原文" }] });
  for (const bad of [
    '{"x":[{"q":"原文"}}],"other":1}',
    '{"x":[{"q":"原文"}}]},"extra":1',
    '{"x":[{"q":"原文"}}],"y":"unfinished',
  ])
    assert.throws(() => modelJson(bad), /MODEL_SCHEMA/);
});

test("old blocked records without verification stop appearing runnable while human and conflict states stay intact", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legacy-state-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner");
    await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0 });
    const run = await startRun(state, true);
    await state.save(
      "runs/" + run.id,
      { ...run, brandIds: [], backfillAt: new Date().toISOString(), failures: 37 },
      run.version,
    );
    const old = { ...item(), verification: undefined };
    await state.save("items/" + old.id, old);
    const protectedItems = [
      { ...old, id: "d".repeat(32), reviewer: "human" },
      { ...old, id: "e".repeat(32), verification: { state: "conflict", attempts: 2 } },
      {
        ...old,
        id: "f".repeat(32),
        verification: { state: "waiting", attempts: 1, nextAt: "2099-01-01T00:00:00Z" },
      },
    ];
    for (const n of protectedItems) await state.save("items/" + n.id, n);
    const before = await Promise.all(protectedItems.map((n) => state.read("items/" + n.id)));
    const result = await tick(store, "owner", {
      review: async () => assert.fail(),
      analyze: async () => assert.fail(),
    });
    assert.equal(result.step, "evidence-wait");
    assert.equal(result.count, 1);
    const got = await state.read("items/" + old.id);
    assert.equal(got.verification.state, "waiting");
    assert.equal(got.body, old.body);
    assert.equal(got.attempts, old.attempts);
    assert.equal(got.fullText, false);
    assert.match(got.reason, /SOURCE_BLOCKED/);
    assert.deepEqual(
      await Promise.all(protectedItems.map((n) => state.read("items/" + n.id))),
      before,
    );
    assert.equal((await state.read("runs/" + run.id)).failures, 37);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
