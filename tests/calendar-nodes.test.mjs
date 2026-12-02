import test from "node:test";
import assert from "node:assert/strict";
import { campaignMoments, runningCampaigns } from "../lib/archive/calendar-overview.ts";
const item = (events) => ({ id: "a", brandId: "b", brandName: "茶百道", campaign: { events } });
const ev = (id, date, end, kind = "上新") => ({ id, date, end, kind, status: "planned" });
test("month-long campaign emits stage nodes and one end, never daily copies", () => {
  const cases = [
    item([ev("a", "2026-12-01", "2026-12-30"), ev("b", "2026-12-05"), ev("c", "2026-12-15")]),
  ];
  assert.equal(campaignMoments(cases).length, 4);
  assert.equal(runningCampaigns(cases, "2026-12-20").length, 1);
  assert.equal(campaignMoments(cases).filter((m) => m.date === "2026-12-20").length, 0);
});
test("unknown dates, reversed ranges, reports and gaps preserve evidence boundaries", () => {
  const cases = [
    item([
      ev("unknown", undefined),
      ev("invalid", "2026-02-30"),
      ev("reverse", "2026-12-10", "2026-12-01"),
      ev("report", "2026-12-12", undefined, "报道"),
      ev("range", "2026-12-20", "2026-12-21"),
    ]),
  ];
  assert.equal(campaignMoments(cases).length, 3);
  assert.equal(campaignMoments(cases, true).length, 4);
  assert.equal(runningCampaigns(cases, "2026-12-15").length, 0);
  assert.equal(runningCampaigns(cases, "2026-12-21")[0].end, "2026-12-21");
});
test("same-day end is not duplicated; overlapping durations count one campaign", () => {
  const cases = [
    item([
      ev("a", "2026-12-01", "2026-12-01"),
      ev("b", "2026-12-02", "2027-01-10"),
      ev("c", "2026-12-20", "2027-01-02"),
    ]),
  ];
  assert.equal(campaignMoments(cases).length, 5);
  assert.equal(runningCampaigns(cases, "2026-12-25").length, 1);
  assert.equal(runningCampaigns(cases, "2026-12-25")[0].end, "2027-01-10");
});
