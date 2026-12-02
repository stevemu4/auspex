import test from "node:test";
import assert from "node:assert/strict";
import { contradicts } from "../lib/collection/semantics.ts";
import { checkReview } from "../lib/collection/review.ts";
import { parseProposal } from "../lib/collection/analysis.ts";
const q = "开奖时间：2026年11月3日",
  title = "草莓上新的第二波福利";
function fixture(quote = q) {
  return {
    n: {
      id: "draw",
      brand: "shuyi",
      title: "书亦烧仙草｜草莓保温杯",
      body: `书亦烧仙草。${title}来啦。抽3位送草莓保温杯。${quote}。不符合条件将取消资格。`,
      fullText: true,
      publishedAt: null,
      capturedAt: "2026-11-05T03:00:00Z",
      url: "https://example.invalid/draw",
      sourceId: "xhs-shuyi",
    },
    r: {
      decision: "verified",
      reason: "",
      activities: [
        {
          proposal: {
            calendar: true,
            brand: "shuyi",
            category: "campaigns",
            title,
            theme: "",
            product: "",
            mechanic: "",
            packaging: "",
            merch: "",
            scope: "",
            ip: "",
            quotes: { title: title + "来啦", date: quote, detail: "抽3位送草莓保温杯" },
            events: [
              { kind: "互动", label: "抽奖开奖", date: "2026-11-03", status: "recorded", note: "" },
            ],
            reason: "",
          },
          eventProofs: [{ quote, yearFromPublication: false }],
          relationReason: "",
        },
      ],
    },
  };
}
test("eligibility disqualification does not cancel the activity; actual cancellation still blocks", () => {
  for (const s of [
    "不符合条件将取消资格，届时手动随机抽取",
    "取消其中奖资格",
    "取消该用户的参与资格",
  ])
    assert.equal(contradicts(s), false, s);
  for (const s of [
    "取消资格，但活动已取消",
    "取消本次抽奖活动并核对中奖资格",
    "开奖延期，取消中奖资格",
    "活动暂停",
    "原定2026年11月3日开奖",
  ])
    assert.equal(contradicts(s), true, s);
});
test("verbatim draw date is valid activity evidence without broadening unrelated date or reversal acceptance", () => {
  const { n, r } = fixture();
  assert.deepEqual(checkReview(n, r, []), []);
  assert.equal(r.activities[0].droppedIdx.length, 0);
  for (const quote of ["发布日期：2026年11月3日", "开奖时间原定2026年11月3日，现已取消"]) {
    const f = fixture(quote);
    assert.ok(checkReview(f.n, f.r, []).length);
  }
});
test("a bare month is kept as unverified evidence without an invented year", () => {
  const { r } = fixture();
  const p = r.activities[0].proposal;
  p.events = [{ kind: "权益", label: "权益期", month: "10", status: "unverified", note: "" }];
  const e = parseProposal(JSON.stringify(p)).events[0];
  assert.equal(e.month, undefined);
  assert.equal(e.date, undefined);
  assert.equal(e.status, "unverified");
  assert.match(e.note, /month=10/);
});
