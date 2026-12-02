export type CityScreenPoint = { city: string; count: number; x: number; y: number };
export type CityScreenCluster = {
  cities: CityScreenPoint[];
  x: number;
  y: number;
  width: number;
  height: number;
};

function cityBadge(cities: CityScreenPoint[]): CityScreenCluster {
  const multi = cities.length > 1;
  const digits = String(multi ? cities.length : cities[0].count).length;
  return {
    cities,
    x: cities.reduce((sum, city) => sum + city.x, 0) / cities.length,
    y: cities.reduce((sum, city) => sum + city.y, 0) / cities.length,
    width: multi ? Math.max(48, 28 + digits * 9) : Math.max(34, 16 + digits * 9),
    height: 34,
  };
}

// Marker icons and margins are CSS pixels at the current map zoom, including on high-DPI screens.
export function groupCityMarkers(points: CityScreenPoint[]): CityScreenCluster[] {
  const groups: CityScreenCluster[] = [];
  for (const point of [...points].sort((a, b) => a.city.localeCompare(b.city, "zh-CN"))) {
    let next = cityBadge([point]);
    for (;;) {
      const index = groups.findIndex(
        (group) =>
          Math.abs(next.x - group.x) < (next.width + group.width) / 2 + 8 &&
          Math.abs(next.y - group.y) < (next.height + group.height) / 2 + 8,
      );
      if (index < 0) break;
      // The merged badge can touch another badge after its centre or width changes.
      next = cityBadge([...groups.splice(index, 1)[0].cities, ...next.cities]);
    }
    groups.push(next);
  }
  return groups;
}
