import test from "node:test";
import assert from "node:assert/strict";
import { monthCoverage, coverageMessage } from "../lib/archive/monthly-audit-view.ts";
const c = (id, events) => ({ id, brandId: "b", campaign: { events } });
const e = (status, extra = {}) => ({
  id: status,
  kind: "上新",
  month: "2026-07",
  status,
  ...extra,
});
test("月度覆盖区分记载、仅预告、待核，并排除报道", () => {
  const cases = [
    c("r", [e("recorded")]),
    c("p", [e("planned")]),
    c("both", [e("recorded"), e("planned")]),
    c("u", [e("unverified")]),
    c("report", [e("recorded", { kind: "报道" })]),
  ];
  const d = monthCoverage(cases, "2026-07", "b", [
    { brandId: "b", month: "2026-07", title: "线索" },
    { brandId: "other", month: "2026-07" },
  ]);
  assert.equal(d.recorded.length, 2);
  assert.equal(d.planned.length, 1);
  assert.equal(d.uncertain.length, 1);
  assert.equal(d.leads.length, 1);
  assert.equal(monthCoverage(cases, "2026-08", "b").recorded.length, 0);
});
test("筛选空白、核查空白、范围外不能被描述成品牌无活动", () => {
  assert.match(
    coverageMessage({ month: "2026-07", count: 0, filtered: true, audited: true, pending: 3 })
      .title,
    /筛选/,
  );
  assert.match(
    coverageMessage({ month: "2026-07", count: 0, filtered: false, audited: true, pending: 3 })
      .text,
    /3 条线索待核实/,
  );
  assert.match(
    coverageMessage({ month: "2026-11", count: 0, filtered: false, audited: false, pending: 0 })
      .text,
    /不在本轮/,
  );
  assert.match(
    coverageMessage({ month: "2026-10", count: 1, filtered: false, audited: true, pending: 0 })
      .title,
    /21 日/,
  );
});
