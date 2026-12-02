import test from "node:test";
import assert from "node:assert/strict";
import { groupCityMarkers } from "../lib/opportunities/store-map-clusters.ts";
const point = (city, count, x, y) => ({ city, count, x, y });
const sample = [
  point("深圳", 4, 555, 760),
  point("香港", 1, 557, 764),
  point("广州", 3, 547, 753),
  point("上海", 3, 788, 553),
];
test("nationwide markers at the observed Pearl River Delta pixels provide one choice for each city", () => {
  const groups = groupCityMarkers(sample);
  assert.equal(groups.length, 2);
  const delta = groups.find((g) => g.cities.length === 3);
  assert.deepEqual(delta.cities.map((c) => c.city).sort(), ["深圳", "香港", "广州"].sort());
  assert.equal(
    delta.cities.reduce((n, c) => n + c.count, 0),
    8,
  );
  assert.deepEqual(
    groups.flatMap((g) => g.cities.map((c) => c.city)).sort(),
    sample.map((c) => c.city).sort(),
  );
});
test("zooming apart allows direct selection of individual cities and empty results have no controls", () => {
  assert.deepEqual(groupCityMarkers([]), []);
  const spaced = sample.map((p, i) => ({ ...p, x: i * 110, y: i * 110 }));
  const groups = groupCityMarkers(spaced);
  assert.equal(groups.length, spaced.length);
  assert.ok(groups.every((g) => g.cities.length === 1));
});
test("final cluster hit areas cannot overlap, even after input points are aggregated", () => {
  const points = Array.from({ length: 14 }, (_, i) =>
    point("城市" + i, i + 1, 60 + (i % 7) * 24, 60 + Math.floor(i / 7) * 40),
  );
  const groups = groupCityMarkers(points);
  const members = groups.flatMap((g) => g.cities.map((c) => c.city));
  assert.equal(new Set(members).size, points.length);
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i];
    for (const b of groups.slice(i + 1)) {
      assert.ok(
        Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
          Math.abs(a.y - b.y) >= (a.height + b.height) / 2,
      );
    }
  }
});
