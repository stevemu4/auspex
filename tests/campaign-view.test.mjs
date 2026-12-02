import test from "node:test";
import assert from "node:assert/strict";
import {
  campaignEvents,
  campaignInMonth,
  campaignSearch,
  eventOnDay,
  eventInMonth,
} from "../lib/archive/campaign-view.ts";

test("campaign dates preserve subevent ranges across months without inventing an overall period", () => {
  const e = { date: "2026-07-17", end: "2026-08-31", status: "planned" };
  const c = { campaign: { events: [e, { month: "2026-07", label: "首售日未知" }] } };
  assert.equal(campaignInMonth(c, "2026-08"), true);
  assert.equal(campaignInMonth(c, "2026-09"), false);
  assert.equal(eventOnDay(e, "2026-08-10"), true);
  assert.equal(eventOnDay(e, "2026-09-01"), false);
  assert.equal(eventOnDay(c.campaign.events[1], "2026-07-01"), false);
  assert.equal(eventInMonth(c.campaign.events[1], "2026-07"), true);
  assert.equal(campaignEvents(c)[0].status, "planned");
});
test("single dates do not imply a continuing campaign; missing dates remain outside grids", () => {
  assert.equal(eventOnDay({ date: "2026-04-16" }, "2026-04-17"), false);
  assert.equal(eventInMonth({ label: "年份未知" }, "2026-04"), false);
  assert.equal(campaignEvents({ start: "2026-04-16" })[0].status, "unverified");
});
test("search finds products and mechanics independently of campaign titles", () => {
  const c = {
    title: "好喝苹果",
    brandName: "古茗",
    campaign: { events: [], category: "IP联名", searchText: "冰咖小苹果小程序首杯9.9元" },
  };
  assert.equal(campaignSearch(c, "冰咖小苹果"), true);
  assert.equal(campaignSearch(c, "社交互动"), false);
});
