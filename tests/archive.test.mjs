import assert from "node:assert/strict";
import test from "node:test";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { reserveQuota, refundQuota } from "../lib/archive/quota.ts";
import {
  checkQuotes,
  deriveStage,
  hitRate,
  matching,
  calendarLanes,
  clashes,
  validateDraft,
  recentMonths,
} from "../lib/archive/domain.ts";
import { checkUrl, isPublicAddress, fetchPublicText } from "../lib/archive/safe-fetch.ts";
class Memory {
  data = new Map();
  failAfterWrite = false;
  async get(k) {
    return structuredClone(this.data.get(k) || null);
  }
  async put(k, v, newOnly = false) {
    if (newOnly && this.data.has(k)) throw new Error("PRECONDITION_FAILED");
    this.data.set(k, structuredClone(v));
    if (this.failAfterWrite) {
      this.failAfterWrite = false;
      throw new Error("LOST_RESPONSE");
    }
  }
  async list(p) {
    return [...this.data.keys()].filter((k) => k.startsWith(p));
  }
  async binaryGet() {
    return null;
  }
  async binaryPut() {}
}
const evidence = [{ id: "e1", verbatim: ["双杯套餐得限定杯套"] }];
const facts = [
  {
    id: "f1",
    value: "双杯套餐得限定杯套",
    evidenceIds: ["e1"],
    confirmedBy: "u",
  },
];
const base = () => ({
  id: "case-a",
  brandId: "b1",
  brandName: "柠野",
  category: "柠檬茶",
  type: "联名",
  title: "星渊旅团",
  start: "2026-09-05",
  end: "2026-09-20",
  dateBasis: "官宣",
  merch: [],
  platforms: [],
  ownerId: "u",
  createdAt: "2026-09-01",
  updatedAt: "2026-09-01",
  stage: 0,
  evidenceCount: 0,
  version: 0,
  requestId: "r",
  evidence: [],
  facts: [],
  runs: [],
  signal: { reportPublished: false },
});
const inference = (quote = "双杯套餐") => ({
  id: "i",
  caseId: "case-a",
  runId: "run",
  question: "目标",
  answer: "待验证",
  tier: 1,
  factIds: ["f1"],
  quoteChecks: [{ factId: "f1", quote, matched: true }],
});
test("archive retries a write whose success response was lost without duplicate records", async () => {
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "u");
  store.failAfterWrite = true;
  const first = await repo.save(base(), 0, "req1");
  const retry = await repo.save(base(), 0, "req1");
  assert.equal(first.version, 1);
  assert.equal(retry.version, 1);
  assert.equal((await repo.list()).length, 1);
  assert.equal((await store.list("archive-v1/u/cases/")).length, 1);
});
test("archive rejects simultaneous stale updates and preserves winning version", async () => {
  const repo = new BlobCaseRepository(new Memory(), "u");
  const c = await repo.save(base(), 0, "create");
  const writes = await Promise.allSettled([
    repo.save({ ...c, title: "first" }, 1, "one"),
    repo.save({ ...c, title: "second" }, 1, "two"),
  ]);
  assert.equal(writes.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(writes.filter((r) => r.status === "rejected")[0].reason.message, "VERSION_CONFLICT");
  assert.equal((await repo.get(c.id)).version, 2);
  assert.equal((await repo.list())[0].version, 2);
});
test("archive namespaces isolate two accounts including preferences and jobs", async () => {
  const store = new Memory(),
    a = new BlobCaseRepository(store, "a"),
    b = new BlobCaseRepository(store, "b");
  await a.save(base(), 0, "create");
  assert.equal(await b.get("case-a"), null);
  assert.deepEqual(await b.list(), []);
  await assert.rejects(b.setPreferences(["case-a"]), /NOT_FOUND/);
});
test("archive indexes can rebuild after cache loss", async () => {
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "u");
  await repo.save(base(), 0, "create");
  for (const k of await store.list("archive-v1/u/index/")) store.data.delete(k);
  assert.deepEqual(await repo.list(), []);
  assert.equal(await repo.rebuild(), 1);
  assert.equal((await repo.list()).length, 1);
});
test("quota counts parallel reservations atomically and refunds only once", async () => {
  const store = new Memory();
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) => reserveQuota(store, "q", "r" + i, 5)),
  );
  assert.equal(results.filter((x) => x.allowed).length, 5);
  await refundQuota(store, "q", "r0");
  await refundQuota(store, "q", "r0");
  assert.equal((await store.list("q/refunds/")).length, 1);
  assert.equal((await reserveQuota(store, "q", "extra", 5)).allowed, true);
  assert.equal((await reserveQuota(store, "q", "overflow", 5)).allowed, false);
});
test("quota recovers own reservation after a lost response; foreign 412 does not count as success", async () => {
  const store = new Memory();
  store.failAfterWrite = true;
  assert.equal((await reserveQuota(store, "q", "same", 1)).allowed, true);
  assert.equal((await reserveQuota(store, "q", "same", 1)).allowed, true);
  assert.equal((await reserveQuota(store, "q", "different", 1)).allowed, false);
  await refundQuota(store, "q", "missing");
  assert.equal((await store.list("q/refunds/")).length, 0);
});
test("quote mismatch, missing fact, unconfirmed fact and empty quotes downgrade to speculation", () => {
  for (const row of [
    inference("不存在的原文"),
    { ...inference(), factIds: ["foreign"] },
    { ...inference(), quoteChecks: [] },
    inference(""),
  ])
    assert.equal(checkQuotes([row], facts, evidence)[0].tier, 3);
  assert.equal(
    checkQuotes(
      [inference()],
      facts.map((f) => ({ ...f, confirmedBy: undefined })),
      evidence,
    )[0].tier,
    3,
  );
  assert.equal(checkQuotes([inference("双 杯 套 餐")], facts, evidence)[0].tier, 1);
});
test("only linked evidence may substantiate an inference", () => {
  const row = inference("外部原文");
  assert.equal(
    checkQuotes([row], facts, [...evidence, { id: "other", verbatim: ["外部原文"] }])[0].tier,
    3,
  );
});
test("stages use confirmed facts, successful runs and complete latest review", () => {
  const c = base();
  assert.equal(deriveStage(c), 0);
  c.evidence = [1, 2, 3];
  c.facts = [{ confirmedBy: "u" }, { confirmedBy: "u" }, { confirmedBy: "u" }];
  assert.equal(deriveStage(c), 1);
  c.runs = [{ inferences: [inference()] }];
  assert.equal(deriveStage(c), 2);
  c.runs[0].inferences[0].verdict = "无从得知";
  assert.equal(deriveStage(c), 3);
  c.runs.push({ inferences: [inference()] });
  assert.equal(deriveStage(c), 2);
});
test("hit rates exclude unknown verdicts and never show fewer than five observations", () => {
  let rows = Array.from({ length: 4 }, () => ({
    ...inference(),
    verdict: "证实",
  }));
  assert.equal(hitRate(rows, 1).rate, null);
  rows.push({ ...inference(), verdict: "无从得知" });
  assert.equal(hitRate(rows, 1).count, 4);
  rows.push({ ...inference(), verdict: "证伪" });
  assert.equal(hitRate(rows, 1).rate, 0.8);
});
test("ten constructed merge examples find matching case in top three including aliases", () => {
  const brand = { id: "b1", name: "柠野", aliases: ["NINGYE"] };
  for (let i = 0; i < 10; i++) {
    const c = {
      ...base(),
      id: "c" + i,
      ip: { name: "星渊旅团", kind: "游戏" },
    };
    const draft = {
      brand: i % 2 ? "NINGYE" : "柠野",
      type: "联名",
      title: i % 3 ? "星渊旅团联名" : "新活动",
      ip: i % 3 ? "" : "星渊旅团",
      observedAt: "2026-09-09",
    };
    const results = matching(
      draft,
      [c, { ...c, id: "noise", brandName: "other", brandId: "other" }],
      [brand],
    );
    assert.equal(results[0].id, c.id);
  }
});
test("calendar overlap layers are stable, reuse free lanes and exclude same brand clashes", () => {
  const a = base(),
    b = { ...base(), id: "b", start: "2026-09-10" },
    c = { ...base(), id: "c", start: "2026-10-01" };
  assert.deepEqual(
    calendarLanes([c, b, a]).map((r) => r.lane),
    [0, 1, 0],
  );
  assert.equal(clashes({ ...a, ip: { kind: "游戏" } }, { ...b, ip: { kind: "游戏" } }), false);
  assert.equal(
    clashes({ ...a, ip: { kind: "游戏" } }, { ...b, brandId: "different", ip: { kind: "游戏" } }),
    true,
  );
  assert.equal(recentMonths(new Date("2026-01-05"))[0], "2025-02");
});
test("SSRF rejects loopback, private, mapped IPv6, alternative numeric notation and unsafe schemes", async () => {
  for (const url of [
    "http://127.0.0.1",
    "http://2130706433",
    "http://0x7f000001",
    "http://127.1",
    "http://10.0.0.1",
    "http://169.254.169.254",
    "http://[::1]",
    "http://[::ffff:127.0.0.1]",
    "ftp://example.com",
    "http://u:p@example.com",
    "http://example.com:8080",
    "http://localhost",
  ])
    assert.throws(() => checkUrl(url), /INVALID_URL/);
  for (const ip of [
    "172.16.0.1",
    "192.168.1.1",
    "100.64.1.1",
    "fe80::1",
    "fc00::1",
    "2001:db8::1",
    "0.0.0.0",
  ])
    assert.equal(isPublicAddress(ip), false);
  assert.equal(isPublicAddress("1.1.1.1"), true);
  await assert.rejects(fetchPublicText("http://127.0.0.1"), /INVALID_URL/);
});
test("field schema rejects invalid dates instead of inventing a date", () => {
  const d = {
    brand: "测试",
    title: "新品",
    category: "奶茶",
    type: "新品",
    source: "公告",
    dateBasis: "首见",
    start: "2026-02-30",
    observedAt: "2026-02-01",
  };
  assert.throws(() => validateDraft(d), /INVALID_FIELDS/);
  assert.equal(validateDraft({ ...d, start: "2026-02-01" }).start, "2026-02-01");
  assert.throws(() => validateDraft({ ...d, start: "", observedAt: "" }), /INVALID_FIELDS/);
});
test("QA-05 only linked edits require review and no previous verdict is erased", () => {
  const reviewed = {
    ...inference(),
    verdict: "证伪",
    verdictNote: "原备注",
    verdictAt: "2026-01-02",
  };
  const other = { ...reviewed, factIds: [], quoteChecks: [] };
  const rows = checkQuotes([reviewed, other], [], evidence, "f1");
  assert.deepEqual(rows[1], other);
  assert.equal(rows[0].needsReview, true);
  assert.equal(rows[0].verdictNote, reviewed.verdictNote);
  assert.equal(rows[0].verdictAt, reviewed.verdictAt);
  assert.equal(deriveStage({ ...base(), runs: [{ inferences: rows }] }), 2);
  assert.deepEqual(checkQuotes([reviewed], facts, evidence, "unrelated"), [reviewed]);
  assert.equal(checkQuotes([reviewed], facts, [])[0].quoteChecks[0].origin, "fact");
  assert.equal(checkQuotes([reviewed], facts, evidence)[0].quoteChecks[0].origin, "material");
});
test("PRD-01 confirmed terms supersede stale fields and old versions stay immutable", async () => {
  const s = new Memory(),
    repo = new BlobCaseRepository(s, "u");
  const original = await repo.save(
    {
      ...base(),
      mechanic: "首日买一送一",
      threshold: "满29元",
      facts: [
        { ...facts[0], key: "机制", value: "首日买一送一" },
        { ...facts[0], id: "t", key: "门槛", value: "满29元" },
      ],
    },
    0,
    "old",
  );
  const current = await repo.save(
    {
      ...original,
      facts: original.facts.map((f, i) => ({ ...f, value: i ? "满39元" : "第二杯半价" })),
    },
    1,
    "new",
  );
  assert.equal(current.threshold, "满39元");
  assert.equal((await repo.list())[0].mechanic, "第二杯半价");
  assert.equal((await repo.get(original.id)).threshold, "满39元");
  assert.equal(
    (await s.get(repo.root + "cases/case-a/versions/0000000001.json")).threshold,
    "满29元",
  );
});
test("PRD-05 repeated single source cannot justify highest confidence", async () => {
  const { gradeNewInference } = await import("../lib/archive/domain.ts");
  const row = inference();
  assert.equal(gradeNewInference([row], facts, evidence)[0].tier, 2);
  const second = { ...facts[0], id: "f2", evidenceIds: ["e2"] };
  const both = {
    ...row,
    factIds: ["f1", "f2"],
    quoteChecks: [...row.quoteChecks, { ...row.quoteChecks[0], factId: "f2" }],
  };
  const grade = (sha) =>
    gradeNewInference(
      [both],
      [...facts, second],
      [
        { ...evidence[0], sha256: "a" },
        { ...evidence[0], id: "e2", sha256: sha },
      ],
    )[0].tier;
  assert.equal(grade("a"), 2);
  assert.equal(grade("b"), 1);
  assert.equal(gradeNewInference([{ ...row, factIds: [] }], facts, evidence)[0].tier, 3);
});
test("BE-03 a fresh slot skips occupied writes and batches duplicate lookups", async () => {
  const store = new Memory();
  let writes = 0,
    reads = 0;
  const put = store.put.bind(store);
  store.put = (...args) => {
    writes++;
    return put(...args);
  };
  store.getMany = async (keys) => {
    reads++;
    return keys.map((k) => store.data.get(k));
  };
  for (let i = 0; i < 80; i++) assert.ok((await reserveQuota(store, "q", "r" + i, 80)).allowed);
  assert.ok((await reserveQuota(store, "q", "r5", 80)).allowed);
  assert.equal(writes, 80);
  assert.equal(reads, 81);
});
test("configured cabinet names converge in either order without fuzzy historical merges", async () => {
  const { resolveCabinet } = await import("../lib/archive/domain.ts");
  const first = resolveCabinet(" LINLEE ", []);
  assert.equal(first.name, "林里");
  assert.equal(resolveCabinet("林里", []).name, first.name);
  const old = { name: "LINLEE", aliases: [], id: "legacy" };
  assert.equal(resolveCabinet("林里", [old]).known, old);
  assert.equal(resolveCabinet("竹林里", [old]).known, undefined);
  assert.throws(
    () => resolveCabinet("林里手打柠檬茶", [old, { ...old, name: "林里", id: "other" }]),
    /AMBIGUOUS_BRAND/,
  );
});
test("search round trip preserves filters and never follows a supplied destination", async () => {
  const { archiveSearchUrl, readSearch } = await import("../lib/archive/search-state.ts");
  const href = archiveSearchUrl(" 林里 & 桂花 ", "新品", "sample");
  const state = readSearch(new URL(href, "https://example.test").searchParams);
  assert.deepEqual(state, { query: "林里 & 桂花", type: "新品" });
  assert.equal(archiveSearchUrl("", "//untrusted"), "/ask");
});
