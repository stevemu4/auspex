import test from "node:test";
import assert from "node:assert/strict";
import {
  mapPosition,
  coordinatePage,
  publicMapStores,
  publicAmapLink,
} from "../../lib/opportunities/store-map-data.ts";
test("city map exposes an evidence link for every plotted position and retains address-only records", () => {
  assert.equal(new Set(publicMapStores.map((s) => s.id)).size, publicMapStores.length);
  const known = publicMapStores.filter(mapPosition);
  assert.ok(known.length >= 4);
  assert.ok(publicMapStores.some((s) => !mapPosition(s)));
  for (const s of known) {
    const p = mapPosition(s);
    assert.ok(Math.abs(p.lng) <= 180 && Math.abs(p.lat) <= 85);
    assert.ok(["store", "building"].includes(p.precision));
    assert.match(coordinatePage(s), /^https:\/\//);
    assert.doesNotMatch(coordinatePage(s), /amap\.com|gaode\.com/);
  }
});

test("the national directory preserves branch-level evidence and keeps count-only references out of store points", async () => {
  const { cityView, directAmapPlace } = await import("../../lib/opportunities/store-map-data.ts");
  const { districtReference } = await import("../../lib/opportunities/national-district-views.ts");
  const { cityCatalogCounts } = await import("../../lib/opportunities/national-city-index.ts");
  const source = /^https?:\/\//;
  assert.ok(publicMapStores.length >= 1500);
  assert.ok(new Set(publicMapStores.map((store) => store.city)).size >= 90);
  assert.ok(cityCatalogCounts.length > 0);
  for (const store of publicMapStores) {
    assert.ok(store.name.trim() && store.city.trim());
    assert.match(store.sourceUrl, source);
    assert.ok(store.address || store.district || store.landmarkHint || store.position);
    assert.ok(store.lastChecked);
    if (store.position) assert.ok(store.coordinateSourceUrl);
    const links = [store.sourceUrl, ...(store.sources ?? []).map((item) => item.url)];
    assert.equal(new Set(links).size, links.length);
    assert.ok(links.every((link) => source.test(link)));
    const direct = directAmapPlace(store);
    if (direct) assert.equal(publicAmapLink(store.city, store), direct);
  }
  assert.ok(publicMapStores.some((store) => store.historicalOnly));
  assert.ok(publicMapStores.some((store) => store.sources?.length));
  for (const city of ["北京", "上海", "天津", "重庆"]) assert.ok(Object.hasOwn(cityView, city));
  assert.match(districtReference["广州|天河区"][2], source);
  const xiamen = publicMapStores.filter((store) => store.city === "厦门" && /SM/i.test(store.name));
  assert.ok(xiamen.length >= 3);
});
