import test from "node:test";
import assert from "node:assert/strict";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { linkPlan, newCaseFromPlan, readCasePlan } from "../lib/archive/briefs.ts";
import { caseToBriefForm, caseEvidenceFingerprint } from "../lib/archive/workbench.ts";
class Memory {
  data = new Map();
  failAfterPlan = false;
  async get(k) {
    return structuredClone(this.data.get(k) || null);
  }
  async put(k, v, only) {
    if (only && this.data.has(k)) throw Error("PRECONDITION_FAILED");
    this.data.set(k, structuredClone(v));
    if (this.failAfterPlan && k.includes("/plans/")) {
      this.failAfterPlan = false;
      throw Error("LOST_RESPONSE");
    }
  }
  async list(p) {
    return [...this.data.keys()].filter((k) => k.startsWith(p));
  }
}
const plan = (id = "history-1") => ({
  id,
  createdAt: "2026-09-20T03:00:00Z",
  brand: "虚构品牌",
  campaignName: "虚构秋季联名",
  overallConfidence: "low",
  form: { brand: "虚构品牌", project: "虚构秋季联名", mechanism: "来源 A：双杯赠杯套" },
  result: { executive_summary: "推测，以新增客群为目的，未有转化证据。" },
});
const input = { category: "柠檬茶", type: "联名", start: "2026-09-18", dateBasis: "官宣" };
test("case handoff includes only confirmed facts with provenance, not model inferences", () => {
  const c = newCaseFromPlan(plan(), input, "u");
  c.evidence = [
    {
      id: "e1",
      source: "公开海报",
      observedAt: "2026-09-18",
      url: "https://example.org/post",
      verbatim: ["双杯赠杯套"],
    },
  ];
  c.facts = [
    { id: "f1", key: "mechanic", value: "双杯赠杯套", confirmedBy: "u", evidenceIds: ["e1"] },
    { id: "f2", key: "销量", value: "一百万杯", evidenceIds: ["e1"] },
  ];
  c.runs = [{ inferences: [{ answer: "猜测营收翻倍" }] }];
  const f = caseToBriefForm(c);
  assert.match(f.mechanism, /f1.*mechanic：双杯赠杯套/);
  assert.match(f.mechanism, /e1 · 公开海报 · 观察于 2026-09-18/);
  assert.match(f.mechanism, /https:\/\/example.org\/post/);
  assert.doesNotMatch(JSON.stringify(f), /一百万|营收翻倍/);
  const stamp = caseEvidenceFingerprint(c);
  c.briefs = [{ id: "plan" }];
  assert.equal(caseEvidenceFingerprint(c), stamp);
  c.facts[0].value = "双杯赠徽章";
  assert.notEqual(caseEvidenceFingerprint(c), stamp);
});
test("plan archival is idempotent, preserves input and result, never invents facts or stages", async () => {
  const repo = new BlobCaseRepository(new Memory(), "u");
  const entry = plan();
  const c = await linkPlan(repo, "u", entry, { newCase: input });
  assert.equal(c.briefs.length, 1);
  assert.equal(c.stage, 0);
  assert.equal(c.facts.length, 0);
  assert.equal(c.evidence.length, 0);
  const retry = await linkPlan(repo, "u", entry, { newCase: input });
  assert.equal(retry.version, c.version);
  assert.deepEqual(await readCasePlan(repo, c.id, entry.id, "u"), entry);
  assert.equal((await repo.list()).length, 1);
  assert.equal((await repo.brands()).length, 1);
});
test("case plans remain private across owners and survive absent legacy history", async () => {
  const store = new Memory();
  const a = new BlobCaseRepository(store, "a"),
    b = new BlobCaseRepository(store, "b");
  const c = await linkPlan(a, "a", plan(), { newCase: input });
  await assert.rejects(readCasePlan(b, c.id, "history-1", "b"), /NOT_FOUND/);
  await assert.rejects(linkPlan(b, "b", plan("other"), { caseId: c.id }), /NOT_FOUND/);
  assert.deepEqual(await readCasePlan(a, c.id, "history-1", "a"), plan());
});
test("concurrent plan links retain both plans and lost snapshot responses safely retry", async () => {
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "u");
  store.failAfterPlan = true;
  const c = await linkPlan(repo, "u", plan(), { newCase: input });
  await Promise.all([
    linkPlan(repo, "u", plan("h2"), { caseId: c.id }),
    linkPlan(repo, "u", plan("h3"), { caseId: c.id }),
  ]);
  const updated = await repo.get(c.id);
  assert.deepEqual(updated.briefs.map((p) => p.id).sort(), ["h2", "h3", "history-1"]);
});
test("new case requires valid explicit date and reuses an existing brand alias", async () => {
  assert.throws(() => newCaseFromPlan(plan(), { ...input, start: "" }, "u"), /INVALID_FIELDS/);
  assert.throws(
    () => newCaseFromPlan(plan(), { ...input, start: "2026-02-30" }, "u"),
    /INVALID_FIELDS/,
  );
  const repo = new BlobCaseRepository(new Memory(), "u");
  await repo.putBrand({
    id: "original-brand",
    name: "虚构茶饮",
    aliases: ["虚构品牌"],
    category: "果茶",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  });
  const c = await linkPlan(repo, "u", plan(), { newCase: input });
  assert.equal(c.brandId, "original-brand");
  assert.equal(c.category, "果茶");
  assert.equal((await repo.brands()).length, 1);
});
test("linking to an existing case retains its evidence, facts and review history", async () => {
  const repo = new BlobCaseRepository(new Memory(), "u");
  let c = newCaseFromPlan(plan(), input, "u");
  c.facts = [{ id: "f", value: "确证", confirmedBy: "u", evidenceIds: [] }];
  c.evidence = [{ id: "e", verbatim: [] }];
  c.runs = [{ id: "r", inferences: [{ id: "i", answer: "判断", verdict: "证伪" }] }];
  c = await repo.save(c, 0, "seed");
  const next = await linkPlan(repo, "u", plan(), { caseId: c.id });
  assert.deepEqual(next.facts, c.facts);
  assert.deepEqual(next.evidence, c.evidence);
  assert.deepEqual(next.runs, c.runs);
  assert.equal(next.stage, c.stage);
});
