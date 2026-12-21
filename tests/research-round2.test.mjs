import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestions } from "../lib/archive/candidates.ts";
import { caseHitRate } from "../lib/archive/domain.ts";
import { caseToBriefForm } from "../lib/archive/workbench.ts";
const sample = {
  id: "case",
  material: [
    { label: "主推产品", value: "红茶拿铁" },
    { label: "门槛与权益", value: "买一赠一" },
    { label: "地区与渠道", value: "范围待核" },
  ],
  evidence: [
    {
      id: "src",
      text: "红茶拿铁新品，范围待核",
      verbatim: [],
      source: "公开资料",
      observedAt: "2026-01-01",
    },
  ],
  facts: [],
};
test("PRD-02/04 proposals require literal text, never confirm or replace, mapped on approval", () => {
  const facts = suggestions(sample);
  assert.equal(facts.length, 1);
  assert.deepEqual(facts[0].evidenceIds, ["src"]);
  assert.deepEqual(suggestions({ ...sample, facts }), []);
  assert.equal(caseToBriefForm({ ...sample, facts }).campaign, undefined);
  const form = caseToBriefForm({
    ...sample,
    facts: [{ ...facts[0], id: "a", key: "主推产品", confirmedBy: "editor" }],
  });
  assert.match(form.campaign, /红茶拿铁/);
  assert.match(form.campaign, /src/);
});
test("PRD-07 case totals exclude duplicate IDs, foreign cases, invalidated and unknown", () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    caseId: "case",
    id: String(i),
    tier: 1,
    verdict: i ? "证实" : "证伪",
  }));
  const metric = (n) =>
    caseHitRate(
      {
        ...sample,
        runs: [
          { inferences: rows.slice(0, 2) },
          {
            inferences: [
              ...rows.slice(1, n),
              { ...rows[0], caseId: "foreign", id: "x" },
              { ...rows[0], id: "y", needsReview: true },
              { ...rows[0], id: "z", verdict: "无从得知" },
            ],
          },
        ],
      },
      1,
    );
  assert.deepEqual(metric(4), { count: 4, rate: null });
  assert.deepEqual(metric(5), { count: 5, rate: 0.8 });
});
import { referenceContext } from "../lib/archive/workbench.ts";
import { archiveTarget, referenceLines, linkSectionInputs } from "../shared/section-references.ts";
test("PRD-03 only literal confirmed fact, exact source and current authorized scope may link", () => {
  const c = {
    ...sample,
    version: 4,
    facts: suggestions(sample).map((f) => ({ ...f, id: "a", confirmedBy: "editor" })),
  };
  const sections = [{ evidence: ["红茶拿铁"] }];
  linkSectionInputs(sections, caseToBriefForm(c).campaign);
  const ref = sections[0].inputReferences[0],
    context = referenceContext(c);
  assert.equal(archiveTarget(ref, context).path, "/c/case/research#fact-a");
  assert.match(referenceLines([ref], context)[0], /本案 v4 · 原文匹配 src/);
  for (const change of [{ factId: "b" }, { source: "forged" }, { quote: "拿铁" }])
    assert.equal(archiveTarget({ ...ref, ...change }, context), undefined);
  for (const scope of [
    undefined,
    referenceContext({ ...c, id: "other" }),
    referenceContext({ ...c, evidence: [] }),
    referenceContext({ ...c, facts: suggestions(sample) }),
  ])
    assert.equal(archiveTarget(ref, scope), undefined);
});
