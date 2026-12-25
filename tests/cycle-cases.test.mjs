import test from "node:test";
import assert from "node:assert/strict";
import { correctCase, reconcile, reviewDate, phaseEnd } from "../lib/archive/corrections.ts";
import { projectActivity } from "../lib/archive/activity-view.ts";
const base = {
  start: "2026-10-01",
  signal: {},
  runs: [],
  evidence: [],
  merch: ["杯套"],
  platforms: ["官号"],
  facts: [
    { id: "a", key: "门槛", value: "满39元", confirmedBy: "u" },
    { id: "b", key: "参与门槛", value: "满59元" },
    { id: "c", key: "周边", value: "杯套", confirmedBy: "u" },
  ],
};
test("one verified phase supplies an end, multi-phase and planned dates stay unknown", () => {
  const e = { kind: "权益", status: "recorded", end: "2026-11-20" };
  assert.equal(reviewDate(phaseEnd([e], base.start)), "2026-12-20");
  for (const events of [[e, e], [{ ...e, status: "planned" }], [{ ...e, kind: "报道" }]])
    assert.equal(phaseEnd(events, base.start), undefined);
});
test("fact replacement and removal invalidate stale summary fields", () => {
  const c = structuredClone(base);
  reconcile(c, c.facts[1], true);
  c.facts[1].confirmedBy = "u";
  reconcile(c, c.facts[2], false);
  c.facts.pop();
  const view = projectActivity(c);
  assert.equal(view.threshold, "满59元");
  assert.deepEqual(view.merch, []);
});
test("corrections reject invalid dates and ambiguous campaigns", () => {
  const c = structuredClone(base),
    brands = [{ id: "a", name: "茶", category: "奶茶" }];
  const b = { brandId: "a", title: "茶会", type: "联名", start: "2026-11-10", end: "2026-11-12" };
  assert.throws(() => correctCase(c, { ...b, end: "2026-11-01" }, brands), /INVALID_FIELDS/);
  correctCase(c, b, brands);
  assert.equal(c.brandName, "茶");
  assert.throws(
    () =>
      correctCase({ ...c, campaign: { events: [{}, {}] } }, { ...b, end: "2026-11-19" }, brands),
    /PHASE_DATE_CONFLICT/,
  );
});
import { extractYuan } from "../lib/intelligence/engine.ts";
test("金额分开消费门槛、折扣、单价和换购", () => {
  assert.equal(extractYuan("消费满38减5元"), 38);
  for (const v of [
    "单杯16元起",
    "任意2杯加9.9元换购徽章",
    "满39送杯套满59送贴纸",
    "第二杯半价，单杯16元起",
  ])
    assert.equal(extractYuan(v), null);
});
test("删除最后一条已确认门槛不能把候选金额当成已确认值", () => {
  const c = structuredClone(base);
  reconcile(c, c.facts[0], false);
  c.facts.shift();
  assert.equal(projectActivity(c).threshold, undefined);
});
test("历史冲突不按数组首条取值，重新生成的摘要不保留已删除字段", () => {
  const c = structuredClone(base);
  c.facts[1].confirmedBy = "u";
  c.facts.push({ id: "d", key: "平台", value: "小程序", confirmedBy: "u" });
  const view = projectActivity(c);
  assert.equal(view.threshold, undefined);
  assert.deepEqual(view.platforms, ["小程序"]);
  const removed = projectActivity({ ...view, facts: [] });
  assert.deepEqual(removed.platforms, []);
  assert.deepEqual(removed.merch, []);
});
