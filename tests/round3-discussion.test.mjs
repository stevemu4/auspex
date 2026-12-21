import test from "node:test";
import assert from "node:assert/strict";
import { discussionText, discussionKey, excerpt } from "../lib/archive/discussion.ts";
const rows = ["A", "B"].map((id, i) => ({
  id,
  brandName: id,
  title: "相同标题",
  version: 2,
  mechanic: "试饮",
  threshold: "满39元",
  start: "2026-09-01",
  evidence: i
    ? []
    : [{ caseId: id, id: "e-01", source: "公告", observedAt: "2026-09-01", text: "原文" }],
}));
const sources = rows.map((record, i) => ({ record, role: i ? "待核" : "反例", source: 0 }));
const exportText = (refs) =>
  discussionText(rows, refs, ["为什么", "判断", "边界", "复核"], "http://localhost");
test("discussion preserves roles, source ID, snapshot version and absent evidence", () => {
  const text = exportText(sources);
  for (const fragment of [
    "A · 相同标题 · v2 [反例]",
    "B · 相同标题 · v2 [待核]",
    "e-01",
    "原文",
    "尚无原始材料",
    "满39元",
    "边界",
    "/c/A/research",
  ])
    assert.ok(text.includes(fragment));
});
test("stale versions, missing materials, wrong order and foreign evidence cannot be exported", () => {
  assert.notEqual(discussionKey(rows), discussionKey(rows.toReversed()));
  for (const item of [
    { version: 1 },
    { evidence: [{ ...rows[0].evidence[0], caseId: "B" }] },
    { evidence: [] },
  ]) {
    assert.throws(() =>
      exportText([{ ...sources[0], record: { ...rows[0], ...item } }, sources[1]]),
    );
  }
  assert.throws(() => exportText(sources.toReversed()));
  assert.throws(() => exportText(sources.slice(1)));
  assert.throws(() => exportText([{ ...sources[0], source: 1 }, sources[1]]));
});
test("excerpt respects unicode and marks truncated content", () => {
  assert.equal(excerpt({ evidence: [{ text: "🍊".repeat(321) }] }, 0), "🍊".repeat(320) + "…");
});
