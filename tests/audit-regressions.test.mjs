import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { databaseKey } from "../lib/archive/cloudbase-store.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { readSharingPolicy, saveSharingPolicy } from "../lib/archive/sharing.ts";
import { linkPlan, readCasePlan, newCaseFromPlan } from "../lib/archive/briefs.ts";
import { importItem } from "../lib/collection/import.ts";
import { checkReview } from "../lib/collection/review.ts";
import { activityContent } from "../lib/archive/activity-view.ts";
import { buildMonthWorkbook } from "../lib/archive/month-export-workbook.ts";
import { normalizePublicUrl, collectPublicResearch } from "../app/api/research/search-provider.ts";
import { assertSupportedRaster } from "../lib/archive/raster.ts";
import { scheduledCollectionState } from "../lib/ops/schedule.ts";
import { collectionKey, OPS_ROOT } from "../lib/ops/status.ts";

// Blob overwrites even when onlyIfNew is requested. Only routed database keys CAS.
export class ProductionMemory {
  data = new Map();
  async get(k) {
    return structuredClone(this.data.get(k) ?? null);
  }
  async list(p) {
    return [...this.data.keys()].filter((k) => k.startsWith(p)).sort();
  }
  async put(k, v, only) {
    if (databaseKey(k) && only && this.data.has(k)) throw Error("PRECONDITION_FAILED");
    this.data.set(k, structuredClone(v));
  }
}
const input = { category: "其他", type: "新品", start: "2026-11-01", dateBasis: "官宣" };
const entry = (id, owner) => ({
  id,
  createdAt: "2026-11-01",
  brand: "喜茶",
  campaignName: owner,
  overallConfidence: "low",
  form: { brand: "喜茶", project: owner },
  result: { privateContent: owner },
});

