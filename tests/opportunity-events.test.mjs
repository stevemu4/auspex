import test from "node:test";
import assert from "node:assert/strict";
import { publicCatalogDate, publicEvents, publicStores } from "../lib/opportunities/events-data.ts";
import {
  validDay,
  shanghaiDate,
  windowEnd,
  publicSource,
  teamEvents,
  teamStores,
  upcoming,
  localStores,
  operatingPlan,
  checkOpportunityFields,
} from "../lib/opportunities/events-model.ts";

test("seed records contain verifiable dates and safe source URLs; addresses cover every seed city", () => {
  assert.equal(new Set(publicEvents.map((e) => e.id)).size, publicEvents.length);
  assert.equal(new Set(publicStores.map((s) => s.id)).size, publicStores.length);
  for (const e of publicEvents) {
    assert.equal(e.origin, "public");
    assert.ok(validDay(e.startDate) && validDay(e.endDate) && e.startDate <= e.endDate, e.title);
    assert.ok(publicSource(e.sourceUrl) && e.venue && e.audience && e.sourceTitle, e.title);
    assert.ok(localStores(e, publicStores).length > 0, e.city);
  }
  for (const s of publicStores)
    assert.ok(s.address && s.name && s.sourceTitle && publicSource(s.sourceUrl), s.id);
});
test("date windows use Shanghai calendar days, span leap day, and use inclusive end", () => {
  assert.equal(shanghaiDate(new Date("2026-12-01T16:01:00Z")), "2026-12-02");
  assert.equal(windowEnd("2028-02-29", 1), "2028-03-06");
  assert.equal(windowEnd("2026-12-28", 1), "2027-01-03");
  assert.equal(windowEnd("2026-02-29", 1), "");
  assert.equal(windowEnd("2026-02-28", 0), "");
});
test("running, end-date and first-day activities appear, out-of-window and finished do not", () => {
  const mall = publicEvents.find((e) => e.id === "hk-winter-2026");
  const records = [
    { ...mall, id: "ended", endDate: "2026-11-30" },
    mall,
    { ...mall, id: "on-last", startDate: "2026-12-07", endDate: "2026-12-07" },
    { ...mall, id: "outside", startDate: "2026-12-08" },
  ];
  assert.deepEqual(
    upcoming(records, { anchor: "2026-12-01", weeks: 1 }).map((e) => e.id),
    [mall.id, "on-last"],
  );
  assert.deepEqual(
    upcoming([mall], { anchor: "2027-01-03", weeks: 1 }).map((e) => e.id),
    [mall.id],
  );
  assert.deepEqual(upcoming([mall], { anchor: "2027-01-04", weeks: 1 }), []);
  assert.equal(
    upcoming(publicEvents, { anchor: publicCatalogDate, weeks: 4, city: "香港市" }).some(
      (e) => e.id === "hk-marathon-2027",
    ),
    false,
  );
  assert.equal(
    upcoming(publicEvents, {
      anchor: publicCatalogDate,
      weeks: 8,
      city: "香港特别行政区",
      query: "尖沙咀",
    }).some((e) => e.id === "hk-marathon-2027"),
    true,
  );
});
test("search combines project type, city, venue or route", () => {
  const f = { anchor: "2026-12-01", weeks: 4, kind: "马拉松路跑", query: "南头古城" };
  assert.deepEqual(
    upcoming(publicEvents, { ...f, city: "深圳市" }).map((e) => e.id),
    ["sz-nanshan-half-2026"],
  );
  assert.deepEqual(upcoming(publicEvents, { ...f, city: "上海" }), []);
});
test("district matches require district and city agreement, rank first without estimating distance", () => {
  const e = publicEvents.find((v) => v.id === "sz-nanshan-half-2026");
  const results = localStores(e, [
    ...publicStores,
    { ...publicStores[0], district: "", id: "unknown" },
    { ...publicStores[0], district: "南山区", city: "外地", id: "other" },
  ]);
  assert.equal(results[0].store.id, "sz-nanshan-song");
  assert.ok(results[0].sameDistrict);
  assert.ok(!results.find((s) => s.store.id === "unknown").sameDistrict);
  assert.ok(!results.some((s) => s.store.id === "other"));
  assert.equal(
    results.some((s) => "distance" in s),
    false,
  );
});
test("newly saved records use the same search and matching, and can be revised with a stable id", () => {
  const raw = {
    title: "校园读书会",
    city: "示范市",
    kind: "校园活动",
    startDate: "2027-04-04",
    venue: "大学书院",
    audience: "预约学生",
    sourceTitle: "书院通知",
    sourceUrl: "https://example.edu/calendar/9",
    districts: "北区、南区",
  };
  const [event] = teamEvents([{ id: "abc", fields: raw }]);
  assert.equal(event.endDate, raw.startDate);
  const shops = teamStores([
    {
      id: "shops",
      fields: {
        name: "书院店",
        city: "示范",
        district: "南区",
        address: "书院路1号",
        sourceTitle: "门店名录",
        sourceUrl: "https://example.edu/shops",
      },
    },
  ]);
  assert.equal(
    upcoming([...publicEvents, event], {
      anchor: "2027-04-01",
      weeks: 1,
      city: "示范市",
      query: "书院",
    })[0].origin,
    "team",
  );
  assert.deepEqual(localStores(event, shops), [{ store: shops[0], sameDistrict: true }]);
  const [updated] = teamEvents([{ id: "abc", fields: { ...raw, startDate: "2027-05-04" } }]);
  assert.equal(updated.id, event.id);
  assert.deepEqual(upcoming([updated], { anchor: "2027-04-01", weeks: 1 }), []);
});
test("corrupt dates, invalid URLs, missing evidence and reversed ranges cannot be saved", () => {
  const event = { ...publicEvents[0] };
  assert.throws(() => checkOpportunityFields("events", { ...event, startDate: "2026-02-31" }));
  assert.throws(() => checkOpportunityFields("events", { ...event, startDate: "2028-02-29" }));
  assert.equal(publicSource("javascript:alert(1)"), false);
  assert.equal(publicSource("https://x:y@example.org/"), false);
  assert.throws(() => checkOpportunityFields("stores", { ...publicStores[0], sourceTitle: "  " }));
  assert.equal(
    teamEvents([{ id: "bad", fields: { ...event, sourceUrl: "file:///tmp/no" } }]).length,
    0,
  );
});
test("campus example keeps published attendance restrictions, and recommendations cover campus entry", () => {
  const matches = upcoming(publicEvents, { anchor: publicCatalogDate, weeks: 4, kind: "校园活动" });
  assert.ok(
    matches.some(
      (e) =>
        e.id === "sh-sjtu-open-day-2026" &&
        e.audience.includes("报名") &&
        e.audience.includes("28"),
    ),
  );
  assert.ok(operatingPlan("校园活动").some((text) => text.includes("进校")));
  assert.notDeepEqual(operatingPlan("马拉松路跑"), operatingPlan("展会"));
});
