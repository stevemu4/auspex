import test from "node:test";
import assert from "node:assert/strict";
import {
  mapPosition,
  coordinatePage,
  cityView,
  cityViewSource,
  directAmapPlace,
  publicAmapLink,
} from "../lib/opportunities/store-map-data.ts";
import { readStorePosition, teamStores } from "../lib/opportunities/events-model.ts";
import { saveEntry } from "../lib/opportunities/entries.ts";
test("store markers retain coordinate precision and link to the original evidence", () => {
  const office = { name: "示例门店", city: "广州", sourceUrl: "https://example.org/directory" };
  assert.equal(mapPosition(office), null);
  assert.equal(coordinatePage(office), null);
  assert.match(cityViewSource(office.city).url, /^https:\/\/www\.geonames\.org\//);
  for (const precision of ["building", "store"]) {
    const position = { lat: 23.1, lng: 113.3, precision };
    const store = { ...office, position, coordinateSourceUrl: "https://example.org/location" };
    assert.deepEqual(mapPosition(store), position);
    assert.equal(coordinatePage(store), store.coordinateSourceUrl);
  }
  const exact = "https://www.amap.com/place/EX123";
  assert.equal(directAmapPlace({ ...office, sources: [{ title: "位置", url: exact }] }), exact);
  assert.equal(
    publicAmapLink(office.city, { ...office, sources: [{ title: "位置", url: exact }] }),
    exact,
  );
});
test("team coordinates are all-or-nothing, square markers retain building accuracy", async () => {
  const base = {
    name: "示例店",
    city: "深圳",
    address: "园区一号",
    sourceTitle: "园区目录",
    sourceUrl: "https://example.org/stores",
  };
  const geo = {
    longitude: "114.032",
    latitude: "22.532",
    precision: "所在建筑",
    coordinateSourceUrl: "https://example.org/building",
  };
  assert.deepEqual(readStorePosition(base), {});
  assert.equal(mapPosition(teamStores([{ id: "a", fields: base }])[0]), null);
  const team = teamStores([{ id: "a", fields: { ...base, ...geo } }])[0];
  assert.deepEqual(mapPosition(team), { lng: 114.032, lat: 22.532, precision: "building" });
  assert.equal(coordinatePage(team), geo.coordinateSourceUrl);
  for (const patch of [
    { latitude: "" },
    { precision: "" },
    { longitude: "0x05" },
    { longitude: "181" },
    { latitude: "95" },
    { coordinateSourceUrl: "javascript:alert(1)" },
  ]) {
    const bad = { ...base, ...geo, ...patch };
    assert.throws(() => readStorePosition(bad));
    await assert.rejects(
      saveEntry({}, { canEdit: true, ownerId: "test" }, "stores", "abcd", bad, 0),
      /INVALID_FIELDS|INVALID_URL/,
    );
  }
});

test("outbound store lookup keeps the selected city and safely encodes names", () => {
  const store = {
    name: "A&B?路",
    sources: [],
    sourceUrl: "https://example.org/address",
  };
  const url = new URL(publicAmapLink("深圳", store));
  assert.equal(url.hostname, "www.amap.com");
  assert.equal(url.searchParams.get("city"), "440300");
  assert.match(url.searchParams.get("query"), /A&B\?路/);
  assert.equal(
    publicAmapLink("广州", { ...store, sourceUrl: "https://www.amap.com/place/B0H1S7I551" }),
    "https://www.amap.com/place/B0H1S7I551",
  );
});

test("national city counts and district references retain their own source links", async () => {
  const { cityCatalogCounts } = await import("../lib/opportunities/national-city-index.ts");
  const { districtReference } = await import("../lib/opportunities/national-district-views.ts");
  assert.ok(cityCatalogCounts.length > 0);
  for (const [city, count, source] of cityCatalogCounts) {
    assert.ok(city.trim() && Number.isInteger(count) && count >= 0);
    assert.match(source, /^https?:\/\//);
  }
  for (const city of ["北京", "上海", "天津", "重庆"]) assert.ok(Object.hasOwn(cityView, city));
  assert.match(districtReference["广州|天河区"][2], /^https?:\/\//);
});