test("actual collector output survives detail and an Excel serialize/read round trip", async () => {
  const store = new ProductionMemory(),
    repo = new BlobCaseRepository(store, "owner");
  await repo.putBrand({
    id: "heytea",
    name: "喜茶",
    aliases: [],
    category: "果茶",
    createdAt: "2026-11-01",
    updatedAt: "2026-11-01",
  });
  const text = "喜茶南瓜新品于2026年11月1日上线，全国门店，买一送一，限定纸杯。";
  const item = {
    id: "a".repeat(32),
    brand: "heytea",
    title: "喜茶南瓜新品",
    body: text,
    fullText: true,
    sourceName: "品牌公告",
    sourceId: "search-heytea",
    url: "https://example.com/news",
    sourcePublishedAt: "2026-11-01",
    publishedAt: "2026-11-01",
    capturedAt: "2026-11-01",
    images: [],
  };
  const proposal = {
    brand: "heytea",
    title: "南瓜新品",
    theme: "南瓜新品",
    category: "new-products",
    product: "南瓜新品",
    mechanic: "买一送一",
    scope: "全国门店",
    packaging: "限定纸杯",
    merch: "",
    ip: "",
    calendar: true,
    reason: "原文",
    quotes: { title: "喜茶南瓜新品", date: "2026年11月1日上线", detail: text },
    events: [{ kind: "上新", label: "新品上线", date: "2026-11-01", status: "recorded", note: "" }],
  };
  const record = await importItem(repo, "owner", item, proposal, "human");
  const view = activityContent(record);
  assert.equal(view.product.text, "南瓜新品");
  assert.equal(view.mechanic.text, "买一送一");
  assert.equal(view.scope.text, "全国门店");
  assert.equal(view.packaging.text, "限定纸杯");
  const { workbook } = await buildMonthWorkbook(
    [record],
    { month: "2026-11", showReports: false, label: "喜茶" },
    async () => null,
  );
  const copy = new ExcelJS.Workbook();
  await copy.xlsx.load(await workbook.xlsx.writeBuffer());
  assert.equal(copy.getWorksheet("案例总览").getCell("E6").value, "南瓜新品");
  assert.match(copy.getWorksheet("案例总览").getCell("G6").value, /买一送一/);
});
test("legacy policy remains readable; concurrent revocation cannot be overwritten on Blob", async () => {
  const store = new ProductionMemory();
  const old = { ownerId: "owner", selection: "all", caseIds: [], editorIds: ["a"], version: 7 };
  await store.put("archive-access-v1/versions/0000000007.json", old);
  assert.equal((await readSharingPolicy(store)).version, 7);
  const results = await Promise.allSettled([
    saveSharingPolicy(store, { id: "owner", admin: true }, { ...old, editorIds: [] }, 7),
    saveSharingPolicy(store, { id: "owner", admin: true }, { ...old, editorIds: ["a", "b"] }, 7),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.deepEqual((await readSharingPolicy(store)).editorIds, []);
  assert.equal((await store.get("archive-access-v1/versions/0000000007.json")).editorIds[0], "a");
});
test("identical client plan IDs are private across authors and cases, including same-case links", async () => {
  const store = new ProductionMemory(),
    repo = new BlobCaseRepository(store, "owner");
  let a = await linkPlan(repo, "owner", entry("same", "A"), { newCase: input, planOwnerId: "a" });
  const b = await linkPlan(repo, "owner", entry("same", "B"), { newCase: input, planOwnerId: "b" });
  assert.notEqual(a.id, b.id);
  a = await linkPlan(repo, "owner", entry("same", "B"), { caseId: a.id, planOwnerId: "b" });
  assert.equal(a.briefs.length, 2);
  assert.equal((await readCasePlan(repo, a.id, "same", "a")).result.privateContent, "A");
  assert.equal((await readCasePlan(repo, a.id, "same", "b")).result.privateContent, "B");
  await assert.rejects(readCasePlan(repo, b.id, "same", "a"), /NOT_FOUND/);
  await assert.rejects(
    linkPlan(repo, "owner", entry("same", "changed"), { caseId: b.id, planOwnerId: "a" }),
    /PRECONDITION_FAILED/,
  );
});
test("ambiguous legacy plan snapshots fail closed; an unambiguous old plan still reads", async () => {
  const store = new ProductionMemory(),
    repo = new BlobCaseRepository(store, "owner");
  let a = await repo.save(
    { ...newCaseFromPlan(entry("a", "A"), input, "owner"), briefs: [{ id: "old", ownerId: "a" }] },
    0,
    "seed",
  );
  await store.put(repo.root + "plans/old.json", entry("old", "A"));
  assert.equal((await readCasePlan(repo, a.id, "old", "a")).result.privateContent, "A");
  a = await repo.save(
    { ...a, briefs: [...a.briefs, { id: "old", ownerId: "b" }] },
    a.version,
    "other",
  );
  await assert.rejects(readCasePlan(repo, a.id, "old", "a"), /PLAN_SNAPSHOT_CONFLICT/);
});
test("a v2 author with the same ID cannot invalidate or replace a legacy author snapshot", async () => {
  const store = new ProductionMemory(),
    repo = new BlobCaseRepository(store, "owner");
  const a = await repo.save(
    { ...newCaseFromPlan(entry("a", "A"), input, "owner"), briefs: [{ id: "old", ownerId: "a" }] },
    0,
    "seed",
  );
  await store.put(repo.root + "plans/old.json", entry("old", "A"));
  const b = await linkPlan(repo, "owner", entry("old", "B"), { newCase: input, planOwnerId: "b" });
  assert.equal((await readCasePlan(repo, a.id, "old", "a")).result.privateContent, "A");
  assert.equal((await readCasePlan(repo, b.id, "old", "b")).result.privateContent, "B");
  await assert.rejects(
    linkPlan(repo, "owner", entry("old", "changed"), { caseId: b.id, planOwnerId: "a" }),
    /PLAN_SNAPSHOT_CONFLICT/,
  );
  await linkPlan(repo, "owner", entry("old", "A"), { caseId: b.id, planOwnerId: "a" });
  assert.equal((await readCasePlan(repo, a.id, "old", "a")).result.privateContent, "A");
});
test("another brand in activity evidence cannot borrow the target brand from the article", () => {
  const body = "喜茶公告。2026年11月1日，奈雪的茶推出南瓜新品活动。";
  const n = {
    brand: "heytea",
    title: "多品牌合集",
    body,
    fullText: true,
    sourceId: "search-heytea",
    url: "https://example.com",
    sourcePublishedAt: "2026-11-02",
  };
  const p = {
    brand: "heytea",
    title: "南瓜新品",
    theme: "",
    category: "new-products",
    product: "南瓜新品",
    mechanic: "",
    scope: "",
    packaging: "",
    merch: "",
    ip: "",
    calendar: true,
    reason: "",
    quotes: {
      title: "南瓜新品",
      date: "2026年11月1日，奈雪的茶推出南瓜新品活动",
      detail: "奈雪的茶推出南瓜新品活动",
    },
    events: [{ kind: "上新", label: "南瓜新品", date: "2026-11-01", status: "recorded", note: "" }],
  };
  const r = {
    decision: "verified",
    activities: [
      {
        proposal: p,
        eventProofs: [{ quote: p.quotes.date, yearFromPublication: false }],
        relationReason: "",
      },
    ],
  };
  assert.ok(checkReview(n, r, []).some((e) => e.includes("其他品牌")));
  r.activities[0].eventProofs[0].quote = body;
  assert.ok(checkReview(n, r, []).some((e) => e.includes("其他品牌")));
  n.body = body.replace("公告。", "公告，");
  r.activities[0].eventProofs[0].quote = n.body;
  assert.ok(checkReview(n, r, []).some((e) => e.includes("其他品牌")));
});
test("private IPv6 and special ranges cannot reach the research page reader", async () => {
  for (const url of [
    "https://[fc00::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://intranet.local/",
    "https://100.64.0.1/",
    "https://user:pass@example.com/",
  ])
    assert.equal(normalizePublicUrl(url), "");
  const old = process.env.RBB_SEARCH_KEY;
  process.env.RBB_SEARCH_KEY = "fixture";
  try {
    let calls = 0;
    const result = await collectPublicResearch({
      brand: "test",
      project: "test",
      fetchImpl: async (url) =>
        String(url).includes("tavily")
          ? Response.json({ results: [] })
          : new Response(
              '<div class="result "><a class="result__a" href="https://[fc00::1]/private">test</a></div>',
            ),
      readPage: async () => {
        calls++;
        throw Error("MUST_NOT_RUN");
      },
    });
    assert.equal(calls, 0);
    assert.equal(result.sources.length, 0);
  } finally {
    if (old === undefined) delete process.env.RBB_SEARCH_KEY;
    else process.env.RBB_SEARCH_KEY = old;
  }
});
test("SVG and HEIF bytes are rejected before native decoding even with a raster MIME", () => {
  for (const content of ['<svg xmlns="http://www.w3.org/2000/svg"/>', "\x00\x00\x00\x18ftypheic"])
    assert.throws(() => assertSupportedRaster(Buffer.from(content)), /INVALID_IMAGE/);
  assert.doesNotThrow(() => assertSupportedRaster(Uint8Array.from([255, 216, 255, 224])));
});
test("scheduled compensation gates finished/future work with small state objects and revives due/error runs", async () => {
  const store = new ProductionMemory(),
    now = Date.parse("2026-11-05T05:00:00Z"),
    date = "2026-11-05";
  assert.equal((await scheduledCollectionState(store, now)).state, "queued");
  await store.put(collectionKey(date), {
    date,
    state: "running",
    at: new Date(now - 1000).toISOString(),
  });
  await store.put(OPS_ROOT + "attempt.json", {
    date,
    state: "waiting",
    at: new Date(now).toISOString(),
    until: new Date(now + 600000).toISOString(),
  });
  assert.equal((await scheduledCollectionState(store, now)).state, "waiting");
  assert.equal((await scheduledCollectionState(store, now + 600001)).state, "queued");
  await store.put(collectionKey(date), {
    date,
    state: "partial",
    finishedAt: new Date(now).toISOString(),
    at: new Date(now).toISOString(),
  });
  assert.equal((await scheduledCollectionState(store, now)).state, "partial");
});
