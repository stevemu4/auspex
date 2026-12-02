import test from "node:test";
import assert from "node:assert/strict";
import { roomCase, roomDossiers } from "../lib/archive/room-adapter.ts";
const base = {
  id: "c",
  brandId: "b",
  brandName: "品牌",
  category: "柠檬茶",
  title: "案例",
  type: "联名",
  start: "2026-09-01",
  dateBasis: "首见",
  stage: 2,
  evidenceCount: 1,
  version: 3,
};
const record = {
  ...base,
  facts: [
    { id: "f", key: "机制", value: "当前事实", confirmedBy: "u", evidenceIds: ["s"] },
    { id: "unconfirmed", value: "未确认", evidenceIds: ["s"] },
  ],
  evidence: [
    {
      id: "s",
      kind: "link",
      source: "公告",
      observedAt: "2026-09-01",
      text: "原文",
      url: "javascript:alert(1)",
    },
  ],
  runs: [
    {
      input: [{ id: "f", value: "生成时的事实", evidenceIds: ["s"] }],
      inferences: [
        {
          id: "i",
          question: "意图",
          answer: "回答",
          tier: 2,
          factIds: ["f"],
          quoteChecks: [{ matched: false }],
          verdict: "证伪",
          verdictNote: "与后续材料矛盾",
        },
      ],
    },
  ],
};
test("room preserves confirmed fact boundary and historical inference basis", () => {
  const c = roomCase(base, record);
  assert.equal(c.actions.length, 1);
  assert.match(c.actions[0].text, /当前事实/);
  assert.equal(c.actions[0].date, "");
  assert.match(c.inferences[0].basis, /生成时的事实/);
  assert.equal(c.inferences[0].level, "speculative");
  assert.match(c.inferences[0].verification, /证伪/);
  assert.ok(c.inferences[0].citationWarning);
  assert.match(c.verification.note, /证伪 1 条/);
  assert.equal(c.sources[0].url, undefined);
});
test("summary is a loading state, not evidence or invented analysis", () => {
  const c = roomCase(base);
  assert.equal(c.loadState, "loading");
  assert.deepEqual(c.actions, []);
  assert.deepEqual(c.inferences, []);
  assert.equal(c.sourceCount, 1);
});
test("room rejects stale detail cache and excludes empty brand folders", () => {
  const brands = [
    { id: "b", name: "品牌", category: "柠檬茶" },
    { id: "empty", name: "空品牌", category: "其他" },
  ];
  const ds = roomDossiers(brands, [base], { c: { ...record, version: 2 } }, false);
  assert.equal(ds.length, 1);
  assert.equal(ds[0].fictional, false);
  assert.equal(ds[0].cases[0].loadState, "loading");
  assert.equal(roomDossiers(brands, [base], { c: record }, true)[0].fictional, true);
});
test("partial and unknowable verdicts remain distinct", () => {
  const run = record.runs[0];
  const inf = run.inferences[0];
  const rec = {
    ...record,
    runs: [
      {
        ...run,
        inferences: [
          { ...inf, verdict: "无从得知" },
          { ...inf, id: "i2", verdict: undefined },
        ],
      },
    ],
  };
  assert.equal(roomCase(base, rec).verification.status, "partial");
  rec.runs[0].inferences.pop();
  assert.equal(roomCase(base, rec).verification.status, "unverifiable");
});
