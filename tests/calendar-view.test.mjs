import test from "node:test";
import assert from "node:assert/strict";
import {
  calendarMonth,
  exactDate,
  occursOn,
  inCalendarMonth,
  monthDays,
} from "../lib/archive/calendar-view.ts";
import { brandColor } from "../lib/archive/brand-colors.ts";
test("calendar preserves unknown days and years without inventing dates", () => {
  const partial = { start: "", end: "", imported: { year: 2026, month: 2 } };
  assert.equal(calendarMonth(partial), "2026-02");
  assert.equal(occursOn(partial, "2026-02-01"), false);
  assert.equal(calendarMonth({ ...partial, imported: { year: null, month: 2 } }), null);
  assert.equal(exactDate("2026-02-30"), false);
  assert.equal(exactDate("2024-02-29"), true);
});
test("calendar includes cross-month spans and does not extend unknown end dates", () => {
  const c = { start: "2026-01-31", end: "2026-02-02" };
  assert.equal(inCalendarMonth(c, "2026-02"), true);
  assert.equal(occursOn(c, "2026-02-02"), true);
  assert.equal(occursOn(c, "2026-02-03"), false);
  assert.equal(occursOn({ ...c, end: "" }, "2026-02-01"), false);
  assert.equal(monthDays("2026-02").length, 42);
  assert.equal(new Date(monthDays("2026-02")[0]).getUTCDay(), 1);
});
test("current brands have distinct stable colors with LINLEE aliases", () => {
  const names = ["爷爷不泡茶", "喜茶", "茶百道", "古茗", "茉莉奶白", "柠季", "林里"];
  assert.equal(new Set(names.map(brandColor)).size, names.length);
  assert.equal(brandColor("林里LINLEE手打柠檬茶"), brandColor("林里"));
  assert.equal(brandColor("新品牌"), brandColor("新品牌"));
});
