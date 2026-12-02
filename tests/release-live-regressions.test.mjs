import test from "node:test";
import assert from "node:assert/strict";
import { assess, REVERSAL_REASON } from "../lib/collection/analysis.ts";
import { checkReview } from "../lib/collection/review.ts";
const body = "喜茶芝芝柑普原定2026年5月13日全国上线的活动现已取消，产品尚未正式上线。";
const item = {
  brand: "heytea",
  title: "喜茶芝芝柑普活动调整通知",
  body,
  fullText: true,
  publishedAt: "2026-05-14T04:00:00Z",
  sourcePublishedAt: "2026-05-14T04:00:00Z",
  capturedAt: "2026-10-28T00:00:00Z",
};
const p = {
  calendar: false,
  brand: "heytea",
  category: "business",
  title: item.title,
  theme: "",
  product: "芝芝柑普",
  mechanic: "",
  packaging: "",
  merch: "",
  scope: "",
  ip: "",
  quotes: { title: item.title, date: body, detail: body },
  events: [{ label: "取消上线", kind: "报道", date: "2026-05-13", status: "unverified", note: "" }],
  reason: "活动取消",
};
test("cancelled marketing survives a model business-news misclassification as a visible conflict", () => {
  const r = assess(item, p, []);
  assert.equal(r.state, "review");
  assert.ok(r.reasons.includes(REVERSAL_REASON));
});
test("ordinary business news remains industry information", () => {
  const text = "喜茶公布季度经营情况。";
  const r = assess(
    { ...item, body: text },
    { ...p, quotes: { title: "喜茶", date: text, detail: text }, events: [], reason: "经营数据" },
    [],
  );
  assert.equal(r.state, "industry");
});
function ipFixture(targetIp = "miffy") {
  const sentence = "霸王茶姬 CHAGEE 首度聯乘 miffy 推出秋日主題保溫杯！",
    date = "2026年10月26日開售",
    title = "霸王茶姬miffy聯名";
  const n = {
    ...item,
    brand: "chagee",
    title,
    body: title + "。" + date + "。" + sentence,
    sourcePublishedAt: "2026-10-25T04:00:00Z",
  };
  const proposal = {
    ...p,
    calendar: true,
    brand: "chagee",
    category: "campaigns",
    title,
    product: "",
    ip: "miffy",
    quotes: { title, date, detail: sentence },
    events: [{ label: "開售", kind: "上新", date: "2026-10-26", status: "planned", note: "" }],
  };
  const result = {
    decision: "verified",
    reason: "原文",
    activities: [
      {
        proposal,
        eventProofs: [{ quote: date, yearFromPublication: false }],
        fieldProofs: { ip: [sentence] },
        targetId: "existing",
        relationReason: "同一联名",
      },
    ],
  };
  const cases = [
    {
      id: "existing",
      brandName: "霸王茶姬",
      title,
      ip: { name: targetIp },
      campaign: { events: [{ kind: "上新", date: "2026-10-26", status: "planned" }] },
    },
  ];
  return { n, result, cases };
}
test("a full IP evidence sentence must not replace the grounded short name or block a correct merge", () => {
  const { n, result, cases } = ipFixture();
  assert.deepEqual(checkReview(n, result, cases), []);
  assert.equal(result.activities[0].proposal.ip, "miffy");
});
test("preserving an IP name must still reject another IP target", () => {
  const { n, result, cases } = ipFixture("Hello Kitty");
  assert.ok(checkReview(n, result, cases).some((e) => e.includes("合并缺少")));
});
